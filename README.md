# dikaris-field

Field investigation app for rangers: GPS, evidence photos, compass, distances and notes in one case. Installable web app that works offline. Cases stay on the device and are never uploaded. Two things use the network: map tiles, and the optional "Suggest area from GPS" button, which sends a position rounded to about 100 m to OpenStreetMap's Nominatim.

**Test version.** Use made-up cases only.

Logo, images and fonts belong to Dikaris or their licensors and are not free to reuse. Leaflet: BSD-2 (`vendor/leaflet-LICENSE`). jsPDF: MIT (`vendor/jspdf-LICENSE`). Noto Sans: OFL (`assets/noto-OFL.txt`). Maps: OpenStreetMap contributors, OpenTopoMap (CC-BY-SA), Esri World Imagery, PDOK / Kadaster.

Languages: English is the source text, Dutch sits next to it in the code, the others are in `js/lang/`. A missing text falls back to English. Raise `VERSION` in `sw.js` with every release.
