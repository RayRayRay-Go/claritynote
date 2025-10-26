import { aiCaps, rewrite, translate, summarize, showMockToast, writeFromNotes } from './aiClient.js';
import { canTranscribe, transcribeBlob } from './audioTranscribe.js';
import { convertToWav16kMono } from './audioConvert.js';
import { loadNotes, saveNotes, addNote, removeNote, loadSources, saveSources, addSource, uid } from './storage.js';

try { if (typeof window !== 'undefined') { window.Clarity = Object.assign(window.Clarity||{}, { transcribeAudio, rewrite, translate, summarize }); } } catch {}

const left = document.getElementById('left-notes');
const right = document.getElementById('right-ingest');
const workspace = document.getElementById('workspace');
const meta = document.getElementById('workspace-meta');
const float = document.getElementById('floating-actions');
const preview = document.getElementById('preview');
const toolbarTarget = document.getElementById('toolbar-target');
const btnSimplifyTop = document.getElementById('btn-simplify');
const btnSummarizeTop = document.getElementById('btn-summarize-points');
const btnTranslateTop = document.getElementById('btn-translate');
const btnWrite = document.getElementById('btn-write');
const btnAlign = document.getElementById('btn-align');
const btnAlignToggle = document.getElementById('btn-align-toggle');
const inputTopic = document.getElementById('write-topic');
const btnMerge = document.getElementById('btn-merge');
const btnExport = document.getElementById('btn-export');
const btnRecord = document.getElementById('btn-record');
const aiStatus = document.getElementById('ai-status');
const alignBox = document.getElementById('align-suggestions');
const busybar = document.getElementById('busybar');

// Persisted alignment state (survives tab switches)
const ALIGN_STORE_KEY = 'clarity_align_state_v1';
let alignState = (()=>{ try{ return JSON.parse(sessionStorage.getItem(ALIGN_STORE_KEY)||'{}'); }catch{ return {}; } })();
if (!alignState || typeof alignState!=='object') alignState = {};
if (!Array.isArray(alignState.items)) alignState.items = [];
if (typeof alignState.visible!=='boolean') alignState.visible = false;
function saveAlignState(){ try{ sessionStorage.setItem(ALIGN_STORE_KEY, JSON.stringify(alignState)); }catch{} }
const btnClearSelect = document.getElementById('btn-clear-select');
const tabMainBtn = document.getElementById('tab-main');
const tabProcessorBtn = document.getElementById('tab-processor');
const tabMergeBtn = document.getElementById('tab-merge');

let currentSource = null;
let currentTextPageIndex = 0;
const blobCache = new Map();

// Simple per-tab workspace state so users can toggle between views
const TAB_STORE_KEY = 'clarity_workspace_tabs_v1';
let tabState = (()=>{
  try{ return JSON.parse(sessionStorage.getItem(TAB_STORE_KEY)||'{}'); }catch{ return {}; }
})();
if (!tabState || typeof tabState !== 'object') tabState = {};
if (!('active' in tabState)) tabState.active = 'main';
if (typeof tabState.main !== 'string') tabState.main = '';
if (typeof tabState.processor !== 'string') tabState.processor = '';
if (typeof tabState.merge !== 'string') tabState.merge = '';

function persistTabs(){ try{ sessionStorage.setItem(TAB_STORE_KEY, JSON.stringify(tabState)); }catch{} }

function setActiveTabUI(name){
  try{
    const all = [tabMainBtn, tabProcessorBtn, tabMergeBtn].filter(Boolean);
    for(const b of all){ b.classList.remove('active'); b.setAttribute('aria-selected','false'); }
    if (name==='main' && tabMainBtn){ tabMainBtn.classList.add('active'); tabMainBtn.setAttribute('aria-selected','true'); }
    if (name==='processor' && tabProcessorBtn){ tabProcessorBtn.classList.add('active'); tabProcessorBtn.setAttribute('aria-selected','true'); }
    if (name==='merge' && tabMergeBtn){ tabMergeBtn.classList.add('active'); tabMergeBtn.setAttribute('aria-selected','true'); }
  }catch{}
}

function applyWorkspaceTabClass(name){
  try{
    if(!workspace) return;
    workspace.classList.remove('tab-main','tab-processor','tab-merge');
    workspace.classList.add('tab-' + name);
  }catch{}
}

function switchTab(name){
  if (!name || !workspace) return;
  // Save current content into current tab
  try{ tabState[tabState.active] = workspace.textContent || ''; }catch{}
  // Switch
  tabState.active = name;
  setActiveTabUI(name);
  applyWorkspaceTabClass(name);
  // Load target content
  try{ workspace.textContent = String(tabState[name]||''); }catch{}
  // Hide any preview when switching tabs
  try{ if (preview) preview.classList.add('hidden'); }catch{}
  // Alignment suggestions persist; only show them on Main
  try{
    if (name==='main' && alignState.items && alignState.items.length){
      renderSuggestions(alignState.items);
      setAlignVisibility(!!alignState.visible);
    } else {
      setAlignVisibility(false);
    }
  }catch{}
  persistTabs();
  // Focus editor for quick typing
  try{ workspace.focus(); }catch{}
  try{ refreshSelectionUI(); }catch{}
}

