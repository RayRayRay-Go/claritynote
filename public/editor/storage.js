const NOTES_KEY = 'clarity_bubbles_v1';
const SOURCES_KEY = 'clarity_sources_v1';

export function loadNotes(){ try { return JSON.parse(localStorage.getItem(NOTES_KEY)||'[]'); } catch { return []; } }
export function saveNotes(list){ try { localStorage.setItem(NOTES_KEY, JSON.stringify(list)); } catch {} }
export function addNote(note){ const list = loadNotes(); list.unshift(note); saveNotes(list); return list; }
export function removeNote(id){ const list = loadNotes().filter(n=>n.id!==id); saveNotes(list); return list; }

export function loadSources(){ try { return JSON.parse(localStorage.getItem(SOURCES_KEY)||'[]'); } catch { return []; } }
export function saveSources(list){ try { localStorage.setItem(SOURCES_KEY, JSON.stringify(list)); } catch {} }
export function addSource(src){ const list = loadSources(); list.unshift(src); saveSources(list); return list; }

export function uid(){ return 'id_'+Math.random().toString(36).slice(2); }

