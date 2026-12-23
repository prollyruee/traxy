/* OSRM Road Routing + Local Polyline Caching + Offline Sri Lanka Corridor Fallback */
window.NightBusRouting = (function () {
  const CACHE_KEY = 'nightbus_route_cache_v1';
  const ACTIVE_ROUTE_KEY = 'nightbus_active_route_v1';
  const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
  const OFF_ROUTE_THRESHOLD_KM = 2.5;
  const REFRESH_MIN_INTERVAL_MS = 10 * 60 * 1000; // 10 min battery-saving interval

  // Lightweight offline corridor waypoints for Sri Lankan routes when OSRM is unavailable
  const OFFLINE_CORRIDORS = {
    'colombo-2->bandarawela': [
      [6.9219, 79.8548], [6.8850, 79.8860], [6.8480, 79.9265], [6.8420, 80.0040],
      [6.9530, 80.2140], [6.6828, 80.3992], [6.6470, 80.7010], [6.7620, 80.8920],
      [6.7740, 80.9580], [6.8300, 80.9960]
    ],
    'colombo-2->galle': [
      [6.9219, 79.8548], [6.8480, 79.9265], [6.8220, 79.9850], [6.6120, 80.0450],
      [6.3320, 80.1050], [6.1420, 80.1780], [6.0367, 80.2170]
    ],
    'colombo-2->maharagama': [
      [6.9219, 79.8548], [6.8920, 79.8820], [6.8680, 79.9050], [6.8480, 79.9265]
    ],
    'maharagama->bandarawela': [
      [6.8480, 79.9265], [6.8420, 80.0040], [6.9530, 80.2140], [6.6828, 80.3992],
      [6.6470, 80.7010], [6.7620, 80.8920], [6.7740, 80.9580], [6.8300, 80.9960]
    ],
    'maharagama->galle': [
      [6.8480, 79.9265], [6.8220, 79.9850], [6.6120, 80.0450], [6.3320, 80.1050],
      [6.1420, 80.1780], [6.0367, 80.2170]
    ]
  };

  function makeCacheKey(origLat, origLng, destLat, destLng) {
    // 2 decimal places (~1.1 km grid) maximizes cache hits for repeat bus stops
    return [
      origLat.toFixed(2),
      origLng.toFixed(2),
      destLat.toFixed(3),
      destLng.toFixed(3)
    ].join(':');
  }

  function loadCacheMap() {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }

  function saveToCache(key, routeObj) {
    try {
      const map = loadCacheMap();
      // Keep cache compact (max 10 routes)
      const keys = Object.keys(map);
      if (keys.length >= 10 && !map[key]) {
        delete map[keys[0]];
      }
      map[key] = routeObj;
      localStorage.setItem(CACHE_KEY, JSON.stringify(map));
      localStorage.setItem(ACTIVE_ROUTE_KEY, JSON.stringify(routeObj));
    } catch (_) {
      // Ignore storage quota issues
    }
  }

  function getActiveCachedRoute() {
    try {
      const raw = localStorage.getItem(ACTIVE_ROUTE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.coords) && parsed.coords.length >= 2) {
        return parsed;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function buildFallbackRoute(origLat, origLng, destStop, origId) {
    const key = origId ? `${origId}->${destStop.id}` : '';
    let coords = OFFLINE_CORRIDORS[key];
    if (!coords) {
      coords = [
        [origLat, origLng],
        [destStop.lat, destStop.lng]
      ];
    }
    const { cumDistKm, totalDistKm } = window.NightBusGeo.buildPolylineIndex(coords);
    return {
      source: key && OFFLINE_CORRIDORS[key] ? 'CORRIDOR_FALLBACK' : 'DIRECT_FALLBACK',
      destId: destStop.id,
      destLat: destStop.lat,
      destLng: destStop.lng,
      coords,
      cumDistKm,
      totalDistKm,
      osrmDurationSec: null,
      fetchedAt: Date.now()
    };
  }

  async function fetchOsrmRoute(origLat, origLng, destStop, options = {}) {
    const { forceRefresh = false, origId = null } = options;
    const cacheKey = makeCacheKey(origLat, origLng, destStop.lat, destStop.lng);
    const cacheMap = loadCacheMap();

    if (!forceRefresh && cacheMap[cacheKey]) {
      const cached = cacheMap[cacheKey];
      localStorage.setItem(ACTIVE_ROUTE_KEY, JSON.stringify(cached));
      return { ...cached, fromCache: true };
    }

    const url = `${OSRM_BASE}/${origLng.toFixed(5)},${origLat.toFixed(5)};${destStop.lng.toFixed(5)},${destStop.lat.toFixed(5)}?overview=full&geometries=geojson&steps=false`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
      const data = await res.json();
      if (!data.routes || !data.routes.length) throw new Error('No route returned');

      const route = data.routes[0];
      const coords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const { cumDistKm, totalDistKm } = window.NightBusGeo.buildPolylineIndex(coords);

      const routeObj = {
        source: 'OSRM_LIVE',
        destId: destStop.id,
        destLat: destStop.lat,
        destLng: destStop.lng,
        coords,
        cumDistKm,
        totalDistKm,
        osrmDistanceKm: route.distance / 1000,
        osrmDurationSec: route.duration,
        fetchedAt: Date.now(),
        fromCache: false
      };

      saveToCache(cacheKey, routeObj);
      return routeObj;
    } catch (_) {
      // Try exact cache match even if stale, else active route for same destination, else fallback
      if (cacheMap[cacheKey]) {
        return { ...cacheMap[cacheKey], fromCache: true, source: 'CACHE_OFFLINE' };
      }
      const active = getActiveCachedRoute();
      // A simulated ride must not reuse a route that began somewhere else
      const sameStart = !origId || (active &&
        window.NightBusGeo.haversineKm(origLat, origLng, active.coords[0][0], active.coords[0][1]) < 2);
      if (active && active.destId === destStop.id && sameStart) {
        return { ...active, fromCache: true, source: 'CACHE_OFFLINE' };
      }
      const fallback = buildFallbackRoute(origLat, origLng, destStop, origId);
      localStorage.setItem(ACTIVE_ROUTE_KEY, JSON.stringify(fallback));
      return fallback;
    }
  }

  /**
   * Evaluate live distance metrics using cached polyline + instant Haversine backup.
   */
  function evaluateDistance(lat, lng, destStop, routeObj) {
    const haversineKm = window.NightBusGeo.haversineKm(lat, lng, destStop.lat, destStop.lng);

    if (routeObj && routeObj.coords && routeObj.coords.length >= 2) {
      const proj = window.NightBusGeo.projectOntoPolyline(
        lat,
        lng,
        routeObj.coords,
        routeObj.cumDistKm
      );

      if (proj && proj.crossTrackKm <= OFF_ROUTE_THRESHOLD_KM) {
        return {
          mode: routeObj.fromCache ? 'CACHE' : (routeObj.source === 'OSRM_LIVE' ? 'OSRM' : 'CORRIDOR'),
          effectiveDistKm: proj.alongRouteRemainingKm,
          roadDistKm: proj.alongRouteRemainingKm,
          haversineKm,
          crossTrackKm: proj.crossTrackKm,
          progressRatio: proj.progressRatio,
          needsReroute: false
        };
      }

      return {
        mode: 'HAVERSINE',
        effectiveDistKm: haversineKm,
        roadDistKm: null,
        haversineKm,
        crossTrackKm: proj ? proj.crossTrackKm : null,
        progressRatio: 0,
        needsReroute: true
      };
    }

    return {
      mode: 'HAVERSINE',
      effectiveDistKm: haversineKm,
      roadDistKm: null,
      haversineKm,
      crossTrackKm: null,
      progressRatio: 0,
      needsReroute: true
    };
  }

  function shouldRefreshOsrm(routeObj, distEval) {
    if (!navigator.onLine) return false;
    if (!routeObj || routeObj.source === 'DIRECT_FALLBACK' || routeObj.source === 'CORRIDOR_FALLBACK') {
      return true;
    }
    const ageMs = Date.now() - (routeObj.fetchedAt || 0);
    if (distEval && distEval.needsReroute && ageMs > 45000) return true;
    return ageMs > REFRESH_MIN_INTERVAL_MS;
  }

  return {
    fetchOsrmRoute,
    getActiveCachedRoute,
    evaluateDistance,
    shouldRefreshOsrm,
    OFF_ROUTE_THRESHOLD_KM
  };
})();