function initTabs(){
  try{
    if (tabMainBtn) tabMainBtn.addEventListener('click', ()=>switchTab('main'));
    if (tabProcessorBtn) tabProcessorBtn.addEventListener('click', ()=>switchTab('processor'));
    if (tabMergeBtn) tabMergeBtn.addEventListener('click', ()=>switchTab('merge'));
    if (btnClearSelect) btnClearSelect.addEventListener('click', ()=>{ try{ selectedNoteIds.clear(); renderNotes(); refreshSelectionUI(); }catch{} });
    if (btnMerge) btnMerge.addEventListener('click', ()=>{
      try{
        let mergedText = '';
        if (selectedNoteIds.size > 0){
          const notes = loadNotes().filter(n => selectedNoteIds.has(n.id));
          // Exclude titles; merge only note body text
          mergedText = notes.map(n => `${n.text||''}`).join("\n\n---\n\n");
          selectedNoteIds.clear();
          renderNotes();
        } else {
          mergedText = workspace ? (workspace.textContent || '') : '';
        }
        // Write directly to Merge tab and activate it without risking overwrites
        tabState.merge = mergedText;
        tabState.active = 'merge';
        setActiveTabUI('merge');
        applyWorkspaceTabClass('merge');
        if (workspace) workspace.textContent = mergedText;
        persistTabs();
        try{ workspace.focus(); }catch{}
      }catch{}
    });
    // Keep state updated while typing
    if (workspace) workspace.addEventListener('input', ()=>{
      try{
        const val = workspace.textContent || '';
        tabState[tabState.active] = val;
        // Hide preview if the editor becomes empty
        if (!val.trim()) { try{ if (preview) preview.classList.add('hidden'); }catch{} }

        // If viewing paged source in Processor, keep pages in sync and allow removing empty pages
        if (tabState.active==='processor' && currentSource && Array.isArray(currentSource.pages)){
          if (currentSource.pages[currentTextPageIndex]){
            currentSource.pages[currentTextPageIndex].text = val;
            if (!val.trim() && currentSource.pages.length>1){
              // Remove this empty page
              currentSource.pages.splice(currentTextPageIndex,1);
              // Move index back if we removed the last page
              if (currentTextPageIndex >= currentSource.pages.length) currentTextPageIndex = currentSource.pages.length-1;
              // Load new current page text
              workspace.textContent = currentSource.pages[currentTextPageIndex]?.text || '';
              rebuildPager();
            }
          }
        }
        persistTabs();
      }catch{}
    });
    // Initialize UI + content
    setActiveTabUI(tabState.active);
    applyWorkspaceTabClass(tabState.active);
    if (workspace) workspace.textContent = String(tabState[tabState.active]||'');
    // Restore alignment panel state when landing on Main initially
    try{
      if (tabState.active==='main' && alignState.items && alignState.items.length){
        renderSuggestions(alignState.items);
        setAlignVisibility(!!alignState.visible);
      }
    }catch{}
  }catch{}
}

// ---------- Alignment (Main tab) ----------
function setAlignVisibility(show){
  try{
    if(!alignBox) return;
    alignState.visible = !!show; saveAlignState();
    alignBox.classList.toggle('hidden', !show);
    btnAlignToggle?.classList.toggle('hidden', !show);
    if(btnAlignToggle) btnAlignToggle.textContent = show ? 'Hide Suggestions' : 'Show Suggestions';
  }catch{}
}
function clearAlign(){
  try{
    if(alignBox) alignBox.replaceChildren();
    alignState.items = []; alignState.visible = false; saveAlignState();
    setAlignVisibility(false);
  }catch{}
}
function insertAtCursor(text){
  try{
    workspace.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount){
      const r = sel.getRangeAt(0);
      r.deleteContents();
      r.insertNode(document.createTextNode(text));
      sel.collapseToEnd();
      return;
    }
  }catch{}
  workspace.textContent = (workspace.textContent||'') + (workspace.textContent ? '\n' : '') + text;
}
function insertBySection(text, section){
  try{
    const s = String(section||'').toLowerCase();
    let doc = String(workspace.textContent||'');
    const insertAfterHeading = (heading)=>{
      const rx = new RegExp(`(^|\n)\s*${heading}\s*(\n|$)`,`i`);
      const m = doc.match(rx);
      if (m){
        const idx = m.index + m[0].length;
        workspace.textContent = doc.slice(0, idx) + (doc.slice(idx).startsWith('\n')?'':'\n') + text + '\n' + doc.slice(idx);
        return true;
      }
      return false;
    };
    if (s==='introduction' && insertAfterHeading('Introduction')) return;
    if (s==='body' && insertAfterHeading('Body')) return;
    if (s==='conclusion'){
      if (insertAfterHeading('Conclusion')) return;
      // Fallback to appending at end
      workspace.textContent = (doc ? doc + '\n\n' : '') + text; return;
    }
    // Default: cursor
    insertAtCursor(text);
  }catch{ insertAtCursor(text); }
}
function safeParseJSON(maybe){
  try{ const txt=String(maybe||'').trim().replace(/^```(?:json)?/i,'').replace(/```$/,''); const m=txt.match(/\{[\s\S]*\}$/); const body=m?m[0]:txt; return JSON.parse(body); }catch{return null}
}
async function buildThesisFromMain(text){
  try{ if(aiCaps.summarizer){ return await summarize(text); } }catch{}
  try{ if(aiCaps.languageModel){ return await rewrite(`Summarize the central thesis in one concise sentence.\n\n${text}`,{outputLanguage:'en'}); } }catch{}
  return null;
}
async function judgeNote(noteText, thesis, modeKey, outputLanguage){
  const prompt = `Task: Judge note relevance to a thesis and propose a minimal rewrite snippet.\n\nReturn STRICT JSON only:\n{\n  "relevance_score": 0..1,\n  "relation": "supports"|"contradicts"|"neutral",\n  "evidence": "<<=25 words quoted from note>",\n  "suggested_section": "Introduction"|"Body"|"Conclusion",\n  "rewrite_snippet": "<=2 sentences, ${modeKey}-appropriate, factual, no new claims"\n}\n\nThesis:\n"""${thesis}"""\n\nNote:\n"""${noteText}"""`;
  const resp = await rewrite(prompt,{outputLanguage});
  return safeParseJSON(resp);
}
function renderSuggestions(judgments){
  if(!alignBox) return;
  alignState.items = judgments.slice(); saveAlignState();
  alignBox.replaceChildren();
  let supports=0, contradicts=0, neutral=0;
  judgments.forEach((j, idx)=>{
    if(!j) return; const rel=(j.relation||'neutral').toLowerCase(); if(rel==='supports') supports++; else if(rel==='contradicts') contradicts++; else neutral++;
    const it=document.createElement('div'); it.className='align-item ' + rel;
    const meta=document.createElement('div'); meta.className='meta'; meta.textContent = (rel==='supports'?'Supports':rel==='contradicts'?'Contradicts':'Neutral') + ` • ${j.suggested_section||'Body'}`;
    const body=document.createElement('div'); body.textContent = String(j.rewrite_snippet||'');
    const ev=document.createElement('div'); ev.className='muted'; ev.textContent = j.evidence? `Evidence: ${j.evidence}`:'';
    const row=document.createElement('div'); row.className='row';
    const acc=document.createElement('button'); acc.className='btn small'; acc.textContent='Accept'; acc.onclick=()=>{
      insertBySection(String(j.rewrite_snippet||''), j.suggested_section);
      it.remove();
      // Update state
      try{ alignState.items.splice(idx,1); saveAlignState(); }catch{}
      if(!alignBox.childElementCount){ setAlignVisibility(false); }
    };
    const rej=document.createElement('button'); rej.className='btn small'; rej.textContent='Reject'; rej.onclick=()=>{
      it.remove();
      try{ alignState.items.splice(idx,1); saveAlignState(); }catch{}
      if(!alignBox.childElementCount){ setAlignVisibility(false); }
    };
    row.append(acc,rej);
    it.append(meta,body,ev,row);
    alignBox.appendChild(it);
  });
  setAlignVisibility(judgments.length>0);
  notify(`${supports+contradicts+neutral} relevant notes found (${supports} support, ${contradicts} contradict)`);
}

