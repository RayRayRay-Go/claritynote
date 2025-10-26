export const aiCaps = {
  translator: ('Translator' in self),
  summarizer: ('Summarizer' in self),
  languageModel: ('LanguageModel' in self),
};

export function showMockToast(){ try{ const t=document.getElementById('toast'); if(!t) return; t.textContent='Built-in AI not available; using mock.'; t.classList.remove('hidden'); setTimeout(()=>t.classList.add('hidden'),1500);}catch{} }

function mockRewrite(text){ showMockToast(); return Promise.resolve('[mock simplified]\n'+text); }
function mockTranslate(text, target){ showMockToast(); return Promise.resolve(`[mock ${target}]\n`+text); }
function mockSummarize(text){ showMockToast(); return Promise.resolve('[mock summary]\n'+String(text||'').slice(0,200)); }
function mockTranscribe(_blob){ showMockToast(); console.log('[ClarityNote] Falling back to mock transcription.'); return Promise.resolve('[mock transcript]\n(60s audio limit)'); }

export async function rewrite(text,{outputLanguage='en'}={}){
  if('LanguageModel' in self){ const m=await LanguageModel.create(); return m.prompt(text,{outputLanguage}); }
  const a = (window.ai||navigator.ai);
  if(a?.languageModel?.create){ const m=await a.languageModel.create({}); return m.prompt(text,{outputLanguage}); }
  return mockRewrite(text);
}

export async function summarize(text){
  if('Summarizer' in self){ const s=await Summarizer.create(); return s.summarize(text); }
  return mockSummarize(text);
}

// Phase 3: Academic Modes
export const ACADEMIC_MODES = {
  essay: { name:'Essay', sections:['Introduction','Body','Conclusion'], tone:'formal, objective, concise', constraints:['clear thesis in the introduction','topic sentences per paragraph','no first-person unless reflective','no fabricated citations; use [Author, Year] placeholders'] },
  research_paper: { name:'Research paper', sections:['Abstract','Introduction','Methods','Results','Discussion','References'], tone:'scholarly, precise', constraints:['IMRaD order','report methods/results without interpretation in Results','no invented data; use placeholders','citations as [Author, Year]'] },
  dissertation: { name:'Dissertation/Thesis', sections:['Abstract','Acknowledgements','Introduction','Literature Review','Methodology','Results','Discussion','Conclusion','References','Appendices'], tone:'scholarly, exhaustive', constraints:['state research questions and contributions','methodological rigor','no fabricated sources; use [Author, Year]'] },
  lab_report: { name:'Lab report', sections:['Title','Abstract','Introduction','Materials and Methods','Results','Discussion','Conclusion','References'], tone:'technical, concise', constraints:['past tense for completed procedures','separate observations from interpretation','units and controls explicit'] },
  literature_review: { name:'Literature review', sections:['Introduction','Thematic/Chronological Synthesis','Gaps and Debates','Conclusion','References'], tone:'critical, synthetic', constraints:['compare/contrast studies, not list them','identify gaps and consensus','citations as [Author, Year]'] },
  research_proposal: { name:'Research proposal', sections:['Title','Background','Objectives/Research Questions','Methodology','Expected Outcomes','Timeline','Budget (optional)','References'], tone:'persuasive, clear', constraints:['justify feasibility and significance','operationalize variables/methods','no results claimed'] },
  annotated_bibliography: { name:'Annotated bibliography', sections:['Entries'], tone:'neutral, evaluative', constraints:['each entry: citation placeholder + summary + evaluation','consistent format'] },
  case_study: { name:'Case study', sections:['Introduction','Case Description','Analysis','Implications','Conclusion','References'], tone:'analytical, evidence-based', constraints:['context and boundaries of the case','link evidence to framework','avoid over-generalization'] },
  technical_report: { name:'Technical report', sections:['Executive Summary','Introduction','Method/Design','Results/Performance','Discussion','Recommendations','Appendices','References'], tone:'precise, actionable', constraints:['tables/fig placeholders where relevant','separate findings from recommendations','assumptions explicit'] },
  book_report: { name:'Book report', sections:['Bibliographic Info','Summary','Themes/Analysis','Evaluation/Critique','Conclusion'], tone:'clear, balanced', constraints:['separate summary from critique','mark spoilers','quote placeholders only'] },
  presentation: {
    name: 'Presentation',
    sections: [
      'Title','Agenda','Problem / Context','Key Insight / Thesis',
      'Point 1','Point 2','Point 3','Evidence / Data','Implications',
      'Recommendations','Call to Action','Q&A','References'
    ],
    tone: 'concise, slide-friendly, persuasive',
    constraints: [
      'Max 12–14 slides',
      'Each slide: ≤3 bullets, ≤12 words per bullet',
      'Use plain phrases, not paragraphs',
      'Data as placeholders: [Figure: …] [Chart: …]',
      'Citations as [Author, Year] or [Source: …]',
      'Optional speaker notes: ≤40 words per slide'
    ]
  },
};

