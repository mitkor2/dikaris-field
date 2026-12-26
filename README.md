# dikaris-field

Field investigation app for rangers: GPS, evidence photos, voice notes, video, compass, distances, forensic protocols and Word reports in one case. Installable web app that works offline. Cases stay on the device and are never uploaded. Three things use the network: map tiles, the optional one-time download of the speech model (from huggingface.co; recordings are transcribed on the phone), and the optional "Suggest area from GPS" button, which sends a position rounded to about 100 m to OpenStreetMap's Nominatim.

**Test version.** Use made-up cases only.

Logo, images and fonts belong to Dikaris or their licensors and are not free to reuse. Leaflet: BSD-2 (`vendor/leaflet-LICENSE`). docx-preview: Apache-2.0 (`vendor/docx-preview-LICENSE`). JSZip: MIT or GPL-3.0 (`vendor/jszip-LICENSE`). transformers.js: Apache-2.0, ONNX Runtime Web: MIT (`vendor/stt/`). Speech model: OpenAI Whisper base. jsPDF: MIT (`vendor/jspdf-LICENSE`). Noto Sans: OFL (`assets/noto-OFL.txt`). Maps: OpenStreetMap contributors, OpenTopoMap (CC-BY-SA), Esri World Imagery, PDOK / Kadaster.

Languages: English is the source text, Dutch sits next to it in the code, the others are in `js/lang/`. A missing text falls back to English. Raise `VERSION` in `sw.js` with every release.

The protocols in `js/protocols.js` and the report templates are drafts. A forensic expert, and the organisation that uses them, must review them before real use.

## Tests

`node tests/qa.mjs` opens the app in a simulated phone and uses every function; name one or more scenarios to run only those (`node tests/qa.mjs word lock`). It needs Playwright (`cd tests && npm install && npx playwright install chromium`). GitHub runs it on every push. `node tools/strings.mjs` checks the translations.

## Word templates

Any `.docx` works. Link its headings, cells and tables in the app (Settings, Organisation), or type fields in Word: `{case.ref}` for a value, `{@evidence_sheets}` alone on a line for a block, `{#evidence}{code} ... {/evidence}` around a table row to repeat it for each evidence item. The app lists all fields on the page where a template is linked.
