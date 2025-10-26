// Content script with robust fallback and React overlay dynamic mount.
// Polyfill process for bundles that check NODE_ENV
try { if (typeof process === 'undefined') { /* eslint-disable no-var */ var process = { env: { NODE_ENV: 'production' } }; } } catch {}
// Fallback ensures the +Add button always works. React overlay enhances UX with the sidebar.

function startFallback() {
  // Minimal, non-React selection watcher + add button.
  const KEY = 'clarity_bubbles_v1';
  const btnId = 'clarity-fallback-add-btn';
  const styleId = 'clarity-fallback-style';

    function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
  }
   function save(list) { localStorage.setItem(KEY, JSON.stringify(list)); }

  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      #${btnId} { position: fixed; z-index: 2147483600; background:#274C5E; color:#fff; border:none; border-radius:999px; padding:6px 10px; box-shadow:0 2px 10px rgba(0,0,0,.2); cursor:pointer; }
      #${btnId}:focus { outline:2px solid #92C9E8; outline-offset:2px; }
      .clarity-toast { position:fixed; bottom:16px; left:50%; transform:translateX(-50%); background:#166534; color:#fff; padding:6px 10px; border-radius:8px; z-index:2147483601; font: 14px system-ui; }
    `;
    document.documentElement.appendChild(style);
  }

  let btn = document.getElementById(btnId);
  if (!btn) {
    btn = document.createElement('button');
    btn.id = btnId;
    btn.textContent = '+ Add to notes';
    btn.style.display = 'none';
    document.documentElement.appendChild(btn);
  }

  function showToast(msg) {
    const t = document.createElement('div');
    t.className = 'clarity-toast';
    t.textContent = msg;
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  function clearSelection() {
    try { const sel = window.getSelection(); sel && sel.removeAllRanges(); } catch {}
    btn.style.display = 'none';
  }

  async function pushShared(list) {
    try { if (chrome?.storage?.local) await chrome.storage.local.set({ [KEY]: list }); } catch {}
  }

  async function onAdd() {
    const sel = window.getSelection();
    const text = sel ? String(sel.toString()) : '';
    if (!text.trim()) return;
    const list = load();
    const bubble = {
      id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random(),
      createdAt: new Date().toISOString(),
      title: document.title,
      url: location.href,
      text,
    };
    list.unshift(bubble);
    save(list);
    await pushShared(list);
    try {
      window.dispatchEvent(new CustomEvent('claritynote-notes-changed'));
      document.dispatchEvent(new CustomEvent('claritynote-refresh', { bubbles: true }));
    } catch {}
    clearSelection();
    showToast('Added to notes');
  }
  btn.onclick = onAdd;

  let reactActive = false;
  let sidebarOpen = false;

  function recompute() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) { btn.style.display = 'none'; return; }
    const text = sel.toString();
    if (!text.trim()) { btn.style.display = 'none'; return; }
    if (reactActive && sidebarOpen) { btn.style.display = 'none'; return; }
    try {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) { btn.style.display = 'none'; return; }
      const top = Math.max(0, Math.min(window.innerHeight - 40, rect.top - 8));
      const left = Math.max(0, Math.min(window.innerWidth - 160, rect.left));
      btn.style.top = `${top}px`;
      btn.style.left = `${left}px`;
      btn.style.display = 'block';
    } catch { btn.style.display = 'none'; }
  }

  const onSel = () => recompute();
  const onScroll = () => { btn.style.display = 'none'; };
  document.addEventListener('selectionchange', onSel);
  window.addEventListener('mouseup', onSel);
  window.addEventListener('keyup', onSel);
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('scroll', onScroll, { passive: true, capture: true });

  // React overlay coordination events
  window.addEventListener('claritynote-react-mounted', () => { reactActive = true; });
  window.addEventListener('claritynote-sidebar-open', (e) => {
    try { sidebarOpen = !!(e && e.detail); } catch { sidebarOpen = false; }
    recompute();
  });
}

(function mountClarityNote() {
  if (document.contentType && !String(document.contentType).includes('html')) return;
  // Force fallback mode for reliability; ensures add button appears everywhere.
  startFallback();

  // Register this tab with the background so editor pages can relay AI requests here
  try { chrome.runtime?.sendMessage?.({ type: 'claritynote_register_tab' }); } catch {}

  // Context menu handlers: add/simplify/translate current selection
  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      (async () => {
        const KEY = 'clarity_bubbles_v1';
        function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
        function save(list) { localStorage.setItem(KEY, JSON.stringify(list)); }
        function addBubble(text) {
          const list = load();
          list.unshift({ id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now())+Math.random(), createdAt: new Date().toISOString(), title: document.title, url: location.href, text });
          save(list);
          try { window.dispatchEvent(new CustomEvent('claritynote-notes-changed')); } catch {}
        }
        function getSel() { try { return String(window.getSelection()?.toString() || '').trim(); } catch { return ''; } }
        if (!msg || !msg.type) { sendResponse && sendResponse(false); return; }
        if (msg.type === 'claritynote_add_selection') {
          const text = getSel(); if (!text) { sendResponse && sendResponse(false); return; }
          addBubble(text); sendResponse && sendResponse(true); return;
        }
        if (msg.type === 'claritynote_simplify_selection') {
          const text = getSel(); if (!text) { sendResponse && sendResponse(false); return; }
          try { const out = await aiSimplify(text); addBubble(String(out||'').trim()); sendResponse && sendResponse(true); }
          catch { sendResponse && sendResponse(false); }
          return;
        }
        if (msg.type === 'claritynote_translate_selection') {
          const text = getSel(); if (!text) { sendResponse && sendResponse(false); return; }
          try { const out = await aiTranslate(text, msg.to || 'en'); addBubble(String(out||'').trim()); sendResponse && sendResponse(true); }
          catch { sendResponse && sendResponse(false); }
          return;
        }
      })();
      return true;
    });
  } catch {}

  // Fallback sidebar (non-React) in case React overlay fails on this page
  (function startFallbackSidebar() {
    const rootId = 'claritynote-fallback-sidebar-root';
    if (document.getElementById(rootId)) return; // prevent duplicate sidebar
    const root = document.createElement('aside');
    root.id = rootId;
    document.documentElement.appendChild(root);
      const styleId = 'claritynote-fallback-sidebar-style';
    if (!document.getElementById(styleId)) {
      const s = document.createElement('style');
      s.id = styleId;
      s.textContent = `
        #${rootId} { position: fixed; top:0; right:0; bottom:0; width: min(340px, 33vw); max-width:33vw; background:#fff; border-left:1px solid rgba(0,0,0,.08); box-shadow:-4px 0 12px rgba(0,0,0,.06); z-index:2147483200; display:flex; flex-direction:column; font: 14px/1.4 system-ui; color:#0b2530; }
        #${rootId}.closed { width:0; overflow:hidden; }
        #${rootId} .header { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid rgba(0,0,0,.06); }
        #${rootId} .title { font-weight:700; }
        #${rootId} .full { background:transparent; border:1px solid rgba(0,0,0,.12); padding:6px 10px; border-radius:8px; cursor:pointer; }
        #${rootId} .picker { padding:8px 12px; border-bottom:1px solid rgba(0,0,0,.06); }
        #${rootId} .list { overflow:auto; padding:12px; display:flex; flex-direction:column; gap:12px; }
        #${rootId} .card { background:#274C5E; color:#fff; border-radius:18px; padding:20px; box-shadow:0 4px 10px rgba(0,0,0,.08); }
        #${rootId} .body { white-space:pre-wrap; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
        #${rootId} .footer { display:flex; justify-content:flex-end; gap:8px; margin-top:12px; }
        #${rootId} .btn { background:rgba(255,255,255,.12); color:#fff; border:none; border-radius:8px; padding:6px 10px; cursor:pointer; }
        #${rootId} .caption { font-size:12px; color:#6b7280; padding:8px 12px; border-top:1px solid rgba(0,0,0,.06); }
        #${rootId} .drag { position:absolute; left:-6px; top:0; bottom:0; width:6px; cursor:col-resize; }
        #${rootId} .closeX { position:absolute; left:-12px; top:50%; transform:translateY(-50%); width:24px; height:24px; border-radius:50%; border:none; background:#274C5E; color:#fff; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,.15); }
        .clarity-open-handle { position: fixed; right: 8px; top: 50%; transform: translateY(-50%); z-index: 2147483201; background: #274C5E; color: #fff; border: none; border-radius: 12px 0 0 12px; padding: 8px 10px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.15); writing-mode: vertical-rl; text-orientation: mixed; }
      `;
      document.documentElement.appendChild(s);
    }
    const KEY = 'clarity_bubbles_v1';
    function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
    function save(list) { localStorage.setItem(KEY, JSON.stringify(list)); }
    async function pullShared() {
      try {
        if (chrome?.storage?.local) {
          const res = await chrome.storage.local.get({ [KEY]: null });
          const v = res[KEY];
          return Array.isArray(v) ? v : null;
        }
      } catch {}
      return null;
    }

    let open = true;
    let savedWidth = Math.min(340, Math.floor(window.innerWidth * 0.33));
    let targetLang = (localStorage.getItem('claritynote_target') || 'en');

    const openHandle = document.createElement('button');
    openHandle.className = 'clarity-open-handle';
    openHandle.textContent = 'Notes';
    openHandle.style.display = 'none';
    openHandle.onclick = () => { open = true; render(); dispatchSidebarOpen(); };
    document.documentElement.appendChild(openHandle);

    function dispatchSidebarOpen() {
      try { window.dispatchEvent(new CustomEvent('claritynote-sidebar-open', { detail: open })); } catch {}
    }

    // ---- AI Bridge: access page-world window.ai from content script
    let bridgeReady = false;
    async function ensureBridge() {
      if (bridgeReady) return;
      try {
        const res = await chrome.runtime.sendMessage({ type: 'claritynote_init_bridge' });
        if (res && res.ok) bridgeReady = true;
      } catch {}
    }
    function sendMessageSafe(message, callback) {
      try {
        if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
          chrome.runtime.sendMessage(message, (res) => {
            if (chrome.runtime && chrome.runtime.lastError) {
              callback?.({ ok: false, error: chrome.runtime.lastError.message });
            } else {
              callback?.(res);
            }
          });
        } else {
          callback?.({ ok: false, error: 'runtime unavailable' });
        }
      } catch (e) {
        callback?.({ ok: false, error: e?.message || String(e) });
      }
    }

    function callAI(action, payload) {
      // This function now communicates directly and reliably with the page-world bridge.
      return new Promise(async (resolve, reject) => {
        await ensureBridge(); // Make sure the background script has injected the bridge.
        const id = 'req_' + Math.random().toString(36).slice(2);

        const onMsg = (e) => {
          const msg = e.data;
          if (msg && msg.__claritynote === 'ai-response' && msg.id === id) {
            window.removeEventListener('message', onMsg);
            if (msg.ok) {
              resolve(msg.result);
            } else {
              reject(new Error(msg.error || 'AI task failed in page bridge'));
            }
          }
        };

        window.addEventListener('message', onMsg);
        const message = { __claritynote: 'ai-request', id, action, payload };
        let transferables = [];
        // If the payload contains an ArrayBuffer for transcription, explicitly transfer it.
        if (action === 'transcribe' && payload && payload.audio instanceof ArrayBuffer) {
          transferables.push(payload.audio);
        }
        window.postMessage(message, '*', transferables);
      });
    }

    function getAI() {
      return globalThis.ai || globalThis.window?.ai || globalThis.navigator?.ai || null;
    }
    function asStatus(val) {
      if (!val) return 'unknown';
      if (typeof val === 'string') return val; // e.g., 'readily' | 'after-download' | 'no'
      if (typeof val === 'object') return val.status || 'unknown';
      return 'unknown';
    }
    async function waitUntilReady(factory, label, timeoutMs = 120000) {
      const start = Date.now();
      // Poll readiness while model downloads
      while (Date.now() - start < timeoutMs) {
        try {
          const status = asStatus(await factory.canCreate?.());
          if (status === 'readily' || status === 'yes') return true;
          if (status === 'no') return false;
        } catch {}
        await new Promise(r => setTimeout(r, 2000));
      }
      return false;
    }
    function aiAvailable() {
      return !!getAI();
    }
    async function aiSimplify(text) {
      return callAI('simplify', { text });
    }
    async function aiDetect(text) {
      return callAI('detect', { text });
    }
    async function aiTranslate(text, to) {
      return callAI('translate', { text, to });
    }
    async function initialSync() {
      const shared = await pullShared();
      if (shared && Array.isArray(shared)) {
        try { localStorage.setItem(KEY, JSON.stringify(shared)); } catch {}
      }
      render();
    }

    // Listen for AI requests from the offscreen document (for transcription)
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && msg.type === 'claritynote_ai_offscreen_request') {
        // The payload contains an ArrayBuffer, which is transferable.
        callAI(msg.action, msg.payload)
          .then(result => {
            // Send the result back to the offscreen document
            event.source.postMessage({ type: 'claritynote_ai_offscreen_response', id: msg.id, ok: true, result }, event.origin);
          })
          .catch(err => {
            event.source.postMessage({ type: 'claritynote_ai_offscreen_response', id: msg.id, ok: false, error: err.message }, event.origin);
          });
      }
    });

    // Relay AI requests from extension pages (e.g., editor) via runtime messaging
    try {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || msg.type !== 'claritynote_ai_offscreen') return;
        (async () => {
          try {
            const result = await callAI(msg.action, msg.payload);
            sendResponse({ ok: true, result });
          } catch (e) {
            sendResponse({ ok: false, error: e?.message || String(e) });
          }
        })();
        return true;
      });
    } catch {}

    function render() {
       root.className = open ? '' : 'closed';
      root.innerHTML = '';
      // Ensure width sync: inline style wins over CSS, so set it explicitly.
  if (open) {
        root.style.width = savedWidth + 'px';
      } else {
        root.style.width = '0px';
      }
      const header = document.createElement('div');
      header.className = 'header';
      const title = document.createElement('div');
      title.className = 'title';
      title.textContent = 'ClarityNote';
      const full = document.createElement('button');
      full.className = 'full';
      full.textContent = 'Full Edit Mode';
      full.onclick = () => window.open('https://claritynote.app', '_blank');
      // Diagnostics button to inspect AI availability
      const diag = document.createElement('button');
      diag.className = 'full';
      diag.textContent = 'AI Diagnostics';
      diag.onclick = () => {
        try {
          const panelId = 'clarity-ai-diagnostics';
          let panel = document.getElementById(panelId);
          if (!panel) {
            panel = document.createElement('div');
            panel.id = panelId;
            panel.style.position = 'fixed'; panel.style.top = '80px'; panel.style.right = '16px';
            panel.style.width = '300px'; panel.style.zIndex = '2147483600';
            panel.style.background = 'rgba(9,38,48,0.95)'; panel.style.color = '#E6F3FA';
            panel.style.border = '1px solid rgba(255,255,255,0.15)'; panel.style.borderRadius = '12px';
            panel.style.padding = '10px'; panel.style.font = '12px system-ui'; panel.style.boxShadow = '0 4px 20px rgba(0,0,0,.4)';
            const h = document.createElement('div'); h.style.fontWeight='600'; h.style.marginBottom='6px'; h.textContent='AI Diagnostics';
            const x = document.createElement('button'); x.textContent='×'; x.style.float='right'; x.style.background='transparent'; x.style.border='none'; x.style.color='#E6F3FA'; x.style.cursor='pointer'; x.onclick=()=>panel.remove(); h.appendChild(x);
            const body = document.createElement('div'); body.style.whiteSpace='pre-wrap'; body.id = panelId+'-body'; body.textContent='Checking...';
            panel.append(h, body); document.documentElement.appendChild(panel);
          }
          const body = document.getElementById(panelId+'-body');
          function set(t){ try{ body.textContent = t; }catch{} }
          set('Checking built-in APIs...');
          // Ask bridge for baseline status
          const sid = 'status_'+Math.random().toString(36).slice(2);
          new Promise((resolve)=>{
            function on(ev){ const d=ev.detail||{}; if(d.id===sid){ window.removeEventListener('CLARITY_STATUS_RESULT', on); resolve(d); } }
            window.addEventListener('CLARITY_STATUS_RESULT', on);
            window.dispatchEvent(new CustomEvent('CLARITY_STATUS', { detail: { id: sid } }));
          }).then((st)=>{
            const info = (st && st.info) || {};
            let lines = [];
            lines.push('Summarizer present: '+ (!!(info.summarizer && info.summarizer.present)) + (info.summarizer && info.summarizer.availability ? `, availability: ${info.summarizer.availability}` : ''));
            lines.push('LanguageDetector present: '+ (!!(info.languageDetector && info.languageDetector.present)) + (info.languageDetector && info.languageDetector.availability ? `, availability: ${info.languageDetector.availability}` : ''));
            lines.push('Translator present: '+ (!!(info.translator && info.translator.present)));
            set(lines.join('\n')+'\n\nChecking translator pairs...');
            // Probe pairs using the first note or a default English text
            const sample = (load()[0]?.text) || 'Hello world from ClarityNote';
            const targets = ['en','es','ja'];
            const checks = targets.map((to)=> new Promise((resolve)=>{
              const id = 'caps_'+to+'_'+Math.random().toString(36).slice(2);
              function on(ev){ const d=ev.detail||{}; if(d.id===id){ window.removeEventListener('CLARITY_TRANSLATOR_CAPS_RESULT', on); resolve({ to, ok: d.ok, caps: d.translatorCapabilities, err: d.error, src: d.sourceLanguage }); } }
              window.addEventListener('CLARITY_TRANSLATOR_CAPS_RESULT', on);
              window.dispatchEvent(new CustomEvent('CLARITY_TRANSLATOR_CAPS', { detail: { id, text: sample, to } }));
            }));
            Promise.all(checks).then((rows)=>{
              const out = rows.map(r=>`to ${r.to}: ${r.ok ? (r.caps||'unknown') : ('error: '+r.err)} ${r.src?('(src '+r.src+')'):''}`).join('\n');
              set(lines.join('\n')+'\n\n'+out);
            });
          });
        } catch {}
      };
      header.appendChild(title); header.appendChild(full); header.appendChild(diag);
      // (status line removed per user request)
      root.appendChild(header);

      const closeX = document.createElement('button');
      closeX.className = 'closeX';
      closeX.textContent = '×';
      closeX.title = 'Close notes';
      closeX.textContent = 'X';
      closeX.onclick = () => { open = false; render(); openHandle.style.display = 'block'; dispatchSidebarOpen(); };
      root.appendChild(closeX);

      const picker = document.createElement('div');
      picker.className = 'picker';
      const sel = document.createElement('select');
      sel.id = 'clarity-target-language';
      sel.name = 'targetLanguage';
      for (const [label, val] of [['English (en)','en'],['Spanish (es)','es'],['Japanese (ja)','ja']]) {
        const o = document.createElement('option'); o.value = val; o.textContent = label; sel.appendChild(o);
      }
    // Load and save target language via chrome.storage.local when available
      
      sel.value = targetLang;
      sel.onchange = () => { targetLang = sel.value; localStorage.setItem('claritynote_target', targetLang); };
      picker.appendChild(sel);
      // Probe availability for each dropdown option and disable when clearly unsupported
      (function probeTargetsAvailability(){
        const baseText = (load()[0]?.text) || 'Hello world from ClarityNote';
        const options = Array.from(sel.options);
        options.forEach((opt)=>{
          const id = 'opt_'+opt.value+'_'+Math.random().toString(36).slice(2);
          function on(ev){ const d=ev.detail||{}; if(d.id!==id) return; window.removeEventListener('CLARITY_TRANSLATOR_CAPS_RESULT', on);
            try {
              if (!d.ok) { opt.disabled = true; opt.textContent = opt.textContent.replace(/ \(.*\)$/, '') + ' (unavailable)'; }
              else if (d.translatorCapabilities && String(d.translatorCapabilities).toLowerCase().includes('unavailable')) { opt.disabled = true; opt.textContent = opt.textContent.replace(/ \(.*\)$/, '') + ' (unavailable)'; }
              else if (d.translatorCapabilities && String(d.translatorCapabilities).toLowerCase().includes('download')) { opt.disabled = false; opt.textContent = opt.textContent.replace(/ \(.*\)$/, '') + ' (downloading...)'; }
            } catch {}
          }
          window.addEventListener('CLARITY_TRANSLATOR_CAPS_RESULT', on);
          window.dispatchEvent(new CustomEvent('CLARITY_TRANSLATOR_CAPS', { detail: { id, text: baseText, to: opt.value } }));
        });
      })();

      root.appendChild(picker);

      const listEl = document.createElement('div');
      listEl.className = 'list';
      const list = load();
      for (const b of list) {
        const card = document.createElement('div'); card.className = 'card';
        const body = document.createElement('div'); body.className = 'body'; body.textContent = b.text;
        card.appendChild(body);
        const footer = document.createElement('div'); footer.className = 'footer';
        const btnS = document.createElement('button'); btnS.className = 'btn'; btnS.title='Simplify'; btnS.textContent='S';
        const btnT = document.createElement('button'); btnT.className = 'btn'; btnT.title='Translate'; btnT.textContent='T';
        const btnC = document.createElement('button'); btnC.className = 'btn'; btnC.title='Cite'; btnC.textContent='C';
        const btnX = document.createElement('button'); btnX.className = 'btn'; btnX.title='Delete'; btnX.textContent='X';
        footer.append(btnS, btnT, btnC, btnX);
        card.appendChild(footer);

        // Helpers to talk to the page bridge via DOM events (preserve click activation)
        function onceResult(id) {
          return new Promise((resolve) => {
            function onRes(ev){ const d=ev.detail||{}; if(d.id===id){ window.removeEventListener('CLARITY_RESULT', onRes); resolve(d); } }
            window.addEventListener('CLARITY_RESULT', onRes);
          });
        }
        function uid(){ return 'id_'+Math.random().toString(36).slice(2); }

        btnS.onclick = async () => {
          const id = uid();
          window.dispatchEvent(new CustomEvent('CLARITY_SIMPLIFY', { detail: { id, text: b.text, outputLanguage: 'en' } }));
          const res = await onceResult(id);
          if (res && res.ok) {
            b.simplified = String(res.result||'').trim();
            save(list);
            try { if (chrome?.storage?.local) { chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } } catch {}
            render();
          } else {
            alert('Chrome built-in AI unavailable. Enable Prompt API for the Web.');
          }
        };
        btnT.onclick = async () => {
          const id = uid();
          try {
            // Preserve user activation: call translate directly; bridge will detect source if needed.
            const detail = { id, text: b.text, to: targetLang };
            if (b.lang && typeof b.lang === 'string' && b.lang !== 'und') detail.source = b.lang;
            window.dispatchEvent(new CustomEvent('CLARITY_TRANSLATE', { detail }));
            const res = await onceResult(id);
            if (res && res.ok) {
              b.translation = String(res.result||'').trim();
              save(list);
              try { if (chrome?.storage?.local) { chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } } catch {}
              render();
            } else {
              const err = String((res && res.error) || '');
              if (/unsupported|not supported/i.test(err)) {
                alert('Language pair unsupported on this device. Try switching the dropdown to English (en) or Spanish (es).');
              } else {
                alert('Chrome built-in AI unavailable. Enable Prompt API for the Web.');
              }
            }
          } catch (e) {
            const err = String(e && e.message || e || '');
            if (/unsupported|not supported/i.test(err)) {
              alert('Language pair unsupported on this device. Try switching the dropdown to English (en) or Spanish (es).');
            } else {
              alert('Chrome built-in AI unavailable. Enable Prompt API for the Web.');
            }
          }
        };
        btnC.onclick = () => { try { navigator.clipboard?.writeText?.(`${b.title} — ${b.url}`); } catch {}; };
        btnX.onclick = async () => { const i = list.findIndex(x=>x.id===b.id); if (i>=0) { list.splice(i,1); save(list); try { if (chrome?.storage?.local) { chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } } catch {}; render(); } };

        // Render preview blocks if present
        function addPreview(title, text, commit, onClose) {
          const wrap = document.createElement('div');
          wrap.style.marginTop = '10px'; wrap.style.background = 'rgba(255,255,255,.08)'; wrap.style.borderRadius = '12px'; wrap.style.padding = '10px';
          const h = document.createElement('div'); h.style.fontWeight='600'; h.style.marginBottom='6px'; h.style.display='flex'; h.style.alignItems='center'; h.style.justifyContent='space-between';
          const hTitle = document.createElement('span'); hTitle.textContent = title; h.appendChild(hTitle);
          const close = document.createElement('button'); close.textContent = '×'; close.title = 'Dismiss';
          close.style.background='transparent'; close.style.border='none'; close.style.color='#E6F3FA'; close.style.cursor='pointer'; close.style.fontSize='16px'; close.style.lineHeight='16px'; close.style.padding='0 4px'; close.style.marginLeft='8px';
          close.onclick = () => { try { if (typeof onClose === 'function') onClose(); else wrap.remove(); } catch {} };
          h.appendChild(close);
          const t = document.createElement('div'); t.style.whiteSpace='pre-wrap'; t.textContent=text;
          const actions = document.createElement('div'); actions.style.marginTop='8px';
          const btn = document.createElement('button'); btn.textContent='Make this the note'; btn.style.background='#92C9E8'; btn.style.color='#0b2530'; btn.style.border='none'; btn.style.borderRadius='8px'; btn.style.padding='6px 10px'; btn.style.cursor='pointer';
          btn.onclick = commit; actions.appendChild(btn); wrap.append(h,t,actions); card.appendChild(wrap);
        }
        if (b.simplified) addPreview('Simplified', b.simplified,
          () => { b.text=b.simplified; delete b.simplified; save(list); try{ if(chrome?.storage?.local){ chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } }catch{}; render(); },
          () => { delete b.simplified; save(list); try{ if(chrome?.storage?.local){ chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } }catch{}; render(); }
        );
        if (b.translation) addPreview('Translated', b.translation,
          () => { b.text=b.translation; delete b.translation; save(list); try{ if(chrome?.storage?.local){ chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } }catch{}; render(); },
          () => { delete b.translation; save(list); try{ if(chrome?.storage?.local){ chrome.storage.local.set({ ['clarity_bubbles_v1']: list }); } }catch{}; render(); }
        );

        listEl.appendChild(card);
      }
      root.appendChild(listEl);

      const caption = document.createElement('div'); caption.className = 'caption'; caption.textContent = 'Local AI: Chrome built-in (Gemini Nano)';
      root.appendChild(caption);

      const drag = document.createElement('div'); drag.className = 'drag';
      let startX=0, startW=0;
      const onMove=(ev)=>{
        const max = Math.floor(window.innerWidth*0.33);
        const next = Math.min(max, Math.max(220, startW + (startX-ev.clientX)));
        savedWidth = next; // persist preferred width
        root.style.width = next+'px';
      };
      const onUp=()=>{ document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
      drag.onmousedown = (e)=>{ startX=e.clientX; startW = root.getBoundingClientRect().width; document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp); };
      root.appendChild(drag);

      openHandle.style.display = open ? 'none' : 'block';
    }
    
    // Defer initial sync + render slightly to allow page to settle and avoid jank
    setTimeout(() => { initialSync(); try { window.dispatchEvent(new CustomEvent('claritynote-react-mounted')); } catch {} }, 50);

    // Listen for notes changes from the add button or other parts of the page
    window.addEventListener('claritynote-notes-changed', () => { try { render(); } catch {} });
    document.addEventListener('claritynote-refresh', () => { try { render(); } catch {} });
    try {
      chrome?.storage?.onChanged?.addListener((changes, area) => {
        if (area === 'local' && changes && changes[KEY]) {
          try {
            const newVal = changes[KEY].newValue;
            if (Array.isArray(newVal)) localStorage.setItem(KEY, JSON.stringify(newVal));
          } catch {}
          render();
        }
      });
    } catch {}
  })();

  // Disable React overlay mount to avoid double sidebars for now

  // Lightweight download progress indicator for built-in models (translator/summarizer)
  (function attachDownloadProgressUI(){
    let downloadInfo = null; // { api, loaded, sourceLanguage?, targetLanguage? }
    let statusEl = null;

    function ensureStatusEl() {
      const id = 'clarity-download-status';
      statusEl = document.getElementById(id);
      if (!statusEl) {
        statusEl = document.createElement('div');
        statusEl.id = id;
        statusEl.style.position = 'fixed';
        statusEl.style.right = '16px';
        statusEl.style.bottom = '16px';
        statusEl.style.zIndex = '2147483600';
        statusEl.style.background = 'rgba(9, 38, 48, 0.9)';
        statusEl.style.color = '#E6F3FA';
        statusEl.style.border = '1px solid rgba(255,255,255,0.15)';
        statusEl.style.borderRadius = '10px';
        statusEl.style.padding = '6px 10px';
        statusEl.style.font = '12px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
        statusEl.style.boxShadow = '0 2px 10px rgba(0,0,0,.35)';
        statusEl.style.pointerEvents = 'none';
        document.documentElement.appendChild(statusEl);
      }
    }

    function updateUI() {
      if (!downloadInfo) { if (statusEl) statusEl.remove(); statusEl = null; return; }
      ensureStatusEl();
      const pct = Math.max(0, Math.min(100, Math.round((downloadInfo.loaded || 0) * 100)));
      const api = downloadInfo.api || 'model';
      const pair = (downloadInfo.sourceLanguage && downloadInfo.targetLanguage)
        ? ` ${downloadInfo.sourceLanguage} → ${downloadInfo.targetLanguage}`
        : '';
      statusEl.textContent = `Downloading ${api}${pair}: ${pct}%`;
      if (pct >= 100) {
        // Hide shortly after completion
        const done = statusEl; statusEl = null; downloadInfo = null;
        setTimeout(() => { try { done.remove(); } catch {} }, 1000);
      }
    }

    window.addEventListener('CLARITY_DOWNLOAD', (e) => {
      try { downloadInfo = e && e.detail ? e.detail : null; } catch { downloadInfo = null; }
      updateUI();
    });
  })();

  try {
    chrome.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'claritynote_toggle') {
        // For fallback, toggling just hides/shows button by clearing selection
        window.dispatchEvent(new CustomEvent('claritynote-toggle'));
        sendResponse(true);
      }
    });
  } catch {}
})();