btnAlignToggle && btnAlignToggle.addEventListener('click', ()=>{ try{ const hidden=alignBox.classList.contains('hidden'); setAlignVisibility(hidden); }catch{} });

btnAlign && btnAlign.addEventListener('click', async ()=>{
  await runBusy('align', async()=>{
    if(tabState.active!=='main') return;
    if(!aiCaps.languageModel){ notify('Alignment not available'); return; }
    const selIds = Array.from(selectedNoteIds);
    if(selIds.length===0){ notify('Select one or more notes first'); return; }
    const notes = loadNotes().filter(n=> selectedNoteIds.has(n.id));
    const mainText = (workspace.textContent||'').trim();
    if(!mainText){ notify('Main editor is empty'); return; }
    btnAlign.disabled = true;
    const thesis = await buildThesisFromMain(mainText) || mainText.slice(0,240);
    const modeSel = document.getElementById('mode-select');
    const modeKey = (modeSel && modeSel.value) || 'essay';
    const outLang = 'en';
    const results = [];
    for(const n of notes){
      try{ const j = await judgeNote(String(n.text||''), String(thesis||''), modeKey, outLang); if(j) results.push(j); }
      catch{ /* ignore */ }
    }
    renderSuggestions(results);
    btnAlign.disabled=false;
  });
});

if (!aiCaps.translator && !aiCaps.summarizer && !aiCaps.languageModel) showMockToast();

async function probeAI(){
  try{
    const parts = [];
    parts.push(aiCaps.summarizer ? 'S\u2713' : 'S\u00D7');
    parts.push(aiCaps.translator ? 'T\u2713' : 'T\u00D7');
    let lmAudio = false;
    if ('LanguageModel' in self) {
      try { await LanguageModel.create({ modalities: ['text','audio'] }); lmAudio = true; } catch {}
    }
    if (aiStatus) aiStatus.textContent = `AI: ${parts.join(' ')} · LM(audio) ${lmAudio ? '✓' : '×'}`;
  }catch{}
}

function isValidNote(n){ return n && typeof n==='object' && typeof n.text==='string'; }
function setNotes(list){ try { if (Array.isArray(list)) saveNotes(list.filter(isValidNote)); } catch {} }
function importFromHash(){ try { const hash = location.hash || ''; const m = hash.match(/(?:notes|import)=([^&]+)/); if (m && m[1]) { const json = decodeURIComponent(m[1]); const arr = JSON.parse(atob(json)); if (Array.isArray(arr)) { setNotes(arr); history.replaceState(null, '', location.pathname + location.search); } } } catch {} }
function importFromSession(){ try { const raw = sessionStorage.getItem('clarity_bubbles_import'); if (raw) { const arr = JSON.parse(raw); if (Array.isArray(arr)) setNotes(arr); sessionStorage.removeItem('clarity_bubbles_import'); } } catch {} }
function setupPostMessageImport(){ window.addEventListener('message', (e)=>{ try{ const msg=e.data; if (msg && msg.type==='claritynote-import' && Array.isArray(msg.notes)) { setNotes(msg.notes); renderAll(); } }catch{} }); }

