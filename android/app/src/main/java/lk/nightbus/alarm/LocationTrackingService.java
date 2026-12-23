package lk.nightbus.alarm;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

import java.util.Locale;

/**
 * Pure Android SDK Foreground Location Service using LocationManager.
 * Survives screen lock and works on all Android devices (with or without Play Services).
 */
public class LocationTrackingService extends Service {

    public static final String ACTION_START = "lk.nightbus.alarm.START";
    public static final String ACTION_STOP = "lk.nightbus.alarm.STOP";
    public static final String ACTION_ACK_ALARM = "lk.nightbus.alarm.ACK";

    public static final String EXTRA_STOP_NAME = "stopName";
    public static final String EXTRA_DEST_LAT = "destLat";
    public static final String EXTRA_DEST_LNG = "destLng";
    public static final String EXTRA_RADIUS_KM = "radiusKm";
    public static final String EXTRA_SOUND_TYPE = "soundType";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_VIBRATE = "vibrate";

    private static final String TRACKING_CHANNEL_ID = "nightbus_tracking";
    private static final String ALARM_CHANNEL_ID = "nightbus_alarm_urgent";
    private static final int NOTIF_ID_TRACKING = 1001;
    private static final int NOTIF_ID_ALARM = 1002;

    private LocationManager locationManager;
    private String stopName = "DESTINATION";
    private double destLat = 6.8300;
    private double destLng = 80.9960;
    private double radiusKm = 3.0;
    private String soundType = "retro";
    private float volume = 0.85f;
    private boolean vibrate = true;
    private long currentIntervalMs = -1L;
    private boolean alarmTriggered = false;

    private final LocationListener listener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            evaluateLocation(location);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        createNotificationChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;

        if (ACTION_STOP.equals(action)) {
            AlarmAudioEngine.stop(this);
            stopLocationUpdates();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_ACK_ALARM.equals(action)) {
            AlarmAudioEngine.stop(this);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID_ALARM);
            return START_STICKY;
        }

        if (intent != null) {
            String s = intent.getStringExtra(EXTRA_STOP_NAME);
            if (s != null) stopName = s;
            destLat = intent.getDoubleExtra(EXTRA_DEST_LAT, destLat);
            destLng = intent.getDoubleExtra(EXTRA_DEST_LNG, destLng);
            radiusKm = intent.getDoubleExtra(EXTRA_RADIUS_KM, radiusKm);
            String st = intent.getStringExtra(EXTRA_SOUND_TYPE);
            if (st != null) soundType = st;
            volume = intent.getFloatExtra(EXTRA_VOLUME, volume);
            vibrate = intent.getBooleanExtra(EXTRA_VIBRATE, vibrate);
        }
        alarmTriggered = false;

        Notification notif = buildTrackingNotification("Waiting for GPS fix...");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID_TRACKING, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIF_ID_TRACKING, notif);
        }

        scheduleLocationUpdates(12000L);
        return START_STICKY;
    }

    private void evaluateLocation(Location loc) {
        double distKm = haversineKm(loc.getLatitude(), loc.getLongitude(), destLat, destLng);
        String msg = String.format(Locale.US, "%.1f km to %s (wake: %.1f km)", distKm, stopName, radiusKm);

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIF_ID_TRACKING, buildTrackingNotification(msg));
        }

        if (distKm > 20.0) {
            scheduleLocationUpdates(30000L);
        } else if (distKm > 6.0) {
            scheduleLocationUpdates(12000L);
        } else {
            scheduleLocationUpdates(3000L);
        }

        if (!alarmTriggered && distKm <= radiusKm) {
            alarmTriggered = true;
            AlarmAudioEngine.start(this, soundType, volume, vibrate);
            if (nm != null) {
                nm.notify(NOTIF_ID_ALARM, buildAlarmNotification(distKm));
            }
        }
    }

    @SuppressLint("MissingPermission")
    private void scheduleLocationUpdates(long intervalMs) {
        if (locationManager == null || currentIntervalMs == intervalMs) return;
        currentIntervalMs = intervalMs;
        try {
            locationManager.removeUpdates(listener);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    intervalMs,
                    10f,
                    listener,
                    Looper.getMainLooper()
                );
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    Math.max(intervalMs, 15000L),
                    25f,
                    listener,
                    Looper.getMainLooper()
                );
            }
        } catch (SecurityException ignored) {
            // Runtime permission not granted
        }
    }

    private void stopLocationUpdates() {
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(listener);
            } catch (Throwable ignored) {}
        }
        currentIntervalMs = -1L;
    }

    private double haversineKm(double lat1, double lng1, double lat2, double lng2) {
        final double r = 6371.0088;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
            * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return r * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            NotificationChannel tracking = new NotificationChannel(
                TRACKING_CHANNEL_ID,
                "Traxy Ride Guard",
                NotificationManager.IMPORTANCE_LOW
            );
            tracking.setDescription("Persistent status while riding in a car, bus, or train");

            NotificationChannel alarm = new NotificationChannel(
                ALARM_CHANNEL_ID,
                "Wake-Up Alarm",
                NotificationManager.IMPORTANCE_HIGH
            );
            alarm.setDescription("High-priority wake alarm when approaching stop");

            nm.createNotificationChannel(tracking);
            nm.createNotificationChannel(alarm);
        }
    }

    private Notification buildTrackingNotification(String text) {
        PendingIntent openIntent = PendingIntent.getActivity(
            this,
            0,
            new Intent(this, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, TRACKING_CHANNEL_ID)
            : new Notification.Builder(this);

        return builder
            .setContentTitle("TRAXY GUARD // " + stopName)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .build();
    }

    private Notification buildAlarmNotification(double distKm) {
        PendingIntent openIntent = PendingIntent.getActivity(
            this,
            1,
            new Intent(this, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent ackIntent = PendingIntent.getService(
            this,
            2,
            new Intent(this, LocationTrackingService.class).setAction(ACTION_ACK_ALARM),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, ALARM_CHANNEL_ID)
            : new Notification.Builder(this);

        return builder
            .setContentTitle("WAKE UP! APPROACHING " + stopName)
            .setContentText(String.format(Locale.US, "%.1f km remaining — Tap I'M AWAKE", distKm))
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setFullScreenIntent(openIntent, true)
            .addAction(new Notification.Action.Builder(null, "I'M AWAKE / STOP", ackIntent).build())
            .setOngoing(true)
            .build();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        AlarmAudioEngine.stop(this);
        stopLocationUpdates();
        super.onDestroy();
    }
}
