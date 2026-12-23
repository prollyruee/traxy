# Traxy

A GPS wake-up alarm for Android. Pick a destination, set a wake radius, and Traxy alerts you as you get close. Made for car, bus and train rides.

## Features

- Alarm triggered by distance to your destination
- Adjustable wake radius
- Map view with pin drop, place search and road routing
- Preset Sri Lankan stops, plus your own saved stops
- Choice of alarm sounds, volume and vibration
- Ride simulator for testing without travelling

## Built with

- Java (Android WebView and location service)
- HTML, CSS and JavaScript
- Leaflet and OpenStreetMap
- Photon and Nominatim for search, OSRM for routing

## Build the APK

You need JDK 17 and the Android SDK (set `ANDROID_HOME`).

```bash
./build-apk.sh
```

The script creates `Traxy.apk` in the project folder.

## Preview in a browser (macOS)

```bash
./run-mac.command
```

Then open http://localhost:8080. Background tracking needs the Android app.

## Note

Do not rely on Traxy as your only alarm. GPS can be weak or delayed, and Android battery settings can stop background apps.