function renderNotes(){
  const list = loadNotes();
  const root = document.createElement('div');
  root.className = 'notes-root';

  // Quick capture at top
  const qc = document.createElement('div');
  qc.className = 'quick-capture sticky';

  const label = document.createElement('label');
  label.setAttribute('for', 'qc-input');
  label.textContent = 'Quick Capture Chat';

  const help = document.createElement('div');
  help.id = 'qc-help';
  help.className = 'muted';
  help.textContent = 'Enter to add. Shift+Enter for newline.';

  const ta = document.createElement('textarea');
  ta.id = 'qc-input';
  ta.placeholder = 'Paste any text here...';
  ta.rows = 4;
  ta.setAttribute('aria-label', 'Quick capture input');
  ta.setAttribute('aria-describedby', 'qc-help');

  const rowTop = document.createElement('div');
  rowTop.className = 'row';
  rowTop.style.justifyContent = 'flex-end';

  const bAdd = document.createElement('button');
  bAdd.className = 'btn small';
  bAdd.textContent = 'Add Note';
  bAdd.onclick = () => {
    const v = String(ta.value || '').trim();
    if (!v) return;
    addNote(makeBubble(v, 'manual'));
    ta.value = '';
    renderNotes();
    setTimeout(() => {
      try {
        const listEl = left.querySelector('.note-list');
        if (listEl) listEl.scrollTo({ top: 0, behavior: 'smooth' });
        const firstCard = left.querySelector('.note-card');
        if (firstCard) firstCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {}
    }, 0);
  };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); bAdd.click(); }
  });
  rowTop.appendChild(bAdd);
  qc.append(label, ta, rowTop, help);

  // Notes list below quick capture
  const wrap = document.createElement('div');
  wrap.className = 'note-list';

  const heading = document.createElement('div');
  heading.style.display='flex';
  heading.style.alignItems='center';
  heading.style.justifyContent='space-between';
  heading.style.margin = '6px 0';
  const hText=document.createElement('div'); hText.textContent='Notes'; hText.style.fontWeight='600';
  const hActions=document.createElement('div');
  const clearBtn=document.createElement('button'); clearBtn.className='btn small'; clearBtn.textContent='Clear selection';
  clearBtn.onclick=()=>{ try{ selectedNoteIds.clear(); renderNotes(); refreshSelectionUI(); }catch{} };
  hActions.appendChild(clearBtn);
  heading.append(hText,hActions);
  wrap.appendChild(heading);

  for (const n of list) {
    const card = document.createElement('div');
    card.className = 'note-card';

    const sel = document.createElement('input');
    sel.type = 'checkbox';
    sel.className = 'select-box';
    sel.checked = selectedNoteIds.has(n.id);
    card.classList.toggle('selected', sel.checked);
    sel.onclick = (e)=>{
      e.stopPropagation();
      if (sel.checked) selectedNoteIds.add(n.id); else selectedNoteIds.delete(n.id);
      card.classList.toggle('selected', sel.checked);
      refreshSelectionUI();
    };

    const title = document.createElement('div');
    title.textContent = n.title || '(No title)';
    title.style.fontWeight = '600';

    const body = document.createElement('div');
    body.textContent = n.text || '';
    body.style.whiteSpace = 'pre-wrap';

    const actions = document.createElement('div');
    actions.className = 'note-actions';

    const btnS = document.createElement('button');
    btnS.className = 'btn small';
    btnS.textContent = 'S';
    btnS.title = 'Summarize';
    btnS.onclick = async () =>
      showInlinePreview(await summarize(n.text || ''), {
        onReplace: () => { n.text = preview.textContent; saveNotes(list); renderNotes(); },
        onAddNote: () => { addNote(makeBubble(preview.textContent)); renderNotes(); }
      });

    const btnT = document.createElement('button');
    btnT.className = 'btn small';
    btnT.textContent = 'T';
    btnT.title = 'Translate';
    btnT.onclick = async () =>
      showInlinePreview(await translate(n.text || '', { target: toolbarTarget.value }), {
        onReplace: () => { n.text = preview.textContent; saveNotes(list); renderNotes(); },
        onAddNote: () => { addNote(makeBubble(preview.textContent)); renderNotes(); }
      });

    const btnX = document.createElement('button');
    btnX.className = 'btn small';
    btnX.textContent = 'X';
    btnX.title = 'Remove';
    btnX.onclick = () => { removeNote(n.id); renderNotes(); };

    card.onclick = (e) => {
      if (e.target === btnS || e.target === btnT || e.target === btnX || e.target === sel) return;
      if (n.sourceId) {
        const src = loadSources().find(s => s.id === n.sourceId);
        if (src) { loadIntoWorkspace(src); return; }
      }
      loadIntoWorkspace({ id: n.id, kind: 'note', name: n.title || 'Note', text: n.text || '', createdAt: n.createdAt || new Date().toISOString() });
    };

    actions.append(btnS, btnT, btnX);
    card.append(sel, title, body, actions);
    wrap.appendChild(card);
  }

  // Notes list first, Quick Capture stuck to bottom
  root.appendChild(wrap);
  root.appendChild(qc);
  left.replaceChildren(root);
  refreshSelectionUI();
}

function makeBubble(text, source){ return { id: uid(), createdAt: new Date().toISOString(), title: document.title || 'Untitled', url: location.href, text: String(text||''), ...(source? {source}: {}) }; }
function addSelectionToNotes(selText){ addNote(makeBubble(selText)); renderNotes(); }

// Selection state for merging notes
const selectedNoteIds = new Set();
function refreshSelectionUI(){
  try{
    if (btnMerge) btnMerge.disabled = selectedNoteIds.size === 0;
    if (btnAlign) btnAlign.disabled = !(tabState.active==='main' && selectedNoteIds.size>0);
    if (btnWrite) btnWrite.disabled = selectedNoteIds.size === 0;
  }catch{}
}

