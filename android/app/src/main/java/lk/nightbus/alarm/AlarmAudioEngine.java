package lk.nightbus.alarm;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

/**
 * Native USAGE_ALARM buzzer + vibration engine for Traxy.
 * Supports 4 synthesized offline alarm profiles (retro, siren, chime, horn),
 * configurable volume (0.01..1.0), and vibration toggle.
 */
public final class AlarmAudioEngine {

    private static volatile boolean ringing = false;
    private static Thread audioThread = null;
    private static PowerManager.WakeLock wakeLock = null;

    private AlarmAudioEngine() {}

    public static boolean isRinging() {
        return ringing;
    }

    public static void start(final Context context) {
        start(context, "retro", 0.85f, true);
    }

    public static synchronized void start(
        final Context context,
        final String soundType,
        final float volume,
        final boolean vibrate
    ) {
        if (ringing) {
            stop(context);
        }
        ringing = true;

        final String mode = soundType != null ? soundType : "retro";
        final float clampedVol = Math.max(0.01f, Math.min(1.0f, volume));

        acquireWakeLock(context.getApplicationContext());
        if (vibrate) {
            startVibration(context.getApplicationContext());
        }

        audioThread = new Thread(() -> {
            final int sampleRate = 22050;
            final int cycleSamples = (int) (sampleRate * 1.15);
            final short[] pcm = buildWaveform(mode, sampleRate, cycleSamples, clampedVol);

            int minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );

            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(Math.max(minBuf, pcm.length * 2))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();

            try {
                AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    int maxVol = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                    int targetVol = Math.max(1, Math.round(maxVol * clampedVol));
                    am.setStreamVolume(AudioManager.STREAM_ALARM, targetVol, 0);
                }
                track.play();
                while (ringing) {
                    track.write(pcm, 0, pcm.length);
                }
            } catch (Throwable ignored) {
                // Vibration + notification remain active
            } finally {
                try {
                    track.stop();
                    track.release();
                } catch (Throwable ignored) {}
            }
        }, "TraxyAlarmAudio");
        audioThread.start();
    }

    private static short[] buildWaveform(String mode, int sampleRate, int cycleSamples, float volume) {
        short[] pcm = new short[cycleSamples];
        for (int i = 0; i < cycleSamples; i++) {
            double t = (double) i / sampleRate;
            double val = 0.0;

            if ("siren".equals(mode)) {
                double phase = (t % 0.92);
                if (t < 0.92) {
                    double freq = phase < 0.46
                        ? 700.0 + (720.0 * (phase / 0.46))
                        : 1420.0 - (720.0 * ((phase - 0.46) / 0.46));
                    val = Math.sin(2.0 * Math.PI * freq * t);
                }
            } else if ("chime".equals(mode)) {
                if (t < 0.25) {
                    val = 0.65 * Math.sin(2.0 * Math.PI * 523.25 * t) + 0.35 * Math.sin(2.0 * Math.PI * 1046.5 * t);
                } else if (t >= 0.28 && t < 0.53) {
                    val = 0.65 * Math.sin(2.0 * Math.PI * 659.25 * t) + 0.35 * Math.sin(2.0 * Math.PI * 1318.5 * t);
                } else if (t >= 0.56 && t < 0.92) {
                    val = 0.65 * Math.sin(2.0 * Math.PI * 783.99 * t) + 0.35 * Math.sin(2.0 * Math.PI * 1567.98 * t);
                }
            } else if ("horn".equals(mode)) {
                boolean active = (t < 0.36) || (t >= 0.48 && t <= 0.90);
                if (active) {
                    double s1 = Math.sin(2.0 * Math.PI * 392.0 * t) >= 0 ? 1.0 : -1.0;
                    double s2 = Math.sin(2.0 * Math.PI * 493.88 * t);
                    val = 0.55 * s1 + 0.45 * s2;
                }
            } else {
                // retro
                boolean active = (t < 0.22) || (t >= 0.30 && t <= 0.52) || (t >= 0.60 && t <= 0.90);
                if (active) {
                    double s1 = Math.sin(2.0 * Math.PI * 880.0 * t) >= 0 ? 1.0 : -1.0;
                    double s2 = Math.sin(2.0 * Math.PI * 1174.66 * t);
                    val = 0.55 * s1 + 0.45 * s2;
                }
            }

            int sample = (int) (val * Short.MAX_VALUE * 0.92 * volume);
            if (sample > Short.MAX_VALUE) sample = Short.MAX_VALUE;
            if (sample < Short.MIN_VALUE) sample = Short.MIN_VALUE;
            pcm[i] = (short) sample;
        }
        return pcm;
    }

    public static synchronized void stop(Context context) {
        ringing = false;
        if (audioThread != null) {
            audioThread.interrupt();
            audioThread = null;
        }
        stopVibration(context.getApplicationContext());
        releaseWakeLock();
    }

    private static void startVibration(Context context) {
        long[] pattern = new long[]{0, 450, 140, 450, 140, 700, 300};
        Vibrator vibrator = getVibrator(context);
        if (vibrator == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
        } else {
            vibrator.vibrate(pattern, 0);
        }
    }

    private static void stopVibration(Context context) {
        Vibrator vibrator = getVibrator(context);
        if (vibrator != null) vibrator.cancel();
    }

    private static Vibrator getVibrator(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }

    private static void acquireWakeLock(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        if (wakeLock == null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Traxy::AlarmLock");
        }
        if (!wakeLock.isHeld()) {
            wakeLock.acquire(10 * 60 * 1000L);
        }
    }

    private static void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable ignored) {}
    }
}
