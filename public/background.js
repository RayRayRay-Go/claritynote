// MV3 service worker: toggle overlay and force-inject when needed.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  try {
    // Ask the active tab to toggle the overlay.
    await chrome.tabs.sendMessage(tab.id, { type: 'claritynote_toggle' });
  } catch (err) {
    // If content script hasn't loaded (e.g., page loaded before install), inject it.
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
      // After injection, toggle open.
      await chrome.tabs.sendMessage(tab.id, { type: 'claritynote_toggle' });
    } catch (e) {
      // ignore; user might be on a restricted page (e.g., chrome://)
    }
  }
});

// Inject the AI bridge into the page's MAIN world to avoid page CSP inline limits.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'claritynote_init_bridge' && sender.tab && sender.tab.id) {
    (async () => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: sender.tab.id },
          world: 'MAIN',
          func: () => { // This function is injected into the page's MAIN world
            if (window.__claritynoteAiBridge) return;
            async function runAITask(action, payload) {
              const ai = window.ai || navigator.ai;
              if (ai?.canCreateGenericSession && (await ai.canCreateGenericSession()) === 'readily') {
                const session = await ai.createGenericSession();
                let prompt;
                if (action === 'simplify') {
                  prompt = `Simplify the following text while preserving meaning.\n\n===\n${payload.text}`;
                } else if (action === 'translate') {
                  prompt = `Translate the following text to ${payload.to}:\n\n===\n${payload.text}`;
                } else if (action === 'detect') {
                  prompt = `Return only the BCP‑47 language code of the following text.\n\n===\n${payload.text}`;
                } else {
                  throw new Error('Unknown AI action');
                }
                return session.prompt(prompt);
              }
              throw new Error('AI unavailable');
            }
            window.addEventListener('message', async (e)=>{
              try{
                const msg = e.data;
                if (!msg || msg.__claritynote !== 'ai-request') return;
                const { id, action, payload } = msg;
                const result = await runAITask(action, payload);
                window.postMessage({ __claritynote: 'ai-response', id, ok: true, result }, '*');
              }catch(err){
                window.postMessage({ __claritynote: 'ai-response', id: (e.data&&e.data.id)||'', ok: false, error: String(err&&err.message||err) }, '*');
              }
            });
            window.__claritynoteAiBridge = true;
          },
        });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true; // keep the message channel open for async response
  }
});

// Track last known tab that has our content script
let CLARITY_LAST_TAB_ID = null;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'claritynote_register_tab' && sender.tab && sender.tab.id) {
    CLARITY_LAST_TAB_ID = sender.tab.id;
    try { sendResponse({ ok: true }); } catch {}
    return true;
  }
});

// Relay AI requests from extension pages (e.g., editor) to a content script tab
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'claritynote_ai_offscreen') return;
  (async () => {
    try {
      // Preference order: last registered tab → sender.tab → active lastFocusedWindow → any http(s) tab that responds
      const trySend = async (tabId) => {
        if (!tabId) return null;
        try { return await chrome.tabs.sendMessage(tabId, msg); } catch { return null; }
      };

      let resp = null;
      if (!resp && CLARITY_LAST_TAB_ID) resp = await trySend(CLARITY_LAST_TAB_ID);
      if (!resp && sender?.tab?.id) resp = await trySend(sender.tab.id);
      if (!resp) {
        const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (activeTabs && activeTabs[0]?.id) resp = await trySend(activeTabs[0].id);
      }
      if (!resp) {
        const tabs = await chrome.tabs.query({ url: ["http://*/*","https://*/*"] });
        for (const t of tabs) { resp = await trySend(t.id); if (resp) break; }
      }
      if (!resp) { sendResponse({ ok: false, error: 'no-content-script-tab' }); return; }
      sendResponse(resp);
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true; // keep channel open for async response
});

// Context menus: Add/Simplify/Translate selection
chrome.runtime.onInstalled.addListener(() => {
  try {
    chrome.contextMenus.create({ id: 'claritynote_root', title: 'ClarityNote', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claritynote_add', parentId: 'claritynote_root', title: 'Add selection to notes', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claritynote_simplify', parentId: 'claritynote_root', title: 'Simplify selection', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claritynote_translate_en', parentId: 'claritynote_root', title: 'Translate → English', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claritynote_translate_es', parentId: 'claritynote_root', title: 'Translate → Spanish', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'claritynote_translate_de', parentId: 'claritynote_root', title: 'Translate → German', contexts: ['selection'] });
  } catch {}
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return;
  const typeMap = {
    'claritynote_add': { type: 'claritynote_add_selection' },
    'claritynote_simplify': { type: 'claritynote_simplify_selection' },
    'claritynote_translate_en': { type: 'claritynote_translate_selection', to: 'en' },
    'claritynote_translate_es': { type: 'claritynote_translate_selection', to: 'es' },
    'claritynote_translate_de': { type: 'claritynote_translate_selection', to: 'de' },
  };
  const payload = typeMap[info.menuItemId];
  if (!payload) return;
  try {
    await chrome.tabs.sendMessage(tab.id, payload);
  } catch {}
});
