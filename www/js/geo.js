/* Geospatial calculations: Haversine, Polyline Projection & Real GPS Speed Tracker */
window.NightBusGeo = (function () {
  const EARTH_RADIUS_KM = 6371.0088;
  const DEG_TO_RAD = Math.PI / 180;

  function haversineKm(lat1, lng1, lat2, lng2) {
    const dLat = (lat2 - lat1) * DEG_TO_RAD;
    const dLng = (lng2 - lng1) * DEG_TO_RAD;
    const rLat1 = lat1 * DEG_TO_RAD;
    const rLat2 = lat2 * DEG_TO_RAD;

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_KM * c;
  }

  /**
   * Precompute cumulative distance (km) along an array of [lat, lng] coordinates.
   */
  function buildPolylineIndex(coords) {
    if (!Array.isArray(coords) || coords.length === 0) {
      return { cumDistKm: [], totalDistKm: 0 };
    }
    const cumDistKm = new Array(coords.length);
    cumDistKm[0] = 0;
    for (let i = 1; i < coords.length; i++) {
      const seg = haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
      cumDistKm[i] = cumDistKm[i - 1] + seg;
    }
    return {
      cumDistKm,
      totalDistKm: cumDistKm[coords.length - 1]
    };
  }

  /**
   * Project (lat, lng) onto the nearest segment of a cached road polyline.
   */
  function projectOntoPolyline(lat, lng, coords, cumDistKm) {
    if (!coords || coords.length < 2 || !cumDistKm || cumDistKm.length !== coords.length) {
      return null;
    }

    const totalDistKm = cumDistKm[cumDistKm.length - 1];
    const cosLat = Math.cos(lat * DEG_TO_RAD);

    let bestDistSq = Infinity;
    let bestLat = coords[0][0];
    let bestLng = coords[0][1];
    let bestSegIdx = 0;
    let bestT = 0;

    for (let i = 0; i < coords.length - 1; i++) {
      const aLat = coords[i][0];
      const aLng = coords[i][1];
      const bLat = coords[i + 1][0];
      const bLng = coords[i + 1][1];

      const ax = (aLng - lng) * cosLat;
      const ay = aLat - lat;
      const bx = (bLng - lng) * cosLat;
      const by = bLat - lat;

      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;

      let t = 0;
      if (abLenSq > 1e-14) {
        t = -(ax * abx + ay * aby) / abLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }

      const px = ax + t * abx;
      const py = ay + t * aby;
      const distSq = px * px + py * py;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSegIdx = i;
        bestT = t;
        bestLat = aLat + t * (bLat - aLat);
        bestLng = aLng + t * (bLng - aLng);
      }
    }

    const crossTrackKm = haversineKm(lat, lng, bestLat, bestLng);
    const segLenKm = cumDistKm[bestSegIdx + 1] - cumDistKm[bestSegIdx];
    const traveledKm = cumDistKm[bestSegIdx] + bestT * segLenKm;
    const alongRouteRemainingKm = Math.max(0, totalDistKm - traveledKm);
    const progressRatio = totalDistKm > 0 ? Math.min(1, Math.max(0, traveledKm / totalDistKm)) : 1;

    return {
      nearestLat: bestLat,
      nearestLng: bestLng,
      crossTrackKm,
      alongRouteRemainingKm,
      traveledKm,
      totalDistKm,
      progressRatio,
      segIndex: bestSegIdx
    };
  }

  function samplePolylineAtDistance(coords, cumDistKm, targetKm) {
    if (!coords || coords.length === 0) return null;
    if (coords.length === 1 || targetKm <= 0) {
      return { lat: coords[0][0], lng: coords[0][1], done: false };
    }
    const total = cumDistKm[cumDistKm.length - 1];
    if (targetKm >= total) {
      const last = coords[coords.length - 1];
      return { lat: last[0], lng: last[1], done: true };
    }

    let lo = 0;
    let hi = cumDistKm.length - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cumDistKm[mid] <= targetKm && targetKm <= cumDistKm[mid + 1]) {
        const segLen = cumDistKm[mid + 1] - cumDistKm[mid];
        const t = segLen > 0 ? (targetKm - cumDistKm[mid]) / segLen : 0;
        const lat = coords[mid][0] + t * (coords[mid + 1][0] - coords[mid][0]);
        const lng = coords[mid][1] + t * (coords[mid + 1][1] - coords[mid][1]);
        return { lat, lng, done: false };
      }
      if (cumDistKm[mid] < targetKm) lo = mid + 1;
      else hi = mid - 1;
    }

    const last = coords[coords.length - 1];
    return { lat: last[0], lng: last[1], done: true };
  }

  /**
   * Real measured speed tracker (no guesses).
   * Prefers hardware GPS Doppler speed when present; otherwise computes
   * deltaDist / deltaTime across accurate GPS fixes and filters stationary jitter.
   */
  function createSpeedTracker() {
    let prevFix = null;
    let smoothedKmh = 0;
    let lastMoveAt = 0;

    function reset() {
      prevFix = null;
      smoothedKmh = 0;
      lastMoveAt = 0;
    }

    function update({ lat, lng, accuracy, hardwareSpeedKmh, hasHardwareSpeed, timestamp, simulated }) {
      const now = typeof timestamp === 'number' ? timestamp : Date.now();

      if (simulated) {
        const spd = typeof hardwareSpeedKmh === 'number' ? hardwareSpeedKmh : 0;
        smoothedKmh = spd;
        return { speedKmh: spd, source: 'SIM' };
      }

      // 1. Hardware GPS Doppler speed (most accurate when available)
      if (hasHardwareSpeed && typeof hardwareSpeedKmh === 'number' && !Number.isNaN(hardwareSpeedKmh)) {
        const clean = hardwareSpeedKmh < 1.5 ? 0 : hardwareSpeedKmh;
        smoothedKmh = clean === 0 ? 0 : (smoothedKmh > 0 ? 0.72 * clean + 0.28 * smoothedKmh : clean);
        prevFix = { lat, lng, accuracy: accuracy || 20, timestamp: now };
        if (clean > 0) lastMoveAt = now;
        return { speedKmh: smoothedKmh, source: 'GPS DOPPLER' };
      }

      // 2. Fallback: measure real delta distance / delta time between accurate fixes
      const acc = typeof accuracy === 'number' && accuracy > 0 ? accuracy : 25;
      if (!prevFix) {
        prevFix = { lat, lng, accuracy: acc, timestamp: now };
        return { speedKmh: 0, source: 'MEASURING' };
      }

      const dtSec = (now - prevFix.timestamp) / 1000;
      if (dtSec < 1.0) {
        return { speedKmh: smoothedKmh, source: 'MEASURED' };
      }

      const distKm = haversineKm(prevFix.lat, prevFix.lng, lat, lng);
      const distMeters = distKm * 1000;
      const noiseFloorMeters = Math.max(4.5, Math.min(25, acc * 0.45));

      if (acc <= 65 && distMeters >= noiseFloorMeters) {
        const rawKmh = (distKm / dtSec) * 3600;
        if (rawKmh <= 220) {
          smoothedKmh = smoothedKmh > 0 ? 0.65 * rawKmh + 0.35 * smoothedKmh : rawKmh;
          lastMoveAt = now;
        }
        prevFix = { lat, lng, accuracy: acc, timestamp: now };
      } else if (now - lastMoveAt > 6000) {
        smoothedKmh = 0;
        prevFix = { lat, lng, accuracy: acc, timestamp: now };
      }

      return {
        speedKmh: smoothedKmh < 1.5 ? 0 : smoothedKmh,
        source: smoothedKmh < 1.5 ? 'STATIONARY' : 'MEASURED'
      };
    }

    return { update, reset };
  }

  function formatKmLed(km) {
    if (km === null || km === undefined || Number.isNaN(km)) return '--.-';
    const clamped = Math.max(0, km);
    if (clamped < 10) return '0' + clamped.toFixed(1);
    if (clamped < 100) return clamped.toFixed(1);
    return clamped.toFixed(0);
  }

  function formatEtaOnly(remainingKm, speedKmh) {
    if (remainingKm === null || remainingKm === undefined || !speedKmh || speedKmh < 2.5) {
      return '-- MIN';
    }
    const mins = Math.max(1, Math.round((remainingKm / speedKmh) * 60));
    if (mins < 60) return `~${mins} MIN`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `~${hrs}H ${remMins.toString().padStart(2, '0')}M`;
  }

  return {
    haversineKm,
    buildPolylineIndex,
    projectOntoPolyline,
    samplePolylineAtDistance,
    createSpeedTracker,
    formatKmLed,
    formatEtaOnly
  };
})();