function buildOutlinePrompt(modeKey, topic, sourceText=''){
  const m=ACADEMIC_MODES[modeKey];
  const base = `You are an academic writing assistant. Produce a JSON outline for a "${m.name}" on: "${topic}".
Sections (in order): ${m.sections.join(' | ')}.
Tone: ${m.tone}.
Constraints: ${m.constraints.join('; ')}.
If source text is provided, align with it without inventing facts. Use citation placeholders [Author, Year].
`.trim();
  if (modeKey === 'presentation' || m.name === 'Presentation') {
    return `${base}
Return JSON:
{
  "title": "...",
  "slides": [
    { "heading": "...", "bullets": ["...","..."], "notes": "..." }
  ]
}
Source text (optional):
"""${sourceText}"""`.trim();
  }
  return `${base}
Return strictly:
{
  "title": "...",
  "sections": [
    {"heading":"${m.sections[0]}", "bullets":["..."]}
  ]
}
Source text (optional):
"""${sourceText}"""`.trim();
}
function buildExpandPrompt(modeKey, jsonOutline, sourceText=''){
  const m=ACADEMIC_MODES[modeKey];
  if (modeKey === 'presentation' || m.name === 'Presentation') {
    return `Expand the following JSON outline into a ${m.name}.
Maintain slide order and constraints: ${m.constraints.join('; ')}.
Tone: ${m.tone}.
Do not fabricate citations; use [Author, Year] or [Source: …] placeholders.
Return markdown where each slide is:
### Slide: <heading>
- bullet 1
- bullet 2
- bullet 3
> Notes: (optional, ≤40 words)

Outline:
${jsonOutline}

Source text (optional):
"""${sourceText}"""`.trim();
  }
  return `Expand the following JSON outline into a ${m.name}.
Maintain section order: ${m.sections.join(' | ')}.
Tone: ${m.tone}. Constraints: ${m.constraints.join('; ')}.
Do not fabricate citations; use [Author, Year] placeholders.
Return markdown with clear section headings (## ${m.sections[0]} ...).

Outline:
${jsonOutline}

Source text (optional):
"""${sourceText}"""`.trim();
}

export async function rewriteAsMode(text, modeKey, { outputLanguage='en' } = {}){
  try{
    const a=(window.ai||navigator.ai);
    if(a?.languageModel?.create){
      const m=await a.languageModel.create({});
      const outline=await m.prompt(buildOutlinePrompt(modeKey,'Rewrite the provided text',text),{outputLanguage});
      const expanded=await m.prompt(buildExpandPrompt(modeKey,outline,text),{outputLanguage});
      return expanded;
    }
    if('LanguageModel' in self){
      const m=await LanguageModel.create();
      const outline=await m.prompt(buildOutlinePrompt(modeKey,'Rewrite the provided text',text),{outputLanguage});
      const expanded=await m.prompt(buildExpandPrompt(modeKey,outline,text),{outputLanguage});
      return expanded;
    }
  }catch{}
  // Mock fallback
  return mockRewrite(`[${ACADEMIC_MODES[modeKey]?.name||modeKey}]\n${text}`);
}

export async function writeFromNotes(notesText, modeKey, topic, { outputLanguage='en' } = {}){
  try{
    const a=(window.ai||navigator.ai);
    if(a?.languageModel?.create){
      const m=await a.languageModel.create({});
      const outline=await m.prompt(buildOutlinePrompt(modeKey,topic,notesText),{outputLanguage});
      const expanded=await m.prompt(buildExpandPrompt(modeKey,outline,notesText),{outputLanguage});
      return expanded;
    }
    if('LanguageModel' in self){
      const m=await LanguageModel.create();
      const outline=await m.prompt(buildOutlinePrompt(modeKey,topic,notesText),{outputLanguage});
      const expanded=await m.prompt(buildExpandPrompt(modeKey,outline,notesText),{outputLanguage});
      return expanded;
    }
  }catch{}
  return mockRewrite(`[${ACADEMIC_MODES[modeKey]?.name||modeKey}]\n${notesText}`);
}

