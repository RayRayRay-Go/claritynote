// Offscreen document: runs in extension context with DOM
// Handles AI requests using window.ai and replies via sendResponse

async function simplifyInPage(text) {
  const ai = window.ai || navigator.ai;
  // Prefer languageModel when available
  if (ai?.languageModel?.create) {
    const m = await ai.languageModel.create({});
    return m.prompt(`Simplify the following text while preserving meaning.\n\n===\n${text}`, { outputLanguage: 'en' });
  }
  if (ai?.rewriter?.create) {
    const s = await ai.rewriter.create({});
    return s.rewrite(text, { instructions: 'Rewrite in simpler, clearer language while preserving meaning.', outputLanguage: 'en' });
  }
  if (ai?.assistant?.create) {
    const s = await ai.assistant.create({});
    try { return await s.prompt(`Simplify the following text while preserving meaning.\n\n===\n${text}`, { outputLanguage: 'en' }); }
    catch { return s.prompt(`Simplify the following text while preserving meaning.\n\n===\n${text}`); }
  }
  throw new Error('AI unavailable');
}

async function detectInPage(text) {
  const ai = window.ai || navigator.ai;
  if (ai?.languageDetector?.create) {
    const d = await ai.languageDetector.create({});
    const r = await d.detect(text);
    return typeof r === 'string' ? r : (r && r.language) || 'und';
  }
  if (ai?.languageModel?.create) {
    const m = await ai.languageModel.create({});
    const out = await m.prompt(`Return only the BCP‑47 language code of the following text.\n\n${text}`, { outputLanguage: 'en' });
    return String(out || 'und').trim();
  }
  throw new Error('AI unavailable');
}

async function translateInPage(text, to) {
  const ai = window.ai || navigator.ai;
  if (ai?.translator?.create) {
    const t = await ai.translator.create({});
    return t.translate(text, { to });
  }
  if (ai?.languageModel?.create) {
    const m = await ai.languageModel.create({});
    return m.prompt(`Translate the following text into ${to}:\n\n${text}`, { outputLanguage: to });
  }
  throw new Error('AI unavailable');
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'claritynote_ai_offscreen') return;
  (async () => {
    try {
      let result;
      if (msg.action === 'simplify') result = await simplifyInPage(msg.payload.text);
      else if (msg.action === 'detect') result = await detectInPage(msg.payload.text);
      else if (msg.action === 'translate') result = await translateInPage(msg.payload.text, msg.payload.to);
      else throw new Error('Unknown action');
      sendResponse({ ok: true, result });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true; // keep channel open
});
