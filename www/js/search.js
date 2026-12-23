/* Place Search & Reverse Geocoding (Photon + OpenStreetMap Nominatim, zero API key) */
window.TraxySearch = (function () {
  const PHOTON_BASE = 'https://photon.komoot.io/api/';
  const NOMINATIM_SEARCH = 'https://nominatim.openstreetmap.org/search';
  const NOMINATIM_REVERSE = 'https://nominatim.openstreetmap.org/reverse';

  let lastReverseAt = 0;
  let lastReverseLat = null;
  let lastReverseLng = null;
  let cachedPlaceName = '';

  function formatPhotonFeature(f) {
    const p = f.properties || {};
    const [lng, lat] = (f.geometry && f.geometry.coordinates) || [0, 0];
    const name = p.name || p.street || p.city || p.town || p.village || 'Unnamed Place';
    const parts = [p.street, p.district || p.suburb, p.city || p.town || p.village, p.state, p.country]
      .filter((x, idx, arr) => x && x !== name && arr.indexOf(x) === idx);
    return {
      name: String(name).toUpperCase(),
      corridor: parts.slice(0, 3).join(' · ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      lat: Number(lat),
      lng: Number(lng)
    };
  }

  function formatNominatimItem(item) {
    const addr = item.address || {};
    const rawName =
      item.name ||
      addr.suburb ||
      addr.town ||
      addr.city ||
      addr.village ||
      addr.road ||
      (item.display_name ? item.display_name.split(',')[0] : 'Selected Spot');
    const details = item.display_name
      ? item.display_name.split(',').slice(1, 4).map((s) => s.trim()).join(' · ')
      : '';
    return {
      name: String(rawName).toUpperCase(),
      corridor: details || `${Number(item.lat).toFixed(4)}, ${Number(item.lon).toFixed(4)}`,
      lat: Number(item.lat),
      lng: Number(item.lon)
    };
  }

  async function searchPlaces(query, biasLat, biasLng) {
    const q = String(query || '').trim();
    if (q.length < 2) return [];

    const latBias = typeof biasLat === 'number' ? biasLat : 6.9271;
    const lngBias = typeof biasLng === 'number' ? biasLng : 79.8612;

    // 1. Try Photon (fast OSM autocomplete biased near user / Sri Lanka)
    try {
      const url = `${PHOTON_BASE}?q=${encodeURIComponent(q)}&limit=7&lat=${latBias.toFixed(4)}&lon=${lngBias.toFixed(4)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.features) && data.features.length > 0) {
          return data.features.map(formatPhotonFeature);
        }
      }
    } catch (_) {}

    // 2. Fallback to OpenStreetMap Nominatim
    try {
      const url = `${NOMINATIM_SEARCH}?format=jsonv2&q=${encodeURIComponent(q)}&limit=6&addressdetails=1&viewbox=79.4,9.9,82.0,5.8`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          return list.map(formatNominatimItem);
        }
      }
    } catch (_) {}

    return [];
  }

  async function reverseGeocode(lat, lng, force) {
    const now = Date.now();
    if (!force && cachedPlaceName && lastReverseLat !== null) {
      const movedKm = window.NightBusGeo.haversineKm(lastReverseLat, lastReverseLng, lat, lng);
      if (movedKm < 0.35 && now - lastReverseAt < 60000) {
        return cachedPlaceName;
      }
    }
    if (!force && now - lastReverseAt < 15000) {
      return cachedPlaceName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }

    lastReverseAt = now;
    lastReverseLat = lat;
    lastReverseLng = lng;

    try {
      const url = `${NOMINATIM_REVERSE}?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&zoom=16&addressdetails=1`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const a = (data && data.address) || {};
        const primary = a.road || a.neighbourhood || a.suburb || a.village || a.town || a.city || data.name;
        const secondary = a.city || a.town || a.state_district || a.state || '';
        const label = [primary, secondary].filter((x, i, arr) => x && arr.indexOf(x) === i).join(', ');
        if (label) {
          cachedPlaceName = label.toUpperCase();
          return cachedPlaceName;
        }
      }
    } catch (_) {}

    return cachedPlaceName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }

  return {
    searchPlaces,
    reverseGeocode
  };
})();