// Shared busy indicator and button disabling
let __busyCount = 0;
function setActionsDisabled(flag){
  const btns = [btnWrite, btnSimplifyTop, btnSummarizeTop, btnAlign, btnTranslateTop, btnMerge, btnRecord].filter(Boolean);
  for(const b of btns){
    if (flag){ b.dataset.prevDisabled = b.disabled ? '1':'0'; b.disabled = true; }
    else { if (b.dataset.prevDisabled){ b.disabled = b.dataset.prevDisabled==='1'; delete b.dataset.prevDisabled; } }
  }
  if (!flag) refreshSelectionUI();
}
function showBusy(label){
  __busyCount++;
  try{
    if (busybar){ busybar.classList.remove('hidden'); const t=busybar.querySelector('.busy-text'); if(t) t.textContent = 'In progress'; }
    if (aiStatus) aiStatus.textContent = 'AI: Writing…';
    setActionsDisabled(true);
    document.body.setAttribute('aria-busy','true');
  }catch{}
}
function hideBusy(){
  __busyCount = Math.max(0, __busyCount-1);
  if (__busyCount>0) return;
  try{
    if (busybar) busybar.classList.add('hidden');
    if (aiStatus) aiStatus.textContent = 'AI: Done';
    setActionsDisabled(false);
    document.body.removeAttribute('aria-busy');
  }catch{}
}
async function runBusy(label, fn){
  showBusy(label);
  try{ return await fn(); } finally { hideBusy(); }
}

function renderIngest(){
  const cont=document.createElement('div');
  const drop=document.createElement('div');
  drop.className='ingest';
  drop.tabIndex=0; drop.role='region'; drop.ariaLabel='Drop files here';
  drop.innerHTML='<div><strong>Ingest</strong></div><div>Drop Audio (≤60s), PDF, DOCX here<br/>or <button id="browse" class="btn small" type="button">Browse</button></div>';
  const input=document.createElement('input'); input.type='file'; input.multiple=true; input.accept='.mp3,.wav,.pdf,.docx'; input.style.display='none'; drop.appendChild(input);
  function onFiles(files){ handleFiles(Array.from(files||[])); }
  drop.addEventListener('dragover',(e)=>{ e.preventDefault(); drop.style.borderColor='#2ea3ff';});
  drop.addEventListener('dragleave',()=>{ drop.style.borderColor='';});
  drop.addEventListener('drop',(e)=>{ e.preventDefault(); drop.style.borderColor=''; onFiles(e.dataTransfer.files); });
  drop.querySelector('#browse').onclick=()=> input.click(); input.onchange=()=> onFiles(input.files);

  // Transcribe availability banner
  const banner=document.createElement('div');
  banner.className='muted';
  banner.style.margin='6px 0 0 0';
  (async()=>{ try{ const cap=await canTranscribe(); if(!cap.ok){ banner.textContent='Audio transcription unavailable on this build.' + (cap.reason? ' '+String(cap.reason):''); cont.appendChild(banner); } }catch{} })();

  const listEl=document.createElement('div'); listEl.className='ingest-list';
  const audioButtons = [];
  const items=loadSources();
  for(const it of items){
    const row=document.createElement('div'); row.className='ingest-row';
    const leftSide=document.createElement('div');
    leftSide.textContent = (it.kind==='audio') ? `🎧 ${it.name}` : `${it.kind.toUpperCase()} — ${it.name}`;
    const rightSide=document.createElement('div'); rightSide.style.display='flex'; rightSide.style.gap='6px';
    const btnS=document.createElement('button'); btnS.className='btn small';
    if (it.kind==='audio'){
      btnS.textContent = it.text ? 'Open' : 'Transcribe';
      btnS.title = it.text ? 'Open transcription' : 'Transcribe audio';
      audioButtons.push(btnS);
    } else { btnS.textContent='T'; btnS.title='Process'; }
    const btnX=document.createElement('button'); btnX.className='btn small'; btnX.textContent='Remove'; btnX.title='Remove';

    btnS.onclick=async()=>{
      if (it.kind==='audio'){
        try{
          if (it.text && String(it.text).trim()) { loadIntoWorkspace(it); switchTab('processor'); return; }
          // Ensure we have a blob on hand
          let blob=blobCache.get(it.id);
          if(!(blob instanceof Blob)){
            const picker=document.createElement('input'); picker.type='file'; picker.accept='.mp3,.wav,audio/*'; picker.style.display='none'; document.body.appendChild(picker);
            const picked=await new Promise((resolve)=>{ picker.onchange=()=>resolve(picker.files&&picker.files[0]); picker.click(); }); picker.remove();
            if(!(picked instanceof Blob)){ notify('No file selected.'); return; }
            blob=picked; blobCache.set(it.id,picked);
          }
          const cap = await canTranscribe();
          if(!cap.ok){ notify('Audio transcription unavailable on this build.'); return; }
          notify('Transcribing audio…');
          let transcript;
          try {
            // Convert first to maximize compatibility (mono, 16 kHz WAV)
            let toSend = blob;
            try { toSend = await convertToWav16kMono(blob); } catch { /* keep original */ }
            transcript = await transcribeBlob(toSend);
          } catch (e) {
            const msg = String(e && e.message || e || '').toLowerCase();
            if (msg.includes('type') || msg.includes('format') || msg.includes('mime')){
              try { const wav = await convertToWav16kMono(blob); transcript = await transcribeBlob(wav); }
              catch (e2) { throw e2; }
            } else { throw e; }
          }
          const list=loadSources();
          const idx=list.findIndex(s=>s.id===it.id);
          if(idx!==-1){ list[idx].text=String(transcript||''); list[idx].transcribedAt=new Date().toISOString(); saveSources(list); }
          renderIngest();
          const updated=(idx!==-1)? loadSources().find(s=>s.id===it.id) : { ...it, text:String(transcript||'') };
          loadIntoWorkspace(updated); switchTab('processor');
          notify('Transcription ready');
        }catch(e){
          console.error('Transcription failed', e);
          const msg = String(e && e.message || e || '').trim();
          notify('Transcription failed' + (msg ? (': ' + msg) : '. Ensure LanguageModel is available.'));
        }
      } else if (it.kind==='pdf'){
        try{ const mod=await import('./pdfExtract.mjs').catch(()=>null); if(mod && mod.extractPdfText){ let blob=blobCache.get(it.id); if(!(blob instanceof Blob)){ const picker=document.createElement('input'); picker.type='file'; picker.accept='.pdf'; picker.style.display='none'; document.body.appendChild(picker); const picked=await new Promise((resolve)=>{ picker.onchange=()=>resolve(picker.files&&picker.files[0]); picker.click(); }); picker.remove(); if(!(picked instanceof Blob)){ notify('No PDF selected.'); return; } blob=picked; blobCache.set(it.id,picked); } const pages=await mod.extractPdfText(blob); const src={ id:uid(), kind:'pdf', name:it.name, createdAt:new Date().toISOString(), pages }; addSource(src); loadIntoWorkspace(src); } else { throw new Error('pdf-parser-missing'); } }catch{ notify('PDF parsing not supported in this demo.'); }
      } else if (it.kind==='docx'){
        try{ const mod=await import('./docxExtract.mjs').catch(()=>null); if(mod && mod.extractDocxText){ let blob=blobCache.get(it.id); if(!(blob instanceof Blob)){ const picker=document.createElement('input'); picker.type='file'; picker.accept='.docx'; picker.style.display='none'; document.body.appendChild(picker); const picked=await new Promise((resolve)=>{ picker.onchange=()=>resolve(picker.files&&picker.files[0]); picker.click(); }); picker.remove(); if(!(picked instanceof Blob)){ notify('No DOCX selected.'); return; } blob=picked; blobCache.set(it.id,picked); } const pages=await mod.extractDocxText(blob); const src={ id:uid(), kind:'docx', name:it.name, createdAt:new Date().toISOString(), pages }; addSource(src); loadIntoWorkspace(src); } else { throw new Error('docx-parser-missing'); } }catch{ notify('DOCX parsing not supported in this demo.'); }
      }
    };
    btnX.onclick=()=>{ const rest=loadSources().filter(s=>s.id!==it.id); saveSources(rest); renderIngest(); };
    rightSide.append(btnS,btnX); row.append(leftSide,rightSide); listEl.appendChild(row);
  }

  cont.append(drop,listEl); right.replaceChildren(cont);
  // Disable Transcribe buttons if capability is unavailable
  ;(async ()=>{ try{ const cap = await canTranscribe(); if(!cap.ok){ for(const b of audioButtons){ b.disabled = true; b.title = 'Audio transcription unavailable'; } } }catch{} })();
}

