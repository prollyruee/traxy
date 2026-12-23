/* Configurable Alarm Engine: 4 retro/ride sounds + volume + vibration + Native Bridge */
window.NightBusAlarmAudio = (function () {
  let audioCtx = null;
  let loopTimer = null;
  let vibTimer = null;
  let isRinging = false;

  let settings = {
    soundType: 'retro', // 'retro' | 'siren' | 'chime' | 'horn'
    volumePct: 85,      // 10..100
    vibrate: true
  };

  function configure(next) {
    if (!next) return;
    if (next.soundType) settings.soundType = next.soundType;
    if (typeof next.volumePct === 'number') {
      settings.volumePct = Math.min(100, Math.max(10, next.volumePct));
    }
    if (typeof next.vibrate === 'boolean') settings.vibrate = next.vibrate;
  }

  function getSettings() {
    return { ...settings };
  }

  function getNativePlugin() {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WakeAlarm
      ? window.Capacitor.Plugins.WakeAlarm
      : null;
  }

  function unlockAudio() {
    try {
      const AudioContextCls = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCls) return;
      if (!audioCtx) audioCtx = new AudioContextCls();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) {}
  }

  function playTone(freq1, freq2, type1, type2, startOffsetSec, durationSec, endFreq1) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime + startOffsetSec;
    const peakGain = (settings.volumePct / 100) * 0.72;

    const osc1 = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc1.type = type1;
    osc1.frequency.setValueAtTime(freq1, now);
    if (endFreq1) {
      osc1.frequency.linearRampToValueAtTime(endFreq1, now + durationSec);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.02, peakGain), now + 0.015);
    gain.gain.setValueAtTime(Math.max(0.02, peakGain), now + durationSec - 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc1.connect(gain);

    let osc2 = null;
    if (freq2) {
      osc2 = audioCtx.createOscillator();
      osc2.type = type2 || type1;
      osc2.frequency.setValueAtTime(freq2, now);
      osc2.connect(gain);
      osc2.start(now);
      osc2.stop(now + durationSec + 0.01);
    }

    gain.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + durationSec + 0.01);
  }

  function triggerPulseCycle() {
    if (!isRinging) return;
    unlockAudio();
    if (!audioCtx) return;

    switch (settings.soundType) {
      case 'siren':
        playTone(700, null, 'sawtooth', null, 0.0, 0.45, 1420);
        playTone(1420, null, 'sawtooth', null, 0.46, 0.45, 700);
        break;
      case 'chime':
        playTone(523.25, 1046.5, 'sine', 'triangle', 0.0, 0.25);
        playTone(659.25, 1318.5, 'sine', 'triangle', 0.28, 0.25);
        playTone(783.99, 1567.98, 'sine', 'triangle', 0.56, 0.36);
        break;
      case 'horn':
        playTone(392.0, 493.88, 'sawtooth', 'square', 0.0, 0.36);
        playTone(392.0, 493.88, 'sawtooth', 'square', 0.48, 0.42);
        break;
      case 'retro':
      default:
        playTone(880, 1174.66, 'square', 'sawtooth', 0.0, 0.22);
        playTone(880, 1174.66, 'square', 'sawtooth', 0.30, 0.22);
        playTone(880, 1174.66, 'square', 'sawtooth', 0.60, 0.30);
        break;
    }
  }

  function triggerVibrationCycle() {
    if (!isRinging || !settings.vibrate || !navigator.vibrate) return;
    try {
      navigator.vibrate([450, 120, 450, 120, 650, 300]);
    } catch (_) {}
  }

  function startAlarm() {
    if (isRinging) return;
    isRinging = true;
    unlockAudio();

    const webNative = window.NightBusNative || null;
    if (webNative && typeof webNative.triggerAlarmNow === 'function') {
      try {
        if (typeof webNative.triggerAlarmWithSettings === 'function') {
          webNative.triggerAlarmWithSettings(settings.soundType, settings.volumePct / 100, settings.vibrate);
        } else {
          webNative.triggerAlarmNow();
        }
      } catch (_) {}
    } else {
      const native = getNativePlugin();
      if (native && typeof native.triggerAlarmNow === 'function') {
        native.triggerAlarmNow().catch(() => {});
      }
      triggerPulseCycle();
      loopTimer = setInterval(triggerPulseCycle, 1250);
    }

    // In WebView browser mode (not native APK), run WebAudio loop
    if (!webNative) {
      if (!loopTimer) {
        triggerPulseCycle();
        loopTimer = setInterval(triggerPulseCycle, 1250);
      }
    }

    triggerVibrationCycle();
    vibTimer = setInterval(triggerVibrationCycle, 2200);
  }

  function stopAlarm() {
    isRinging = false;
    if (loopTimer) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    if (vibTimer) {
      clearInterval(vibTimer);
      vibTimer = null;
    }
    if (navigator.vibrate) {
      try {
        navigator.vibrate(0);
      } catch (_) {}
    }

    const webNative = window.NightBusNative || null;
    if (webNative && typeof webNative.acknowledgeAlarm === 'function') {
      try { webNative.acknowledgeAlarm(); } catch (_) {}
    } else {
      const native = getNativePlugin();
      if (native && typeof native.acknowledgeAlarm === 'function') {
        native.acknowledgeAlarm().catch(() => {});
      }
    }
  }

  function getIsRinging() {
    return isRinging;
  }

  return {
    configure,
    getSettings,
    unlockAudio,
    startAlarm,
    stopAlarm,
    getIsRinging
  };
})();
