/* Realistic Ride Simulator along cached OSRM road polyline (Car, Bus, or Train) */
window.NightBusSimulator = (function () {
  let timer = null;
  let routeObj = null;
  let traveledKm = 0;
  let speedMultiplier = 60;
  let baseSpeedKmh = 60; // Default Car/Highway speed; 48 for Bus/Train

  function setRideMode(mode) {
    baseSpeedKmh = mode === 'bus' ? 48 : 62;
  }

  function start(activeRoute, onTick) {
    stop();
    if (!activeRoute || !activeRoute.coords || activeRoute.coords.length < 2) {
      return false;
    }
    routeObj = activeRoute;
    traveledKm = 0;

    const tickMs = 250;
    const emit = () => {
      const sample = window.NightBusGeo.samplePolylineAtDistance(
        routeObj.coords,
        routeObj.cumDistKm,
        traveledKm
      );
      if (!sample) return;

      onTick({
        lat: sample.lat,
        lng: sample.lng,
        speedKmh: baseSpeedKmh,
        accuracy: 15,
        simulated: true,
        finished: sample.done
      });

      if (sample.done) {
        stop();
      }
    };

    emit();
    timer = setInterval(() => {
      const kmPerSec = (baseSpeedKmh / 3600) * speedMultiplier;
      traveledKm += kmPerSec * (tickMs / 1000);
      emit();
    }, tickMs);

    return true;
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function toggleSpeed() {
    const speeds = [20, 60, 120];
    const idx = speeds.indexOf(speedMultiplier);
    speedMultiplier = speeds[(idx + 1) % speeds.length];
    return speedMultiplier;
  }

  function getSpeedMultiplier() {
    return speedMultiplier;
  }

  function jumpToKmBeforeEnd(kmBeforeEnd) {
    if (!routeObj) return false;
    const total = routeObj.totalDistKm || 0;
    traveledKm = Math.max(0, total - kmBeforeEnd);
    return true;
  }

  function isRunning() {
    return timer !== null;
  }

  return {
    setRideMode,
    start,
    stop,
    toggleSpeed,
    getSpeedMultiplier,
    jumpToKmBeforeEnd,
    isRunning
  };
})();
