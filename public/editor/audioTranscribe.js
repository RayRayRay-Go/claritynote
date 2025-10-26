/**
 * Minimal audio transcription helpers using Chrome Built‑in AI (LanguageModel) in page world.
 *
 * Notes
 * - Requires `LanguageModel` to be available in the page (no network calls).
 * - Expects short clips; aim for <= 60s. Heavier audio may be rejected or slow.
 * - Caller should handle UI warnings for duration/size heuristics.
 */

// Ensure the page bridge is present; if extension didn't inject it, load local copy from app server.
async function ensurePageBridge(timeoutMs = 8000) {
  // Always load the app copy to override any older injected one (cache bust)
  try {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/bridge.js?v=' + Date.now();
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('bridge-load-failed'));
      (document.head || document.documentElement).appendChild(s);
      setTimeout(() => reject(new Error('bridge-load-timeout')), timeoutMs);
    });
  } catch {}
  const start = Date.now();
  while (!window.__claritynoteBridgeLoaded && (Date.now() - start) < timeoutMs) { await new Promise(r => setTimeout(r, 50)); }
  return !!window.__claritynoteBridgeLoaded;
}

async function pageBridgeCallAI(action, payload) {
  const ok = await ensurePageBridge(); if (!ok) throw new Error('bridge-unavailable');
  return new Promise((resolve, reject) => {
    const id = 'ai_req_' + Math.random().toString(36).slice(2);

    const onResponse = (ev) => {
      const msg = ev.data;
      if (msg && msg.__claritynote === 'ai2-response' && msg.id === id) { // <<< v2
        window.removeEventListener('message', onResponse);
        if (msg.ok) resolve(msg.result);
        else reject(new Error(msg.error || 'AI task failed in page bridge'));
      }
    };
    window.addEventListener('message', onResponse);

    const message = { __claritynote: 'ai2-request', id, action, payload }; // <<< v2
    const transferables = [];
    if (action === 'transcribe' && payload && payload.audio instanceof ArrayBuffer) transferables.push(payload.audio);

    try { window.postMessage(message, '*', transferables); } catch { window.postMessage(message, '*'); }
    setTimeout(() => { try { window.removeEventListener('message', onResponse); } catch {} reject(new Error('AI request timed out')); }, 15000);
  });
}


export async function canTranscribe() {
  if (!('LanguageModel' in self)) return { ok:false, reason:'No LanguageModel' };
  try {
    const avail = await LanguageModel.availability({ modalities:['audio','text'] });
    if (avail === 'available' || avail === 'downloadable') return { ok:true };
    return { ok:false, reason:String(avail) };
  } catch (e) {
    return { ok:false, reason:String(e) };
  }
}

export async function transcribeBlob(blob, { outputLanguage = 'en' } = {}) {
  if (!(blob instanceof Blob)) throw new Error('invalid-blob');
  if (blob.size === 0) throw new Error('empty-blob');
  const processedType = (blob.type || 'audio/wav') || 'audio/wav';
  const res = await pageBridgeCallAI('transcribe', { audio: blob, mimeType: processedType, outputLanguage });
  return String(res ?? '').trim();
}

async function transcribe(audioInput, mimeType = 'audio/wav', outputLanguage = 'en') {
  if (!('LanguageModel' in self)) throw new Error('LanguageModel unavailable');

  const blob = await ensureWavBlob(audioInput, mimeType);
  const avail = await LanguageModel.availability({ modalities: ['audio','text'] });
  console.info('[Bridge v2] LM availability(audio,text):', avail);

  if (avail !== 'available' && avail !== 'downloadable') {
    throw new Error(`Audio LM not available: ${avail}`);
  }

  const model = await LanguageModel.create({
    modalities: ['audio','text'],
    monitor(m) {
      m.addEventListener('downloadprogress', e => {
        console.info('[Bridge v2] LM download', Math.round(e.loaded * 100) + '%');
      });
    }
  });

  const parts = [
    { type: 'audio', data: blob },
    { type: 'text', text: `Transcribe the audio. Return ONLY the transcript in ${outputLanguage}.` }
  ];

  const out = await model.prompt(parts, { outputLanguage });
  return typeof out === 'string' ? out.trim() : String(out ?? '').trim();
}

