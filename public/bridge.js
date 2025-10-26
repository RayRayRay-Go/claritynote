// Page-world bridge for on-device AI (Summarizer/Translator/LanguageDetector)
// Injected by the content script using chrome.runtime.getURL('bridge.js')
(function () {
  const VERSION = '2025-10-25-audio';
  if (window.__claritynoteBridgeLoaded && window.__claritynoteBridgeVersion === VERSION) return;
  window.__claritynoteBridgeLoaded = true;
  window.__claritynoteBridgeVersion = VERSION;

  const api = () => (window.ai || navigator.ai);
  const hasTranslator = () => (typeof self !== 'undefined') && ('Translator' in self);
  const hasSummarizer = () => (typeof self !== 'undefined') && ('Summarizer' in self);
  const hasLanguageDetector = () => (typeof self !== 'undefined') && ('LanguageDetector' in self);

  function emitDownload(apiName, data) {
    try { window.dispatchEvent(new CustomEvent('CLARITY_DOWNLOAD', { detail: { api: apiName, ...data } })); } catch {}
  }

  // Built-in Summarizer first; then older on-device APIs; then LM/assistant fallbacks
  async function simplify(text, outputLanguage = 'en') {
    if (hasSummarizer()) {
      try {
        try { if (typeof Summarizer.availability === 'function') await Summarizer.availability({ outputLanguage }); } catch {}
        const summarizer = await Summarizer.create({
          monitor(m) {
            try { m.addEventListener('downloadprogress', (e) => emitDownload('summarizer', { loaded: e?.loaded ?? 0 })); } catch {}
          },
        });
        const out = await summarizer.summarize(text, { format: 'key-points', outputLanguage });
        if (out != null) return String(out);
      } catch {}
    }
    try {
      const a = api();
      if (a?.summarizer?.create) {
        const s = await a.summarizer.create({});
        const r = await s.summarize(text, { format: 'key-points', outputLanguage });
        if (r != null) return r;
      }
    } catch {}
    try {
      const a = api();
      if (a?.languageModel?.create) {
        const m = await a.languageModel.create({});
        const r = await m.prompt(`Simplify the following text while preserving meaning.\n\n===\n${text}`, { outputLanguage });
        if (r != null) return r;
      }
    } catch {}
    try {
      const a = api();
      if (a?.assistant?.create) {
        const s = await a.assistant.create({});
        try { return await s.prompt(text, { outputLanguage }); } catch { return s.prompt(text); }
      }
    } catch {}
    throw new Error('AI unavailable');
  }
  
  // Built-in Translator first; then older on-device APIs; then LM fallback
  async function translate(text, to, sourceHint) {
    const targetLanguage = String(to || 'en');
    if (hasTranslator()) {
      try {
        let sourceLanguage = null;
        if (sourceHint && typeof sourceHint === 'string' && sourceHint !== 'und') sourceLanguage = sourceHint;
        if (!sourceLanguage) sourceLanguage = await detect(text);
        // If we couldn't detect a valid source language, prefer fallback rather than using an unsupported value.
        if (!sourceLanguage) throw new Error('source-undetected');

        // Explicit availability check (as in Chrome docs)
        let translatorCapabilities = 'unknown';
        try {
          if (typeof Translator.availability === 'function') {
            translatorCapabilities = await Translator.availability({ sourceLanguage, targetLanguage });
            try { console.info('[ClarityNote] Translator.availability:', { sourceLanguage, targetLanguage, translatorCapabilities }); } catch {}
          }
        } catch {}
        const translator = await Translator.create({
          sourceLanguage,
          targetLanguage,
          monitor(m) {
            try { m.addEventListener('downloadprogress', (e) => emitDownload('translator', { loaded: e?.loaded ?? 0, sourceLanguage, targetLanguage })); } catch {}
          },
        });
        const out = await translator.translate(text);
        if (out != null) return String(out);
      } catch {}
    }
    try {
      const a = api();
      if (a?.translator?.create) {
        const t = await a.translator.create({});
        const r = await t.translate(text, { to: targetLanguage });
        if (r != null) return r;
      }
    } catch {}
    try {
      const a = api();
      if (a?.languageModel?.create) {
        const m = await a.languageModel.create({});
        const prompt = `Translate the following text into ${targetLanguage}:\n\n${text}`;
        const r = await m.prompt(prompt, { outputLanguage: targetLanguage });
        if (r != null) return r;
      }
    } catch {}
    throw new Error('AI unavailable');
  }

  // Transcription via Built-in LanguageModel (page world)
  async function transcribe(audioInput, mimeType = 'audio/wav', outputLanguage = 'en') {
    if (!('LanguageModel' in self)) throw new Error('LanguageModel unavailable');
    const blob = await ensureWavBlob(audioInput, mimeType);

    // Availability check ('available' | 'downloadable' | 'unavailable') + debug log
    try {
      const availDbg = await LanguageModel.availability({ modalities: ['audio','text'] });
      try { console.info('[ClarityNote] LM availability(audio,text):', availDbg); } catch {}
      if (availDbg !== 'available' && availDbg !== 'downloadable') {
        throw new Error(`Audio LM not available: ${availDbg}`);
      }
    } catch (e) {
      // If the API is missing availability(), surface the error for clarity
      if (typeof LanguageModel.availability === 'function') throw e;
    }

    const model = await LanguageModel.create({
      modalities: ['audio','text'],
      monitor(m){ try{ m.addEventListener('downloadprogress', (e)=>{ try{ console.debug('LM audio model download:', Math.round((e?.loaded||0)*100)+'%'); }catch{} }); }catch{} }
    });

    const parts = [
      { type: 'audio', data: blob },
      { type: 'text',  text: `Transcribe the audio. Return ONLY the transcript in ${outputLanguage}.` }
    ];

    const res = await model.prompt(parts, { outputLanguage });
    return typeof res === 'string' ? res.trim() : String(res ?? '').trim();
  }

  async function ensureWavBlob(input, mimeType){
    if (input instanceof Blob){
      if (input.type && input.type !== 'audio/wav') return await toWavBlob(input);
      return input;
    }
    if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)){
      const buf = input instanceof ArrayBuffer ? input : input.buffer;
      return new Blob([buf], { type: 'audio/wav' });
    }
    if (input && typeof input.getChannelData === 'function'){
      return audioBufferToWavBlob(input);
    }
    throw new Error('Unsupported audio input type');
  }

  async function toWavBlob(blobLike){
    const ab = await blobLike.arrayBuffer();
    const ctx = new (window.AudioContext||window.webkitAudioContext)();
    const decoded = await ctx.decodeAudioData(ab);
    return audioBufferToWavBlob(decoded);
  }

  function audioBufferToWavBlob(buffer, targetSampleRate=16000){
    const srcRate = buffer.sampleRate;
    const length = Math.floor(buffer.duration * targetSampleRate);
    const mono = new Float32Array(length);
    const ch0 = buffer.getChannelData(0);
    for(let i=0;i<length;i++){
      mono[i] = ch0[Math.min(ch0.length-1, Math.floor(i * (srcRate/targetSampleRate)))];
    }
    return pcmFloatToWavBlob(mono, targetSampleRate);
  }

  function pcmFloatToWavBlob(samples, sampleRate){
    const bytesPerSample = 2;
    const blockAlign = 1*bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const buffer = new ArrayBuffer(44 + samples.length*bytesPerSample);
    const view = new DataView(buffer);
    writeString(view,0,'RIFF');
    view.setUint32(4, 36 + samples.length*bytesPerSample, true);
    writeString(view,8,'WAVE');
    writeString(view,12,'fmt ');
    view.setUint32(16,16,true);
    view.setUint16(20,1,true);
    view.setUint16(22,1,true);
    view.setUint32(24,sampleRate,true);
    view.setUint32(28,byteRate,true);
    view.setUint16(32,blockAlign,true);
    view.setUint16(34,16,true);
    writeString(view,36,'data');
    view.setUint32(40, samples.length*bytesPerSample, true);
    let off=44;
    for(let i=0;i<samples.length;i++,off+=2){
      let s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(off, s<0 ? s*0x8000 : s*0x7FFF, true);
    }
    return new Blob([view], { type:'audio/wav' });
  }

  function writeString(view, offset, str){ for(let i=0;i<str.length;i++) view.setUint8(offset+i, str.charCodeAt(i)); }

  // Built-in LanguageDetector first; then older on-device APIs; then LM fallback
  async function detect(text) {
    const parseCode = (val) => {
      try {
        if (!val) return null;
        if (typeof val === 'string') return val;
        if (Array.isArray(val) && val.length) {
          const first = val[0];
          if (typeof first === 'string') return first;
          if (first && typeof first === 'object') {
            return first.language || first.detectedLanguage || first.languageCode || first.code || first.tag || null;
          }
          return null;
        }
        if (typeof val === 'object') {
          return val.language || val.detectedLanguage || val.languageCode || val.code || val.tag || null;
        }
        return null;
      } catch { return null; }
    };
    try {
      if (hasLanguageDetector()) {
        const d = await LanguageDetector.create();
        const r = await d.detect(text);
        const code = parseCode(r);
        return code || 'und';
      }
    } catch {}
    try {
      const a = api();
      if (a?.languageDetector?.create) {
        const d = await a.languageDetector.create({});
        const r = await d.detect(text);
        const code = parseCode(r);
        return code || 'und';
      }
    } catch {}
    try {
      const a = api();
      if (a?.languageModel?.create) {
        const m = await a.languageModel.create({});
        const out = await m.prompt(`Return only the BCP-47 language code of the following text.\n\n${text}`, { outputLanguage: 'en' });
        return String(out || 'und').trim();
      }
    } catch {}
    return 'und';
  }

  // postMessage bridge (compatibility with existing content script)
  window.addEventListener('message', async (e) => {
    const msg = e.data;
    if (!msg || msg.__claritynote !== 'ai-request') return;
    try {
      let result;
      if (msg.action === 'simplify') result = await simplify(msg.payload?.text || '', msg.payload?.outputLanguage || 'en');
      else if (msg.action === 'translate') result = await translate(msg.payload?.text || '', msg.payload?.to || 'en');
      else if (msg.action === 'detect') result = await detect(msg.payload?.text || '');
      else if (msg.action === 'transcribe') result = await transcribe(msg.payload?.audio, msg.payload?.mimeType, msg.payload?.outputLanguage);
      else throw new Error('Unknown action');
      window.postMessage({ __claritynote: 'ai-response', id: msg.id, ok: true, result: String(result || '') }, '*');
    } catch (err) {
      window.postMessage({ __claritynote: 'ai-response', id: msg.id, ok: false, error: String(err && err.message || err) }, '*');
    }
  });

  // DOM event bridge to preserve transient user activation on clicks
  window.addEventListener('CLARITY_SIMPLIFY', async (e) => {
    const { id, text, outputLanguage } = (e && e.detail) || {};
    try { const res = await simplify(text || '', outputLanguage || 'en'); window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: true, result: String(res||'') } })); }
    catch (err) { window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: false, error: String(err && err.message || err) } })); }
  });
  window.addEventListener('CLARITY_TRANSLATE', async (e) => {
    const { id, text, to, source } = (e && e.detail) || {};
    try { const res = await translate(text || '', to || 'en', source); window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: true, result: String(res||'') } })); }
    catch (err) { window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: false, error: String(err && err.message || err) } })); }
  });

  // Preflight: expose Translator.availability for UI checks without creating a translator
  window.addEventListener('CLARITY_TRANSLATOR_CAPS', async (e) => {
    const { id, text, to, source } = (e && e.detail) || {};
    try {
      if (!hasTranslator()) throw new Error('translator-missing');
      let sourceLanguage = (source && source !== 'und') ? source : null;
      if (!sourceLanguage) sourceLanguage = await detect(String(text||''));
      if (!sourceLanguage) throw new Error('source-undetected');
      const targetLanguage = String(to || 'en');
      let translatorCapabilities = 'unknown';
      if (typeof Translator.availability === 'function') {
        translatorCapabilities = await Translator.availability({ sourceLanguage, targetLanguage });
      }
      window.dispatchEvent(new CustomEvent('CLARITY_TRANSLATOR_CAPS_RESULT', { detail: { id, ok: true, translatorCapabilities, sourceLanguage, targetLanguage } }));
    } catch (err) {
      window.dispatchEvent(new CustomEvent('CLARITY_TRANSLATOR_CAPS_RESULT', { detail: { id, ok: false, error: String(err && err.message || err) } }));
    }
  });
  window.addEventListener('CLARITY_DETECT', async (e) => {
    const { id, text } = (e && e.detail) || {};
    try { const res = await detect(text || ''); window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: true, result: String(res||'und') } })); }
    catch (err) { window.dispatchEvent(new CustomEvent('CLARITY_RESULT', { detail: { id, ok: false, error: String(err && err.message || err) } })); }
  });

  // Capability status (for tiny AI status line in sidebar)
  window.addEventListener('CLARITY_STATUS', async (e) => {
    const id = (e && e.detail && e.detail.id) || '';
    const a = api();
    const info = {
      summarizer: { present: hasSummarizer() || !!(a && a.summarizer && a.summarizer.create), availability: null },
      translator: { present: hasTranslator() || !!(a && a.translator && a.translator.create), availability: null },
      languageDetector: { present: hasLanguageDetector() || !!(a && a.languageDetector && a.languageDetector.create), availability: null },
    };
    try { if (hasSummarizer() && typeof Summarizer.availability === 'function') info.summarizer.availability = await Summarizer.availability({ outputLanguage: 'en' }); } catch {}
    try { if (hasLanguageDetector() && typeof LanguageDetector.availability === 'function') info.languageDetector.availability = await LanguageDetector.availability(); } catch {}
    window.dispatchEvent(new CustomEvent('CLARITY_STATUS_RESULT', { detail: { id, ok: true, info } }));
  });
})();
