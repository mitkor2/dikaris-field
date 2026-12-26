# dikaris-field

Field investigation app for rangers: GPS, evidence photos, voice notes, video, compass, distances, forensic protocols and Word reports in one case. Installable web app that works offline. Cases stay on the device, unless you turn on the sync with your own Google Drive; then they are encrypted on the phone before they are sent. There is no server of ours. Besides that sync, three things use the network: map tiles, the optional one-time download of the speech model (from huggingface.co; recordings are transcribed on the phone), and the optional "Suggest area from GPS" button, which sends a position rounded to about 100 m to OpenStreetMap's Nominatim.

**Test version.** Use made-up cases only.

Logo, images and fonts belong to Dikaris or their licensors and are not free to reuse. Leaflet: BSD-2 (`vendor/leaflet-LICENSE`). docx-preview: Apache-2.0 (`vendor/docx-preview-LICENSE`). JSZip: MIT or GPL-3.0 (`vendor/jszip-LICENSE`). transformers.js: Apache-2.0, ONNX Runtime Web: MIT (`vendor/stt/`). Speech model: OpenAI Whisper base. jsPDF: MIT (`vendor/jspdf-LICENSE`). Noto Sans: OFL (`assets/noto-OFL.txt`). Maps: OpenStreetMap contributors, OpenTopoMap (CC-BY-SA), Esri World Imagery, PDOK / Kadaster.

Languages: English is the source text, Dutch sits next to it in the code, the others are in `js/lang/`. A missing text falls back to English. Raise `VERSION` in `sw.js` with every release.

The protocols in `js/protocols.js` and the report templates are drafts. A forensic expert, and the organisation that uses them, must review them before real use.

## Sync with Google Drive

`js/sync.js` keeps cases in the user's own Drive. Every file is encrypted on the phone (AES-GCM, key from a password the user chooses with PBKDF2, 600,000 rounds). The app only asks for the scope `drive.file`, so it sees nothing but its own files. Everyone signs in with their own Google account and so sees only their own cases; on a second phone they use the same account and the same password. Phones only share cases when they use one shared account. Sync runs when someone presses the button, not in the background.

The client ID is in `DRIVE_CLIENT` in `js/config.js`, so users have nothing to set up. A copy of the app at another address needs its own, free of charge:

1. Create a project at console.cloud.google.com and enable the **Google Drive API**.
2. Under **Google Auth Platform**, fill in the consent screen (audience: external) and publish the app. `drive.file` is not a sensitive scope.
3. Create a client of the type **Web application** with this redirect URI: `https://mitkor2.github.io/dikaris-field/` (the app shows the right address).
4. Paste the client ID in the app (Settings, Sync with Google Drive), or put it in `DRIVE_CLIENT` in `js/config.js` so that it works for everyone. A client ID is not a secret. The client secret is not needed and must not be put here.

If a case is changed on two phones between syncs, nothing is overwritten: the user chooses which version goes on, and the other one is saved as a ZIP.

## Tests

`node tests/qa.mjs` opens the app in a simulated phone and uses every function; name one or more scenarios to run only those (`node tests/qa.mjs word lock`). It needs Playwright (`cd tests && npm install && npx playwright install chromium`). GitHub runs it on every push. `node tools/strings.mjs` checks the translations.

## Word templates

Any `.docx` works. Link its headings, cells and tables in the app (Settings, Organisation), or type fields in Word: `{case.ref}` for a value, `{@evidence_sheets}` alone on a line for a block, `{#evidence}{code} ... {/evidence}` around a table row to repeat it for each evidence item. The app lists all fields on the page where a template is linked.