function handleFiles(files){
  const items=loadSources();
  for (const f of files){
    const kind=inferKind(f);
    const id=uid();
    const it={ id, kind, name:f.name, createdAt:new Date().toISOString() };
    if (kind==='audio'){
      // Keep blob in memory cache; store mime for reference
      blobCache.set(id,f);
      it.mime = f.type || '';
      // Simple size heuristic: ~1.5MB @ 16 kHz mono WAV ~ <60s
      if (((f.type||'').includes('wav')) && f.size > 1.5 * 1024 * 1024){ notify('WAV looks >60s. Transcription may fail.'); }
      else if (!((f.type||'').includes('wav')) && f.size > 3.5 * 1024 * 1024){ notify('Large compressed audio; duration unknown. Proceeding.'); }
    } else if (kind==='pdf' || kind==='docx'){
      blobCache.set(id,f);
    }
    items.unshift(it);
  }
  saveSources(items); renderIngest();
}
function inferKind(file){ const n=(file.name||'').toLowerCase(); if(n.endsWith('.mp3')||n.endsWith('.wav')) return 'audio'; if(n.endsWith('.pdf')) return 'pdf'; if(n.endsWith('.docx')) return 'docx'; return 'other'; }

function loadIntoWorkspace(src, targetTab){
  currentSource = src;
  currentTextPageIndex = 0;
  meta.textContent = `${src.kind.toUpperCase()} - ${src.name}`;

  // Determine which tab to target: non-note sources go to Processor by default
  const tab = targetTab || (src && src.kind && src.kind !== 'note' ? 'processor' : 'main');

  let textVal = '';
  if (src.pages && src.pages.length){
    textVal = src.pages[currentTextPageIndex]?.text || '';
    addPager();
  } else {
    textVal = src.text || '';
    removePager();
  }

  // Stash into the destination tab and switch view
  try { tabState[tab] = textVal; persistTabs(); } catch {}
  switchTab(tab);
}
function addPager(){
  removePager();
  if(!currentSource || !currentSource.pages || currentSource.pages.length<=1) return;
  const nav=document.createElement('div');
  nav.id='pager-nav';
  nav.style.margin='8px 0';
  const prev=document.createElement('button'); prev.className='btn small'; prev.textContent='Prev';
  const next=document.createElement('button'); next.className='btn small'; next.textContent='Next';
  const idx=document.createElement('span'); idx.style.margin='0 8px';
  function refresh(){
    idx.textContent=`Page ${currentTextPageIndex+1} / ${currentSource.pages.length}`;
    prev.disabled = currentTextPageIndex<=0;
    next.disabled = currentTextPageIndex>=currentSource.pages.length-1;
  }
  prev.onclick=()=>{
    if(currentTextPageIndex>0){
      currentTextPageIndex--;
      workspace.textContent=currentSource.pages[currentTextPageIndex]?.text||'';
      refresh();
    }
  };
  next.onclick=()=>{
    if(currentTextPageIndex<currentSource.pages.length-1){
      currentTextPageIndex++;
      workspace.textContent=currentSource.pages[currentTextPageIndex]?.text||'';
      refresh();
    }
  };
  refresh();
  meta.appendChild(nav);
  nav.append(prev,idx,next);
}
function removePager(){
  try{ const el=document.getElementById('pager-nav'); if(el) el.remove(); }catch{}
}
function rebuildPager(){ removePager(); if(currentSource && currentSource.pages && currentSource.pages.length>1) addPager(); }