export async function translate(text,{source='auto',target='en'}={}){
  const known=new Set(['en','es','fr','de','ja','zh','ru','it','pt','ar','hi','ko','tr','nl','sv','no','fi','da','pl','cs','ro','hu','uk','id','ms','vi','th','el','he','bg','sk','sl','lt','lv','et','sr','hr','bn','ur','fa','ta','te','kn','ml','mr','pa','fil']);
  const norm=(c)=>{ try{ if(!c) return null; const m=String(c).trim(); const rx=/^([a-zA-Z]{2})(?:[-_][A-Za-z0-9]{2,8})?$/; const hit=m.match(rx); if(!hit) return null; const base=hit[1].toLowerCase(); if(!known.has(base)) return null; return hit[0].replace('_','-').toLowerCase(); }catch{ return null; } };
  async function detectSource(s){ try{ if('LanguageDetector' in self){ const d=await LanguageDetector.create(); const r=await d.detect(s); const v=(typeof r==='string')?r:(r&&(r.language||r.detectedLanguage||r.languageCode)); const out=norm(v); if(out) return out; } }catch{} try{ if('LanguageModel' in self){ const m=await LanguageModel.create(); const resp=await m.prompt(`Return only the 2-letter ISO 639-1 language code (e.g., en, es). If unknown, return 'und'.\n\n${s}`,{outputLanguage:'en'}); const out=norm(resp); if(out) return out; } }catch{} try{ if(/^[\x00-\x7F\s]+$/.test(s)) return 'en'; }catch{} return 'es'; }
  const targetLanguage=norm(target)||'en';
  let sourceLanguage=(source&&source!=='auto')?norm(source):null; if(!sourceLanguage) sourceLanguage=await detectSource(String(text||'').slice(0,4000)); if(sourceLanguage===targetLanguage) return String(text||'');
  if('Translator' in self){ try{ const translator=await Translator.create({ sourceLanguage, targetLanguage, monitor(m){ try{ m.addEventListener('downloadprogress',e=>console.log('translator',Math.round((e?.loaded||0)*100))); }catch{} } }); return await translator.translate(text); }catch(e){ console.warn('[ClarityNote] translate via Translator failed, falling back',e); } }
  const a=(window.ai||navigator.ai); try{ if(a?.languageModel?.create){ const m=await a.languageModel.create({}); return await m.prompt(`Translate the following text into ${targetLanguage}:\n\n${text}`,{outputLanguage:targetLanguage}); } }catch{}
  return mockTranslate(text,targetLanguage);
}
// Audio transcription and bridging are handled directly in page via audioTranscribe.js now.
async function toWav16kMono(input){
  console.log('[ClarityNote] toWav16kMono: Attempting conversion for blob type:', input.type);
  try{
    const arrayBuf=await input.arrayBuffer();
    const decodeCtx=new (window.AudioContext||window.webkitAudioContext)();
    const decoded=await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    const duration=Math.min(decoded.duration,120);
    const offline=new (window.OfflineAudioContext||window.webkitOfflineAudioContext)(1,Math.ceil(16000*duration),16000);
    const src=offline.createBufferSource();
    let mono=decoded;
    if(decoded.numberOfChannels>1){
      const ch0=decoded.getChannelData(0), ch1=decoded.getChannelData(1);
      const len=Math.min(ch0.length,ch1.length);
      mono=offline.createBuffer(1,len,decoded.sampleRate);
      const out=mono.getChannelData(0);
      for(let i=0;i<len;i++) out[i]=(ch0[i]+ch1[i])*0.5;
    }
    src.buffer=mono;
    src.connect(offline.destination);
    src.start(0);
    const rendered=await offline.startRendering();
    decodeCtx.close?.();
    const wav=encodeWavPCM(rendered.getChannelData(0),16000);
    console.log('[ClarityNote] toWav16kMono: Conversion successful.');
    return new Blob([wav],{type:'audio/wav'});
  }catch(e){
    console.error('[ClarityNote] toWav16kMono: Conversion failed:', e);
    throw e; // Re-throw to ensure transcribeAudio catches it explicitly
  }
}
function encodeWavPCM(samples,sr){ const bps=2, ba=1*bps; const buffer=new ArrayBuffer(44+samples.length*bps); const v=new DataView(buffer); let o=0; const ws=s=>{ for(let i=0;i<s.length;i++) v.setUint8(o++,s.charCodeAt(i)); }; const u32=x=>{ v.setUint32(o,x,true); o+=4; }; const u16=x=>{ v.setUint16(o,x,true); o+=2; }; ws('RIFF'); u32(36+samples.length*bps); ws('WAVE'); ws('fmt '); u32(16); u16(1); u16(1); u32(sr); u32(sr*ba); u16(ba); u16(8*bps); ws('data'); u32(samples.length*bps); for(let i=0;i<samples.length;i++){ let s=Math.max(-1,Math.min(1,samples[i])); v.setInt16(o, s<0 ? s*0x8000 : s*0x7FFF, true); o+=2; } return buffer; }
