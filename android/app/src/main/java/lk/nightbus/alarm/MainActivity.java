package lk.nightbus.alarm;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Native WebView host for Traxy.
 * Serves www/ from https://traxy.local/ and streams live hardware LocationManager
 * fixes (including GPS Doppler speed) into the UI while the app is open.
 */
public class MainActivity extends Activity {

    private static final String VIRTUAL_HOST = "traxy.local";
    private static final int REQ_PERMISSIONS = 2001;

    private WebView webView;
    private LocationManager locationManager;
    private boolean pageReady = false;
    private Location lastFix = null;

    private final LocationListener uiLocationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location loc) {
            // Prefer GPS_PROVIDER over stale NETWORK_PROVIDER when GPS was recently seen
            if (lastFix != null
                && LocationManager.GPS_PROVIDER.equals(lastFix.getProvider())
                && !LocationManager.GPS_PROVIDER.equals(loc.getProvider())
                && (loc.getTime() - lastFix.getTime()) < 15000L) {
                return;
            }
            lastFix = loc;
            dispatchLocationToJs(loc);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF141413);
        setContentView(webView);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setGeolocationEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new NativeBridge(), "NightBusNative");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                String origin,
                GeolocationPermissions.Callback callback
            ) {
                callback.invoke(origin, true, false);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (url != null && VIRTUAL_HOST.equals(url.getHost())) {
                    String path = url.getPath();
                    if (path == null || "/".equals(path)) path = "/index.html";
                    String assetPath = path.startsWith("/") ? path.substring(1) : path;
                    try {
                        InputStream is = getAssets().open(assetPath);
                        return new WebResourceResponse(guessMime(assetPath), "UTF-8", is);
                    } catch (IOException ignored) {
                        return null;
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageReady = true;
                if (lastFix != null) {
                    dispatchLocationToJs(lastFix);
                }
            }
        });

        requestNeededPermissions();
        webView.loadUrl("https://" + VIRTUAL_HOST + "/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        startForegroundUiLocationUpdates();
    }

    @Override
    protected void onPause() {
        stopForegroundUiLocationUpdates();
        super.onPause();
    }

    @SuppressLint("MissingPermission")
    private void startForegroundUiLocationUpdates() {
        if (locationManager == null) return;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
            && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        try {
            locationManager.removeUpdates(uiLocationListener);
            Location cachedGps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location cachedNet = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            Location bestCached = cachedGps != null ? cachedGps : cachedNet;
            if (bestCached != null) {
                lastFix = bestCached;
                dispatchLocationToJs(bestCached);
            }

            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    1500L,
                    1.0f,
                    uiLocationListener,
                    Looper.getMainLooper()
                );
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    5000L,
                    10.0f,
                    uiLocationListener,
                    Looper.getMainLooper()
                );
            }
        } catch (SecurityException ignored) {}
    }

    private void stopForegroundUiLocationUpdates() {
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(uiLocationListener);
            } catch (Throwable ignored) {}
        }
    }

    private void dispatchLocationToJs(Location loc) {
        if (!pageReady || webView == null || loc == null) return;
        final String js = String.format(
            Locale.US,
            "window.__onTraxyNativeLocation && window.__onTraxyNativeLocation({lat:%.7f,lng:%.7f,accuracy:%.1f,hasSpeed:%s,speedMps:%.3f,provider:'%s',timestamp:%d});",
            loc.getLatitude(),
            loc.getLongitude(),
            loc.hasAccuracy() ? loc.getAccuracy() : 25.0f,
            loc.hasSpeed() ? "true" : "false",
            loc.hasSpeed() ? loc.getSpeed() : 0.0f,
            loc.getProvider() != null ? loc.getProvider().toUpperCase(Locale.US) : "GPS",
            loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis()
        );
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void requestNeededPermissions() {
        List<String> perms = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (!perms.isEmpty()) {
            requestPermissions(perms.toArray(new String[0]), REQ_PERMISSIONS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_PERMISSIONS) {
            startForegroundUiLocationUpdates();
        }
    }

    private String guessMime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    public class NativeBridge {
        @JavascriptInterface
        public void requestPermissions() {
            runOnUiThread(() -> MainActivity.this.requestNeededPermissions());
        }

        @JavascriptInterface
        public void startTrip(String stopName, double destLat, double destLng, double radiusKm) {
            startTripWithAudio(stopName, destLat, destLng, radiusKm, "retro", 0.85, true);
        }

        @JavascriptInterface
        public void startTripWithAudio(
            String stopName,
            double destLat,
            double destLng,
            double radiusKm,
            String soundType,
            double volume,
            boolean vibrate
        ) {
            Intent intent = new Intent(MainActivity.this, LocationTrackingService.class);
            intent.setAction(LocationTrackingService.ACTION_START);
            intent.putExtra(LocationTrackingService.EXTRA_STOP_NAME, stopName);
            intent.putExtra(LocationTrackingService.EXTRA_DEST_LAT, destLat);
            intent.putExtra(LocationTrackingService.EXTRA_DEST_LNG, destLng);
            intent.putExtra(LocationTrackingService.EXTRA_RADIUS_KM, radiusKm);
            intent.putExtra(LocationTrackingService.EXTRA_SOUND_TYPE, soundType);
            intent.putExtra(LocationTrackingService.EXTRA_VOLUME, (float) volume);
            intent.putExtra(LocationTrackingService.EXTRA_VIBRATE, vibrate);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        }

        @JavascriptInterface
        public void stopTrip() {
            Intent intent = new Intent(MainActivity.this, LocationTrackingService.class);
            intent.setAction(LocationTrackingService.ACTION_STOP);
            startService(intent);
        }

        @JavascriptInterface
        public void triggerAlarmNow() {
            AlarmAudioEngine.start(MainActivity.this);
        }

        @JavascriptInterface
        public void triggerAlarmWithSettings(String soundType, double volume, boolean vibrate) {
            AlarmAudioEngine.start(MainActivity.this, soundType, (float) volume, vibrate);
        }

        @JavascriptInterface
        public void acknowledgeAlarm() {
            Intent intent = new Intent(MainActivity.this, LocationTrackingService.class);
            intent.setAction(LocationTrackingService.ACTION_ACK_ALARM);
            startService(intent);
        }
    }
}