let lastSelection='';
function updateFloating(){ const sel=window.getSelection(); if(!sel||sel.rangeCount===0) return hideFloating(); const text=String(sel.toString()||'').trim(); if(!text) return hideFloating(); lastSelection=text; const r=sel.getRangeAt(0).getBoundingClientRect(); float.style.left=(r.left+(r.width/2))+'px'; float.style.top=(r.top+window.scrollY-8)+'px'; float.classList.remove('hidden'); }
function hideFloating(){ float.classList.add('hidden'); }
workspace.addEventListener('mouseup',updateFloating); workspace.addEventListener('keyup',updateFloating); document.addEventListener('scroll',hideFloating,{passive:true,capture:true});

function showInlinePreview(text,{onReplace,onAddNote}){ preview.replaceChildren(); const header=document.createElement('div'); header.style.display='flex'; header.style.justifyContent='space-between'; header.style.alignItems='center'; const hTitle=document.createElement('div'); hTitle.textContent='Preview'; hTitle.style.fontWeight='600'; const hClose=document.createElement('button'); hClose.className='btn small'; hClose.textContent='×'; hClose.title='Close preview'; hClose.onclick=()=> preview.classList.add('hidden'); header.append(hTitle,hClose); const body=document.createElement('div'); body.style.whiteSpace='pre-wrap'; body.textContent=String(text||''); preview.textContent=''; preview.append(header,body); const actions=document.createElement('div'); actions.style.marginTop='8px'; actions.style.display='flex'; actions.style.gap='8px'; const bReplace=document.createElement('button'); bReplace.className='btn'; bReplace.textContent='Replace selection'; bReplace.onclick=()=> onReplace && onReplace(); const bAdd=document.createElement('button'); bAdd.className='btn'; bAdd.textContent='Add as note'; bAdd.onclick=()=> onAddNote && onAddNote(); actions.append(bReplace,bAdd); preview.appendChild(actions); preview.classList.remove('hidden'); }

btnSimplifyTop.onclick=async()=>{
  await runBusy('rewrite', async()=>{
    try{
      const raw = (lastSelection || workspace.textContent || '').trim();
      if(!raw){ return; }

      if(!aiCaps.languageModel){
        const out = 'Rewrites not available';
        return showInlinePreview(out,{
          onReplace:()=>{ if(lastSelection) replaceSelection(out); else workspace.textContent=out; },
          onAddNote:()=> addSelectionToNotes(out)
        });
      }

      const prompt = `Paraphrase the text three different ways as distinct, clear, natural English sentences or short paragraphs. Do not add commentary, bullet points, or headings. Return exactly three versions separated by a line with three dashes (---).\n\nText:\n${raw}`;
      const resp = await rewrite(prompt, { outputLanguage: 'en' });
      const parts = String(resp||'').split(/\n\s*---\s*\n/).filter(s=>s && s.trim());
      const cleaned = parts.slice(0,3).map(s=>String(s).replace(/^(?:\s*[\-*\d\.]+\s*)/, '').trim());
      const previewText = cleaned.join('\n\n---\n\n');
      const first = cleaned[0] || String(resp||'').trim();

      showInlinePreview(previewText,{
        onReplace:()=>{ if(lastSelection) replaceSelection(first); else workspace.textContent=first; },
        onAddNote:()=> addSelectionToNotes(first)
      });
    }catch{
      const out = 'Rewrites not available';
      showInlinePreview(out,{ onReplace:()=>{ if(lastSelection) replaceSelection(out); else workspace.textContent=out; }, onAddNote:()=> addSelectionToNotes(out) });
    }
  });
};
// New: Summarize into concise bullet points
btnSummarizeTop.onclick = async () => {
  await runBusy('summarize', async()=>{
    try {
      const raw = (lastSelection || workspace.textContent || '').trim();
      if (!raw) return;

      let out = '';

      if (aiCaps.summarizer && aiCaps.languageModel) {
        const summary = await summarize(raw);
        const prompt = `Turn this into 5-7 concise bullet points (complete sentences).\n`+
          `- Start each line with • and a space\n`+
          `- No headings, no preamble, no extra text\n\n`+
          `Text:\n${summary}`;
        out = await rewrite(prompt, { outputLanguage: 'en' });
      } else if (aiCaps.languageModel) {
        const prompt = `Extract the most important points from the text. Return 5-7 bullet points starting with • . No headings or commentary.\n\nText:\n${raw}`;
        out = await rewrite(prompt, { outputLanguage: 'en' });
      } else if (aiCaps.summarizer) {
        out = await summarize(raw);
      } else {
        out = 'Summary not available';
      }

      out = String(out || '');
      showInlinePreview(out, {
        onReplace: () => { if (lastSelection) replaceSelection(out); else workspace.textContent = out; },
        onAddNote: () => addSelectionToNotes(out)
      });
    } catch {
      const out = 'Summary not available';
      showInlinePreview(out, { onReplace: () => { if (lastSelection) replaceSelection(out); else workspace.textContent = out; }, onAddNote: () => addSelectionToNotes(out) });
    }
  });
};
btnTranslateTop.onclick=async()=>{ await runBusy('translate', async()=>{ const text=lastSelection||workspace.textContent||''; const out=await translate(text,{target: toolbarTarget.value}); showInlinePreview(out,{ onReplace:()=>{ if(lastSelection) replaceSelection(out); else workspace.textContent=out; }, onAddNote:()=> addSelectionToNotes(out) }); }); };
// Generate prose from selected notes using current Academic Mode
btnWrite && (btnWrite.onclick = async () => {
  await runBusy('write', async()=>{
    const selIds = Array.from(selectedNoteIds);
    if (selIds.length === 0) { notify('Select notes to write from'); return; }
    const notes = loadNotes().filter(n => selectedNoteIds.has(n.id));
    const notesText = notes.map(n => {
      const title = (n.title && String(n.title).trim()) ? `Title: ${n.title}\n` : '';
      return `${title}${String(n.text||'')}`;
    }).join('\n\n---\n\n');
    const modeSel = document.getElementById('mode-select');
    const modeKey = (modeSel && modeSel.value) || 'essay';
    const outLang = (toolbarTarget && toolbarTarget.value) || 'en';
    // Topic priority: user input > derived from selected notes
    const topic = (()=>{
      try{
        const t = inputTopic && String(inputTopic.value||'').trim();
        if (t) return t;
      }catch{}
      try{
        const titleHint = notes.map(n=>String(n.title||'').trim()).filter(Boolean)[0];
        if (titleHint) return titleHint.slice(0,120);
        const firstNote = (notes[0] && String(notes[0].text||'')) || '';
        if (firstNote){
          const sent = firstNote.split(/(?<=[.!?])\s+/)[0] || firstNote.slice(0,120);
          return sent.slice(0,120);
        }
      }catch{}
      return 'Synthesis from selected notes';
    })();
    const guardedTopic = `${topic} — Use only the provided notes as source material. Avoid meta-discussion or tool descriptions.`.slice(0,280);
    const out = await writeFromNotes(notesText, modeKey, guardedTopic, { outputLanguage: outLang });
    const text = String(out||'');
    showInlinePreview(text, {
      onReplace: ()=>{ if(lastSelection) replaceSelection(text); else workspace.textContent = text; },
      onAddNote: ()=> addSelectionToNotes(text)
    });
  });
});
// Legacy merge handler removed in favor of selection-based merging wired in initTabs()
btnExport.onclick=()=>{ const notes=loadNotes(); const text=notes.map(n=>`${n.text}\n\n— ${n.title||''} ${n.url||''}`).join('\n\n---\n\n'); const blob=new Blob([text],{type:'text/plain'}); const a=document.createElement('a'); a.download='clarity-notes.txt'; a.href=URL.createObjectURL(blob); a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),500); };

