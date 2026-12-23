/* Preset Sri Lankan bus/train stops and custom stop persistence */
window.NightBusStops = (function () {
  const STORAGE_KEY = 'nightbus_custom_stops_v1';
  const SELECTED_KEY = 'nightbus_selected_stop_id_v1';

  const PRESET_STOPS = [
    {
      id: 'colombo-2',
      name: 'COLOMBO 2',
      corridor: 'Slave Island / Fort · A1/A2/A4 Hub',
      lat: 6.9219,
      lng: 79.8548,
      preset: true
    },
    {
      id: 'maharagama',
      name: 'MAHARAGAMA',
      corridor: 'A4 High Level · E01 Highway Link',
      lat: 6.8480,
      lng: 79.9265,
      preset: true
    },
    {
      id: 'bandarawela',
      name: 'BANDARAWELA',
      corridor: 'A4 / A16 Hill Country Winding Route',
      lat: 6.8300,
      lng: 80.9960,
      preset: true
    },
    {
      id: 'galle',
      name: 'GALLE',
      corridor: 'A2 Coastal / E01 Southern Expressway',
      lat: 6.0367,
      lng: 80.2170,
      preset: true
    }
  ];

  function loadCustomStops() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveCustomStops(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (_) {
      // Ignore quota errors on restricted storage
    }
  }

  function getAllStops() {
    return [...PRESET_STOPS, ...loadCustomStops()];
  }

  function getSelectedStopId() {
    return localStorage.getItem(SELECTED_KEY) || 'bandarawela';
  }

  function setSelectedStopId(id) {
    localStorage.setItem(SELECTED_KEY, id);
  }

  function getSelectedStop() {
    const all = getAllStops();
    const id = getSelectedStopId();
    return all.find((s) => s.id === id) || PRESET_STOPS[2];
  }

  function addCustomStop({ name, corridor, lat, lng }) {
    const custom = loadCustomStops();
    const stop = {
      id: 'custom-' + Date.now(),
      name: String(name).trim().toUpperCase(),
      corridor: (corridor && String(corridor).trim()) || 'Custom GPS Stop',
      lat: Number(lat),
      lng: Number(lng),
      preset: false
    };
    custom.push(stop);
    saveCustomStops(custom);
    setSelectedStopId(stop.id);
    return stop;
  }

  function deleteCustomStop(id) {
    const filtered = loadCustomStops().filter((s) => s.id !== id);
    saveCustomStops(filtered);
    if (getSelectedStopId() === id) {
      setSelectedStopId('bandarawela');
    }
  }

  function clearCustomStops() {
    saveCustomStops([]);
    if (getSelectedStopId().startsWith('custom-')) setSelectedStopId('bandarawela');
  }

  return {
    clearCustomStops,
    PRESET_STOPS,
    getAllStops,
    getSelectedStop,
    getSelectedStopId,
    setSelectedStopId,
    addCustomStop,
    deleteCustomStop
  };
})();
