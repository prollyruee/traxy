/* Traxy — GPS Wake-Up Alarm for Any Destination & Ride */
(function () {
  const RADIUS_KEY = 'traxy_radius_km_v1';
  const SIM_ORIGIN_KEY = 'traxy_sim_origin_v1';
  const SIM_PLACE_KEY = 'traxy_sim_place_v1';
  const SETTINGS_KEY = 'traxy_settings_v1';

  function loadSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return {
        rideMode: parsed.rideMode === 'bus' ? 'bus' : 'car',
        soundType: ['retro', 'siren', 'chime', 'horn'].includes(parsed.soundType) ? parsed.soundType : 'retro',
        volumePct: typeof parsed.volumePct === 'number' ? parsed.volumePct : 85,
        vibrate: typeof parsed.vibrate === 'boolean' ? parsed.vibrate : true
      };
    } catch (_) {
      return { rideMode: 'car', soundType: 'retro', volumePct: 85, vibrate: true };
    }
  }

  const speedTracker = window.NightBusGeo.createSpeedTracker();

  const state = {
    activeTab: 'trip',
    selectedStop: window.NightBusStops.getSelectedStop(),
    simOriginId: localStorage.getItem(SIM_ORIGIN_KEY) || 'colombo-2',
    radiusKm: parseFloat(localStorage.getItem(RADIUS_KEY) || '3.0'),
    tracking: false,
    simMode: false,
    alarmStatus: 'IDLE', // 'IDLE' | 'ARMED' | 'RINGING' | 'ACKNOWLEDGED'
    activeRoute: window.NightBusRouting.getActiveCachedRoute(),
    lastPos: null,
    livePlaceName: '',
    previewWatchId: null,
    lastOsrmSyncAt: 0,
    hasAutoCenteredMap: false,
    settings: loadSettings()
  };

  // DOM References
  const el = {
    statusLed: document.getElementById('statusLed'),
    modeBadge: document.getElementById('modeBadge'),
    routeBadge: document.getElementById('routeBadge'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    settingsModal: document.getElementById('settingsModal'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    rideModeGrid: document.getElementById('rideModeGrid'),
    alarmSoundGrid: document.getElementById('alarmSoundGrid'),
    volumeSlider: document.getElementById('volumeSlider'),
    volumeValueText: document.getElementById('volumeValueText'),
    vibrateToggle: document.getElementById('vibrateToggle'),
    previewSoundBtn: document.getElementById('previewSoundBtn'),
    liveLocationTitle: document.getElementById('liveLocationTitle'),
    liveLocationCoords: document.getElementById('liveLocationCoords'),
    destSummaryBtn: document.getElementById('destSummaryBtn'),
    quickMapPinBtn: document.getElementById('quickMapPinBtn'),
    destNameLabel: document.getElementById('destNameLabel'),
    destCorridorLabel: document.getElementById('destCorridorLabel'),
    ledPanel: document.getElementById('ledPanel'),
    distSourceLabel: document.getElementById('distSourceLabel'),
    gpsFixLabel: document.getElementById('gpsFixLabel'),
    mainDistValue: document.getElementById('mainDistValue'),
    dotMeterFill: document.getElementById('dotMeterFill'),
    dotMeterTriggerMark: document.getElementById('dotMeterTriggerMark'),
    speedSourceLabel: document.getElementById('speedSourceLabel'),
    liveSpeedValue: document.getElementById('liveSpeedValue'),
    haversineDistValue: document.getElementById('haversineDistValue'),
    etaValue: document.getElementById('etaValue'),
    radiusSlider: document.getElementById('radiusSlider'),
    radiusValueText: document.getElementById('radiusValueText'),
    simToggle: document.getElementById('simToggle'),
    simSpeedBtn: document.getElementById('simSpeedBtn'),
    simJumpBtn: document.getElementById('simJumpBtn'),
    testAlarmBtn: document.getElementById('testAlarmBtn'),
    startStopBtn: document.getElementById('startStopBtn'),
    awakeBtn: document.getElementById('awakeBtn'),
    mapRoadDist: document.getElementById('mapRoadDist'),
    mapSpeedText: document.getElementById('mapSpeedText'),
    mapRadiusText: document.getElementById('mapRadiusText'),
    mapLiveStrip: document.getElementById('mapLiveStrip'),
    dropPinBanner: document.getElementById('dropPinBanner'),
    dropPinBtn: document.getElementById('dropPinBtn'),
    centerBusBtn: document.getElementById('centerBusBtn'),
    fitRouteBtn: document.getElementById('fitRouteBtn'),
    refreshRouteBtn: document.getElementById('refreshRouteBtn'),
    placeSearchForm: document.getElementById('placeSearchForm'),
    placeSearchInput: document.getElementById('placeSearchInput'),
    placeSearchBtn: document.getElementById('placeSearchBtn'),
    stopsDropPinBtn: document.getElementById('stopsDropPinBtn'),
    searchStatusText: document.getElementById('searchStatusText'),
    searchResultsList: document.getElementById('searchResultsList'),
    stopsList: document.getElementById('stopsList'),
    simOriginSelect: document.getElementById('simOriginSelect'),
    toggleAddStopBtn: document.getElementById('toggleAddStopBtn'),
    addStopForm: document.getElementById('addStopForm'),
    customNameInput: document.getElementById('customNameInput'),
    customNoteInput: document.getElementById('customNoteInput'),
    customLatInput: document.getElementById('customLatInput'),
    customLngInput: document.getElementById('customLngInput'),
    useGpsForStopBtn: document.getElementById('useGpsForStopBtn')
  };

  function getNativeWakePlugin() {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WakeAlarm
      ? window.Capacitor.Plugins.WakeAlarm
      : null;
  }

  function saveAndSyncSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (_) {}
    window.NightBusAlarmAudio.configure({
      soundType: state.settings.soundType,
      volumePct: state.settings.volumePct,
      vibrate: state.settings.vibrate
    });
    window.NightBusSimulator.setRideMode(state.settings.rideMode);
    renderSettingsUi();
  }

  function renderSettingsUi() {
    if (el.rideModeGrid) {
      el.rideModeGrid.querySelectorAll('.choice-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.ride === state.settings.rideMode);
      });
    }
    if (el.alarmSoundGrid) {
      el.alarmSoundGrid.querySelectorAll('.choice-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.sound === state.settings.soundType);
      });
    }
    if (el.volumeSlider) el.volumeSlider.value = String(state.settings.volumePct);
    if (el.volumeValueText) el.volumeValueText.textContent = String(state.settings.volumePct);
    if (el.vibrateToggle) el.vibrateToggle.checked = state.settings.vibrate;
    if (el.previewSoundBtn) {
      el.previewSoundBtn.textContent = window.NightBusAlarmAudio.getIsRinging()
        ? 'STOP PREVIEW'
        : 'PREVIEW SOUND';
    }
  }

  /* ---------------- Navigation & Pin Drop Mode ---------------- */
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    if (tabName === 'map') {
      window.NightBusMap.ensureInit();
      window.NightBusMap.setDestination(state.selectedStop, state.radiusKm);
      if (state.activeRoute) window.NightBusMap.setRoute(state.activeRoute);
      if (state.lastPos) {
        window.NightBusMap.updateBusPosition(state.lastPos.lat, state.lastPos.lng, state.lastPos.accuracy);
      }
      window.NightBusMap.invalidate();
      window.NightBusMap.fitRoute();
    } else if (window.NightBusMap.isPickPinMode()) {
      setDropPinUi(false);
    }
  }

  function setDropPinUi(enabled) {
    const active = window.NightBusMap.setPickPinMode(enabled);
    el.dropPinBtn.classList.toggle('active', active);
    el.dropPinBanner.classList.toggle('hidden', !active);
  }

  async function selectDestinationPlace(place, switchToTripAfter = true) {
    const saved = window.NightBusStops.addCustomStop({
      name: place.name,
      corridor: place.corridor || `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}`,
      lat: place.lat,
      lng: place.lng
    });
    state.selectedStop = saved;
    renderStops();
    syncDestinationUi();
    await preloadRouteForSelectedStop(true);
    if (state.lastPos) {
      handlePositionUpdate(state.lastPos);
    }
    if (switchToTripAfter) switchTab('trip');
  }

  /* ---------------- Stops & Search Rendering ---------------- */
  function renderStops() {
    const stops = window.NightBusStops.getAllStops();
    el.stopsList.innerHTML = '';

    stops.forEach((stop) => {
      const isSelected = stop.id === state.selectedStop.id;
      const card = document.createElement('div');
      card.className = 'stop-card' + (isSelected ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

      const info = document.createElement('div');
      info.className = 'stop-card-info';
      info.innerHTML = `
        <span class="stop-card-title">${stop.name}</span>
        <span class="stop-card-meta">${stop.corridor || ''}</span>
        <span class="stop-card-coords">${stop.lat.toFixed(4)}, ${stop.lng.toFixed(4)}</span>
      `;

      const right = document.createElement('div');
      right.className = 'stop-card-right';

      const tag = document.createElement('span');
      tag.className = 'stop-tag';
      tag.textContent = isSelected ? 'ACTIVE' : 'SELECT';
      right.appendChild(tag);

      if (!stop.preset) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn-mini';
        del.textContent = 'DEL';
        del.addEventListener('click', (ev) => {
          ev.stopPropagation();
          window.NightBusStops.deleteCustomStop(stop.id);
          state.selectedStop = window.NightBusStops.getSelectedStop();
          renderStops();
          syncDestinationUi();
        });
        right.appendChild(del);
      }

      card.appendChild(info);
      card.appendChild(right);

      const selectHandler = () => {
        window.NightBusStops.setSelectedStopId(stop.id);
        state.selectedStop = stop;
        renderStops();
        syncDestinationUi();
        preloadRouteForSelectedStop(true);
        if (state.lastPos) handlePositionUpdate(state.lastPos);
        switchTab('trip');
      };

      card.addEventListener('click', selectHandler);
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectHandler();
        }
      });

      el.stopsList.appendChild(card);
    });

    el.simOriginSelect.innerHTML = '';
    getSimOrigins().forEach((stop) => {
      const opt = document.createElement('option');
      opt.value = stop.id;
      opt.textContent = stop.name;
      if (stop.id === state.simOriginId) opt.selected = true;
      el.simOriginSelect.appendChild(opt);
    });
  }

  /* ---------------- Sim start search ---------------- */
  function getSimOrigins() {
    const stops = window.NightBusStops.getAllStops();
    try {
      const place = JSON.parse(localStorage.getItem(SIM_PLACE_KEY));
      if (place) return [...stops, place];
    } catch (_) {}
    return stops;
  }

  function setSimOriginPlace(place) {
    // id includes the coordinates so a cached route for another start is never reused
    const origin = { ...place, id: `sim-${place.lat.toFixed(5)},${place.lng.toFixed(5)}` };
    localStorage.setItem(SIM_PLACE_KEY, JSON.stringify(origin));
    setSimOrigin(origin.id);
    renderStops();
  }

  function setSimOrigin(id) {
    if (state.simMode && state.tracking) stopTracking();
    state.simOriginId = id;
    localStorage.setItem(SIM_ORIGIN_KEY, id);
    preloadRouteForSelectedStop(false);
  }

  function clearHistory() {
    if (state.tracking) {
      alert('Stop the current trip first.');
      return;
    }
    if (!confirm('Remove all searched and saved places? Preset stops stay.')) return;
    window.NightBusStops.clearCustomStops();
    localStorage.removeItem(SIM_PLACE_KEY);
    state.selectedStop = window.NightBusStops.getSelectedStop();
    renderStops();
    syncDestinationUi();
    setSimOrigin('colombo-2');
  }

  async function runSimSearch() {
    const input = document.getElementById('simSearchInput');
    const status = document.getElementById('simSearchStatus');
    const list = document.getElementById('simSearchResults');
    const q = input.value.trim();
    if (q.length < 2) return;

    status.textContent = 'SEARCHING...';
    status.classList.remove('hidden');
    list.classList.add('hidden');
    list.innerHTML = '';

    const results = await window.TraxySearch.searchPlaces(q);
    if (!results.length) {
      status.textContent = 'NO MATCHES FOUND';
      return;
    }
    status.classList.add('hidden');
    list.classList.remove('hidden');

    results.forEach((place) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';
      const name = document.createElement('strong');
      name.textContent = place.name;
      const detail = document.createElement('span');
      detail.textContent = place.corridor;
      btn.append(name, detail);
      btn.addEventListener('click', () => {
        list.classList.add('hidden');
        input.value = '';
        setSimOriginPlace(place);
      });
      list.appendChild(btn);
    });
  }

  async function runPlaceSearch() {
    const q = el.placeSearchInput.value.trim();
    if (q.length < 2) return;

    el.searchStatusText.textContent = 'SEARCHING OPENSTREETMAP...';
    el.searchStatusText.classList.remove('hidden');
    el.searchResultsList.innerHTML = '';
    el.searchResultsList.classList.add('hidden');

    const biasLat = state.lastPos ? state.lastPos.lat : undefined;
    const biasLng = state.lastPos ? state.lastPos.lng : undefined;
    const results = await window.TraxySearch.searchPlaces(q, biasLat, biasLng);

    if (!results.length) {
      el.searchStatusText.textContent = 'NO MATCHES FOUND — TRY TAP ON MAP OR COORDS';
      return;
    }

    el.searchStatusText.classList.add('hidden');
    el.searchResultsList.classList.remove('hidden');

    results.forEach((place) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';
      btn.innerHTML = `<strong>${place.name}</strong><span>${place.corridor}</span>`;
      btn.addEventListener('click', () => {
        el.searchResultsList.classList.add('hidden');
        el.placeSearchInput.value = '';
        selectDestinationPlace(place, true);
      });
      el.searchResultsList.appendChild(btn);
    });
  }

  function syncDestinationUi() {
    el.destNameLabel.textContent = state.selectedStop.name;
    el.destCorridorLabel.textContent = state.selectedStop.corridor || 'Custom Destination';
    window.NightBusMap.setDestination(state.selectedStop, state.radiusKm);
  }

  function updateRadiusUi() {
    const val = state.radiusKm.toFixed(1);
    el.radiusSlider.value = val;
    el.radiusValueText.textContent = state.radiusKm < 10 ? '0' + val : val;
    el.mapRadiusText.textContent = `${val} KM`;
    window.NightBusMap.updateRadius(state.radiusKm);

    if (state.lastPos) {
      handlePositionUpdate(state.lastPos);
    }
  }

  function updateBadgesAndStatus() {
    el.statusLed.classList.remove('active', 'alarm');
    el.ledPanel.classList.remove('alarming');

    if (state.alarmStatus === 'RINGING') {
      el.statusLed.classList.add('alarm');
      el.ledPanel.classList.add('alarming');
      el.modeBadge.className = 'badge badge-alarm';
      el.modeBadge.textContent = 'WAKE ALARM!';
      el.awakeBtn.classList.remove('hidden');
    } else {
      el.awakeBtn.classList.add('hidden');
      if (state.tracking) {
        el.statusLed.classList.add('active');
        el.modeBadge.className = 'badge badge-live';
        el.modeBadge.textContent = state.simMode
          ? 'SIM ACTIVE'
          : (state.settings.rideMode === 'car' ? 'CAR GUARD' : 'RIDE GUARD');
      } else {
        el.modeBadge.className = 'badge badge-idle';
        el.modeBadge.textContent = state.alarmStatus === 'ACKNOWLEDGED' ? 'SILENCED' : 'STANDBY';
      }
    }

    el.startStopBtn.textContent = state.tracking ? 'STOP WAKE GUARD' : 'START WAKE GUARD';
    el.startStopBtn.classList.toggle('running', state.tracking);

    el.simSpeedBtn.disabled = !state.simMode;
    el.simJumpBtn.disabled = !state.simMode || !state.tracking;
    el.simSpeedBtn.textContent = window.NightBusSimulator.getSpeedMultiplier() + 'X';
    renderSettingsUi();
  }

  function updateRouteBadge(routeObj) {
    if (!routeObj) {
      el.routeBadge.textContent = 'NO ROUTE';
      return;
    }
    const labels = {
      OSRM_LIVE: 'OSRM ROAD',
      CACHE_OFFLINE: 'OFFLINE CACHE',
      CORRIDOR_FALLBACK: 'CORRIDOR CACHE',
      DIRECT_FALLBACK: 'DIRECT LINE'
    };
    el.routeBadge.textContent = routeObj.fromCache ? 'CACHED ROAD' : (labels[routeObj.source] || 'ROAD ROUTE');
  }

  /* ---------------- Routing & Distance Evaluation ---------------- */
  async function getOriginCoordsForRoute() {
    if (state.simMode || !state.lastPos) {
      const stops = getSimOrigins();
      const orig = stops.find((s) => s.id === state.simOriginId) || stops[0];
      if (orig.id === state.selectedStop.id) {
        const alt = stops.find((s) => s.id !== state.selectedStop.id) || orig;
        return { lat: alt.lat, lng: alt.lng, origId: alt.id };
      }
      return { lat: orig.lat, lng: orig.lng, origId: orig.id };
    }
    return { lat: state.lastPos.lat, lng: state.lastPos.lng, origId: null };
  }

  async function preloadRouteForSelectedStop(forceRefresh = false) {
    el.routeBadge.textContent = 'SYNCING...';
    const origin = await getOriginCoordsForRoute();
    const route = await window.NightBusRouting.fetchOsrmRoute(
      origin.lat,
      origin.lng,
      state.selectedStop,
      { forceRefresh, origId: origin.origId }
    );
    state.activeRoute = route;
    state.lastOsrmSyncAt = Date.now();
    updateRouteBadge(route);
    window.NightBusMap.setRoute(route);
    if (state.activeTab === 'map') {
      window.NightBusMap.fitRoute();
    }
    return route;
  }

  function handlePositionUpdate(pos) {
    const hadPos = !!state.lastPos;
    state.lastPos = pos;

    // Measure actual speed (Doppler or delta distance/time)
    const tracked = speedTracker.update({
      lat: pos.lat,
      lng: pos.lng,
      accuracy: pos.accuracy,
      hardwareSpeedKmh: pos.speedKmh,
      hasHardwareSpeed: !!pos.hasHardwareSpeed,
      timestamp: pos.timestamp,
      simulated: !!pos.simulated
    });

    const evalRes = window.NightBusRouting.evaluateDistance(
      pos.lat,
      pos.lng,
      state.selectedStop,
      state.activeRoute
    );

    const effectiveKm = evalRes.effectiveDistKm;
    const roadTxt = evalRes.roadDistKm !== null
      ? window.NightBusGeo.formatKmLed(evalRes.roadDistKm)
      : window.NightBusGeo.formatKmLed(evalRes.haversineKm);
    const directTxt = window.NightBusGeo.formatKmLed(evalRes.haversineKm);
    const speedNum = Math.round(tracked.speedKmh);
    const speedTxt = `${String(speedNum).padStart(2, '0')} KM/H`;

    // Update Live Location card
    const coordStr = `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)} · ±${Math.round(pos.accuracy || 0)}M ${pos.provider || ''}`;
    el.liveLocationCoords.textContent = pos.simulated ? `SIMULATED · ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : coordStr;
    if (!state.livePlaceName) {
      el.liveLocationTitle.textContent = pos.simulated ? 'SIMULATED POSITION' : 'LIVE GPS LOCKED';
    }

    if (!pos.simulated) {
      window.TraxySearch.reverseGeocode(pos.lat, pos.lng, !hadPos).then((place) => {
        if (place && !state.simMode) {
          state.livePlaceName = place;
          el.liveLocationTitle.textContent = place;
          el.mapLiveStrip.textContent = `LIVE: ${place} (${speedTxt})`;
        }
      });
    } else {
      el.mapLiveStrip.textContent = `SIM: ${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)} (${speedTxt})`;
    }

    // Update Telemetry Readouts
    el.mainDistValue.textContent = roadTxt;
    el.distSourceLabel.textContent =
      evalRes.mode === 'HAVERSINE'
        ? 'DIRECT DIST (HAVERSINE FALLBACK)'
        : `ROAD DIST (${evalRes.mode})`;

    el.speedSourceLabel.textContent = `SPEED (${tracked.source})`;
    el.liveSpeedValue.textContent = speedTxt;
    el.haversineDistValue.textContent = `${directTxt} KM`;
    el.etaValue.textContent = window.NightBusGeo.formatEtaOnly(effectiveKm, tracked.speedKmh);
    el.gpsFixLabel.textContent = pos.simulated
      ? 'GPS: SIMULATED'
      : `GPS: ±${Math.round(pos.accuracy || 0)}M`;

    const totalRef = (state.activeRoute && state.activeRoute.totalDistKm) || 50;
    const pct = Math.min(100, Math.max(0, (1 - effectiveKm / Math.max(totalRef, 1)) * 100));
    el.dotMeterFill.style.width = `${pct.toFixed(1)}%`;

    const triggerOffsetPct = Math.min(50, Math.max(4, (state.radiusKm / Math.max(totalRef, 1)) * 100));
    el.dotMeterTriggerMark.style.right = `${triggerOffsetPct.toFixed(1)}%`;

    // Update Map HUD & live marker
    el.mapRoadDist.textContent = `${roadTxt} KM`;
    el.mapSpeedText.textContent = speedTxt;
    window.NightBusMap.updateBusPosition(pos.lat, pos.lng, pos.accuracy);

    // Fetch real road route from actual live GPS on first fix
    if (!hadPos && !pos.simulated) {
      preloadRouteForSelectedStop(true).catch(() => {});
    } else if (!pos.simulated && state.tracking && window.NightBusRouting.shouldRefreshOsrm(state.activeRoute, evalRes)) {
      if (Date.now() - state.lastOsrmSyncAt > 45000) {
        preloadRouteForSelectedStop(true).catch(() => {});
      }
    }

    if (state.tracking) {
      if (state.alarmStatus === 'ARMED' && effectiveKm <= state.radiusKm) {
        triggerWakeAlarm();
      } else if (state.alarmStatus === 'ACKNOWLEDGED' && effectiveKm > state.radiusKm + 0.5) {
        state.alarmStatus = 'ARMED';
        updateBadgesAndStatus();
      }
    }
  }

  /* ---------------- Live Location Feed (Native + WebView Fallback) ---------------- */
  function startLiveGpsPreview() {
    // 1. Hook native Android LocationManager stream (Doppler speed + GPS accuracy)
    window.__onTraxyNativeLocation = function (nativeLoc) {
      if (state.simMode || !nativeLoc) return;
      handlePositionUpdate({
        lat: nativeLoc.lat,
        lng: nativeLoc.lng,
        accuracy: nativeLoc.accuracy,
        hasHardwareSpeed: !!nativeLoc.hasSpeed,
        speedKmh: nativeLoc.hasSpeed ? nativeLoc.speedMps * 3.6 : 0,
        provider: nativeLoc.provider || 'GPS',
        timestamp: nativeLoc.timestamp || Date.now(),
        simulated: false
      });
    };

    // 2. Fallback to browser Geolocation API when running on Mac/desktop/PWA
    if (!window.NightBusNative && 'geolocation' in navigator && state.previewWatchId === null) {
      state.previewWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (state.simMode) return;
          const hasSpd = typeof pos.coords.speed === 'number' && !Number.isNaN(pos.coords.speed);
          handlePositionUpdate({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            hasHardwareSpeed: hasSpd,
            speedKmh: hasSpd ? pos.coords.speed * 3.6 : 0,
            provider: 'WEB',
            timestamp: pos.timestamp || Date.now(),
            simulated: false
          });
        },
        (err) => {
          if (!state.lastPos) {
            el.gpsFixLabel.textContent = `GPS WAIT (${err.code})`;
          }
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
      );
    }
  }

  /* ---------------- Alarm Lifecycle ---------------- */
  function triggerWakeAlarm() {
    state.alarmStatus = 'RINGING';
    window.NightBusAlarmAudio.startAlarm();
    updateBadgesAndStatus();
  }

  function acknowledgeAlarm() {
    window.NightBusAlarmAudio.stopAlarm();
    state.alarmStatus = state.tracking ? 'ACKNOWLEDGED' : 'IDLE';
    updateBadgesAndStatus();
  }

  /* ---------------- Tracking Start / Stop ---------------- */
  async function startTracking() {
    window.NightBusAlarmAudio.unlockAudio();

    if (state.simMode) {
      state.tracking = true;
      state.alarmStatus = 'ARMED';
      speedTracker.reset();
      updateBadgesAndStatus();
      const route = await preloadRouteForSelectedStop(false);
      window.NightBusSimulator.start(route, (simPos) => {
        handlePositionUpdate(simPos);
      });
      return;
    }

    if (window.NightBusNative && typeof window.NightBusNative.startTrip === 'function') {
      try {
        window.NightBusNative.requestPermissions();
        if (typeof window.NightBusNative.startTripWithAudio === 'function') {
          window.NightBusNative.startTripWithAudio(
            state.selectedStop.name,
            state.selectedStop.lat,
            state.selectedStop.lng,
            state.radiusKm,
            state.settings.soundType,
            state.settings.volumePct / 100,
            state.settings.vibrate
          );
        } else {
          window.NightBusNative.startTrip(
            state.selectedStop.name,
            state.selectedStop.lat,
            state.selectedStop.lng,
            state.radiusKm
          );
        }
      } catch (_) {}
    } else {
      const native = getNativeWakePlugin();
      if (native && typeof native.startTrip === 'function') {
        try {
          await native.requestPermissions();
          await native.startTrip({
            stopName: state.selectedStop.name,
            destLat: state.selectedStop.lat,
            destLng: state.selectedStop.lng,
            radiusKm: state.radiusKm
          });
        } catch (_) {}
      }
    }

    state.tracking = true;
    state.alarmStatus = 'ARMED';
    updateBadgesAndStatus();
    startLiveGpsPreview();
    preloadRouteForSelectedStop(false);
  }

  function stopTracking() {
    state.tracking = false;
    window.NightBusSimulator.stop();

    if (window.NightBusNative && typeof window.NightBusNative.stopTrip === 'function') {
      try { window.NightBusNative.stopTrip(); } catch (_) {}
    } else {
      const native = getNativeWakePlugin();
      if (native && typeof native.stopTrip === 'function') {
        native.stopTrip().catch(() => {});
      }
    }

    window.NightBusAlarmAudio.stopAlarm();
    state.alarmStatus = 'IDLE';
    updateBadgesAndStatus();
  }

  /* ---------------- Event Bindings ---------------- */
  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    el.destSummaryBtn.addEventListener('click', () => {
      switchTab('stops');
      setTimeout(() => el.placeSearchInput.focus(), 100);
    });

    el.quickMapPinBtn.addEventListener('click', () => {
      switchTab('map');
      setDropPinUi(true);
    });

    el.stopsDropPinBtn.addEventListener('click', () => {
      switchTab('map');
      setDropPinUi(true);
    });

    el.dropPinBtn.addEventListener('click', () => {
      setDropPinUi(!window.NightBusMap.isPickPinMode());
    });

    window.NightBusMap.setOnPinDropped(async (lat, lng) => {
      setDropPinUi(false);
      el.routeBadge.textContent = 'RESOLVING PIN...';
      const label = await window.TraxySearch.reverseGeocode(lat, lng, true);
      await selectDestinationPlace({
        name: label || 'MAP PIN',
        corridor: `Map Pin · ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        lat,
        lng
      }, false);
    });

    el.placeSearchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      runPlaceSearch();
    });

    el.openSettingsBtn.addEventListener('click', () => {
      renderSettingsUi();
      el.settingsModal.classList.remove('hidden');
    });

    el.closeSettingsBtn.addEventListener('click', () => {
      if (window.NightBusAlarmAudio.getIsRinging() && state.alarmStatus !== 'RINGING') {
        window.NightBusAlarmAudio.stopAlarm();
      }
      el.settingsModal.classList.add('hidden');
      renderSettingsUi();
    });

    el.rideModeGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-btn');
      if (!btn) return;
      state.settings.rideMode = btn.dataset.ride;
      saveAndSyncSettings();
      updateBadgesAndStatus();
    });

    el.alarmSoundGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-btn');
      if (!btn) return;
      state.settings.soundType = btn.dataset.sound;
      saveAndSyncSettings();
    });

    el.volumeSlider.addEventListener('input', (e) => {
      state.settings.volumePct = parseInt(e.target.value, 10);
      saveAndSyncSettings();
    });

    el.vibrateToggle.addEventListener('change', (e) => {
      state.settings.vibrate = e.target.checked;
      saveAndSyncSettings();
    });

    el.previewSoundBtn.addEventListener('click', () => {
      window.NightBusAlarmAudio.unlockAudio();
      if (window.NightBusAlarmAudio.getIsRinging()) {
        window.NightBusAlarmAudio.stopAlarm();
      } else {
        window.NightBusAlarmAudio.startAlarm();
      }
      renderSettingsUi();
    });

    el.radiusSlider.addEventListener('input', (e) => {
      state.radiusKm = parseFloat(e.target.value);
      localStorage.setItem(RADIUS_KEY, String(state.radiusKm));
      updateRadiusUi();
    });

    el.simToggle.addEventListener('change', () => {
      const wasTracking = state.tracking;
      if (wasTracking) stopTracking();
      state.simMode = el.simToggle.checked;
      state.livePlaceName = '';
      speedTracker.reset();
      updateBadgesAndStatus();
      preloadRouteForSelectedStop(false);
    });

    el.simSpeedBtn.addEventListener('click', () => {
      const speed = window.NightBusSimulator.toggleSpeed();
      el.simSpeedBtn.textContent = speed + 'X';
    });

    el.simJumpBtn.addEventListener('click', () => {
      window.NightBusSimulator.jumpToKmBeforeEnd(5.0);
    });

    el.testAlarmBtn.addEventListener('click', () => {
      window.NightBusAlarmAudio.unlockAudio();
      if (state.alarmStatus === 'RINGING') {
        acknowledgeAlarm();
      } else {
        triggerWakeAlarm();
      }
    });

    el.awakeBtn.addEventListener('click', acknowledgeAlarm);

    el.startStopBtn.addEventListener('click', () => {
      if (state.tracking) stopTracking();
      else startTracking();
    });

    el.centerBusBtn.addEventListener('click', () => window.NightBusMap.centerOnBus());
    el.fitRouteBtn.addEventListener('click', () => window.NightBusMap.fitRoute());
    el.refreshRouteBtn.addEventListener('click', () => preloadRouteForSelectedStop(true));

    el.simOriginSelect.addEventListener('change', (e) => setSimOrigin(e.target.value));

    document.getElementById('simSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      runSimSearch();
    });

    document.getElementById('clearHistoryBtn').addEventListener('click', clearHistory);

    el.toggleAddStopBtn.addEventListener('click', () => {
      el.addStopForm.classList.toggle('hidden');
    });

    el.useGpsForStopBtn.addEventListener('click', () => {
      if (state.lastPos && !state.lastPos.simulated) {
        el.customLatInput.value = state.lastPos.lat.toFixed(5);
        el.customLngInput.value = state.lastPos.lng.toFixed(5);
        return;
      }
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          el.customLatInput.value = pos.coords.latitude.toFixed(5);
          el.customLngInput.value = pos.coords.longitude.toFixed(5);
        },
        () => {
          alert('Unable to read GPS location. Enter coordinates manually.');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });

    el.addStopForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = el.customNameInput.value.trim();
      const corridor = el.customNoteInput.value.trim();
      const lat = parseFloat(el.customLatInput.value);
      const lng = parseFloat(el.customLngInput.value);
      if (!name || Number.isNaN(lat) || Number.isNaN(lng)) return;

      el.addStopForm.reset();
      el.addStopForm.classList.add('hidden');
      selectDestinationPlace({ name, corridor, lat, lng }, true);
    });
  }

  /* ---------------- Boot ---------------- */
  function init() {
    saveAndSyncSettings();
    bindEvents();
    renderStops();
    syncDestinationUi();
    updateRadiusUi();
    updateBadgesAndStatus();
    startLiveGpsPreview();

    preloadRouteForSelectedStop(false).then((route) => {
      updateRouteBadge(route);
    });
  }

  init();
})();