try{ if(btnRecord){ btnRecord.disabled = true; btnRecord.title = 'Coming soon'; btnRecord.style.opacity='0.5'; } }catch{}

function replaceSelection(replacement){ const sel=window.getSelection(); if(!sel||sel.rangeCount===0) return; const r=sel.getRangeAt(0); r.deleteContents(); r.insertNode(document.createTextNode(replacement)); }
function notify(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.remove('hidden'); setTimeout(()=>t.classList.add('hidden'), 1800); }

document.getElementById('fa-add').onclick=()=>{ if(!lastSelection) return; addSelectionToNotes(lastSelection); notify('Added to notes'); };
document.getElementById('fa-simplify').onclick=async()=>{ if(!lastSelection) return; const out= aiCaps.summarizer? await summarize(lastSelection): await rewrite(lastSelection,{outputLanguage:'en'}); showInlinePreview(out,{ onReplace:()=>replaceSelection(out), onAddNote:()=>addSelectionToNotes(out) }); };
document.getElementById('fa-translate').onclick=async()=>{ if(!lastSelection) return; const out=await translate(lastSelection,{target: toolbarTarget.value}); showInlinePreview(out,{ onReplace:()=>replaceSelection(out), onAddNote:()=>addSelectionToNotes(out) }); };

function renderAll(){ renderNotes(); renderIngest(); if(currentSource) loadIntoWorkspace(currentSource); }
importFromHash(); importFromSession(); setupPostMessageImport(); renderAll(); initTabs(); probeAI();

// Relabel ingest buttons at runtime to avoid confusion with Translate
// Audio: 'P' (Transcribe) / 'Open' after; PDF/DOCX: 'Process'
function __clarity_fixIngestLabels(){
  try{
    const rows = document.querySelectorAll('#right-ingest .ingest-row');
    rows.forEach(row => {
      const btns = row.querySelectorAll('button');
      btns.forEach(btn => {
        if (btn.textContent === 'T' && btn.title === 'Process') {
          btn.textContent = 'Process';
          btn.title = 'Extract text';
        }
      });
    });
  }catch{}
}
// Ensure the ingest drop zone sits at the bottom of the right sidebar
function __clarity_placeIngestBottom(){
  try{
    const panel = document.getElementById('right-ingest');
    if(!panel) return;
    const cont = panel.firstElementChild;
    if(!cont) return;
    cont.classList.add('ingest-root');
    const listEl = cont.querySelector('.ingest-list');
    const dropEl = cont.querySelector('.ingest');
    if(listEl && dropEl){
      // Reorder so list comes first and drop zone last
      if(listEl.nextElementSibling !== dropEl){
        cont.insertBefore(listEl, cont.firstChild);
        cont.appendChild(dropEl);
      }
    }
  }catch{}
}
try{
  const __origRenderIngest = renderIngest;
  renderIngest = function(){ __origRenderIngest(); __clarity_fixIngestLabels(); __clarity_placeIngestBottom(); };
  // Apply once immediately in case ingest is already rendered
  __clarity_fixIngestLabels();
  __clarity_placeIngestBottom();
}catch{}

