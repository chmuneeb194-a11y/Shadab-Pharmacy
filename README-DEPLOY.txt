SHADAB PHARMACY — FORENSIC REPAIR PACKAGE
Date: 10 December 2026

Upload all files in this folder to the SAME GitHub Pages root folder:
- index.html
- sw.js
- manifest.webmanifest
- icon-192.png
- icon-512.png
- apple-touch-icon.png

Keep the existing Firebase configuration and Firebase Rules unchanged.
The HTML still references ./sw.js and ./manifest.webmanifest.
After deployment, clear the old site cache / service-worker cache on each test device
if an old cached build continues to appear.

Important testing limitation:
The updated HTML passed static JavaScript syntax and CSS parsing checks.
Live Firebase and real iPhone/Android/Desktop interaction testing has not yet been
completed in this environment. Do not treat this package as live-device verified.
