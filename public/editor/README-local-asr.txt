Local ASR (Vosk WASM) – Setup Notes

This project includes a scaffold to run fully local speech-to-text using Vosk in a Web Worker. To enable it:

1) Get the browser WASM build of Vosk
   - Place the following files under: public/editor/vendor/vosk/
     - vosk.js (Emscripten JS glue)
     - vosk.wasm (WASM binary)

   The worker will load these via importScripts and Module.locateFile.

2) Get a Vosk model
   - Download and extract a model directory, for example:
     vosk-model-small-en-us-0.15
   - Place the extracted folder under: public/editor/vendor/vosk/models/

3) Configure the model URL at runtime
   - In your editor page, before using transcription, set:
       window.ClarityLocalASRConfig = {
         modelURL: chrome.runtime.getURL('editor/vendor/vosk/models/vosk-model-small-en-us-0.15'),
         // wasmURL: chrome.runtime.getURL('editor/vendor/vosk/vosk.wasm'), // optional override
       };

4) Build and reload the extension
   - npm run build
   - Reload in chrome://extensions

5) Use “P” in ingest for local transcription
   - The editor will first attempt local Vosk transcription via the worker.
   - If missing or misconfigured, it falls back to built-in AI bridge or mock.

Notes
 - Models are large (50–200+ MB). Store policies may limit packed size; this setup is for local development/testing.
 - The worker currently expects 16 kHz, mono, 16‑bit PCM. The pipeline converts arbitrary inputs to this format.
 - API shapes in various Vosk browser builds can differ; if your build exposes different constructors/functions, adjust local-asr-worker.js accordingly.

