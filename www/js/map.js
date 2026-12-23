/* Leaflet Retro Dark Amber Map Module with Tap-to-Drop-Pin */
window.NightBusMap = (function () {
  let map = null;
  let routePolyline = null;
  let destMarker = null;
  let radiusCircle = null;
  let busMarker = null;
  let accuracyCircle = null;
  let pickPinMode = false;
  let onPinDroppedCb = null;

  function ensureInit() {
    if (map) return map;
    if (typeof L === 'undefined') return null;

    map = L.map('mapContainer', {
      center: [7.2906, 80.6337], // Central Sri Lanka
      zoom: 8,
      zoomControl: false,
      attributionControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    map.on('click', (ev) => {
      if (!pickPinMode) return;
      pickPinMode = false;
      map.getContainer().style.cursor = '';
      if (typeof onPinDroppedCb === 'function') {
        onPinDroppedCb(ev.latlng.lat, ev.latlng.lng);
      }
    });

    return map;
  }

  function setOnPinDropped(cb) {
    onPinDroppedCb = cb;
  }

  function setPickPinMode(enabled) {
    const m = ensureInit();
    pickPinMode = !!enabled;
    if (m) {
      m.getContainer().style.cursor = pickPinMode ? 'crosshair' : '';
    }
    return pickPinMode;
  }

  function isPickPinMode() {
    return pickPinMode;
  }

  function invalidate() {
    const m = ensureInit();
    if (m) {
      setTimeout(() => m.invalidateSize(), 60);
    }
  }

  function setDestination(stop, radiusKm) {
    const m = ensureInit();
    if (!m || !stop) return;

    const latLng = [stop.lat, stop.lng];

    if (!destMarker) {
      const icon = L.divIcon({
        className: 'dest-marker-pin',
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });
      destMarker = L.marker(latLng, { icon }).addTo(m);
    } else {
      destMarker.setLatLng(latLng);
    }
    destMarker.bindPopup(`<b>${stop.name}</b><br/>${stop.corridor || ''}`);

    const radiusMeters = Math.max(500, (radiusKm || 3) * 1000);
    if (!radiusCircle) {
      radiusCircle = L.circle(latLng, {
        radius: radiusMeters,
        color: '#FF3B30',
        weight: 2,
        dashArray: '6 4',
        fillColor: '#FFB000',
        fillOpacity: 0.12
      }).addTo(m);
    } else {
      radiusCircle.setLatLng(latLng);
      radiusCircle.setRadius(radiusMeters);
    }
  }

  function updateRadius(radiusKm) {
    if (radiusCircle) {
      radiusCircle.setRadius(Math.max(500, radiusKm * 1000));
    }
  }

  function setRoute(routeObj) {
    const m = ensureInit();
    if (!m) return;

    if (routePolyline) {
      m.removeLayer(routePolyline);
      routePolyline = null;
    }

    if (!routeObj || !routeObj.coords || routeObj.coords.length < 2) return;

    const isFallback = routeObj.source === 'CORRIDOR_FALLBACK' || routeObj.source === 'DIRECT_FALLBACK';
    routePolyline = L.polyline(routeObj.coords, {
      color: '#FFB000',
      weight: 4,
      opacity: 0.92,
      dashArray: isFallback ? '8 6' : null
    }).addTo(m);
  }

  function updateBusPosition(lat, lng, accuracyMeters) {
    const m = ensureInit();
    if (!m) return;

    const latLng = [lat, lng];
    if (!busMarker) {
      const icon = L.divIcon({
        className: 'bus-marker-dot',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      busMarker = L.marker(latLng, { icon, zIndexOffset: 500 }).addTo(m);
    } else {
      busMarker.setLatLng(latLng);
    }

    if (accuracyMeters && accuracyMeters > 0) {
      if (!accuracyCircle) {
        accuracyCircle = L.circle(latLng, {
          radius: accuracyMeters,
          color: '#FFB000',
          weight: 1,
          fillColor: '#FFB000',
          fillOpacity: 0.08
        }).addTo(m);
      } else {
        accuracyCircle.setLatLng(latLng);
        accuracyCircle.setRadius(accuracyMeters);
      }
    }
  }

  function centerOnBus() {
    const m = ensureInit();
    if (!m) return;
    if (busMarker) {
      m.setView(busMarker.getLatLng(), Math.max(m.getZoom(), 15), { animate: true });
    } else if (destMarker) {
      m.setView(destMarker.getLatLng(), 13, { animate: true });
    }
  }

  function fitRoute() {
    const m = ensureInit();
    if (!m) return;
    if (routePolyline) {
      m.fitBounds(routePolyline.getBounds(), { padding: [36, 36] });
    } else if (destMarker && busMarker) {
      const bounds = L.latLngBounds([destMarker.getLatLng(), busMarker.getLatLng()]);
      m.fitBounds(bounds, { padding: [48, 48] });
    } else if (destMarker) {
      m.setView(destMarker.getLatLng(), 12);
    }
  }

  return {
    ensureInit,
    setOnPinDropped,
    setPickPinMode,
    isPickPinMode,
    invalidate,
    setDestination,
    updateRadius,
    setRoute,
    updateBusPosition,
    centerOnBus,
    fitRoute
  };
})();
