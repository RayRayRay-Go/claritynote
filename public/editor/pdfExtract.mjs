/** PDF text extractor.
 * Prefers local vendor pdf.js (fully offline). If missing, falls back to CDN.
 * To stay fully offline, copy pdf.js ESM files to public/editor/vendor/pdfjs/ (see README).
 */

function fail(msg){ const e=new Error(msg); e.code='pdfjs-not-available'; throw e; }

async function loadPdfJs(){
  // 1) Local vendor (offline)
  try { return await import('/editor/vendor/pdfjs/pdf.mjs'); } catch {}
  // 2) CDN fallback (online dev convenience)
  try { return await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.mjs'); } catch {}
  fail('Missing pdf.js (vendor or CDN).');
}

// Heuristic layout reconstruction from pdf.js text items.
function reconstructPageText(tc){
  const items = Array.isArray(tc.items) ? tc.items : [];
  if (items.length === 0) return '';

  // Map to positioned glyph runs
  const runs = items.map(it => {
    const str = String(it.str || '');
    const tr = it.transform || it.textMatrix || [1,0,0,1,0,0];
    // pdf.js transform: [a,b,c,d,e,f], where e=tx (x), f=ty (y)
    const x = tr[4] || 0;
    const y = tr[5] || 0;
    // Font size approximation from d
    const fontSize = Math.abs(tr[3] || it.height || 0);
    return { str, x, y, fontSize, width: it.width || 0 };
  });

  // Sort top-to-bottom (y desc), then left-to-right (x asc)
  runs.sort((a,b)=> (b.y - a.y) || (a.x - b.x));

  // Estimate line height using median font size
  const sizes = runs.map(r=>r.fontSize||0).filter(Boolean).sort((a,b)=>a-b);
  const medianSize = sizes.length ? sizes[Math.floor(sizes.length/2)] : 12;
  const lineGapThreshold = Math.max(2, medianSize * 0.6); // vertical delta to start a new line

  const lines = [];
  let current = [];
  let lastY = null;
  for(const r of runs){
    if (lastY === null || Math.abs(r.y - lastY) <= lineGapThreshold){
      current.push(r);
      lastY = (lastY === null) ? r.y : (lastY*0.7 + r.y*0.3); // smooth
    } else {
      // new line
      current.sort((a,b)=>a.x-b.x);
      lines.push(current);
      current = [r];
      lastY = r.y;
    }
  }
  if (current.length) { current.sort((a,b)=>a.x-b.x); lines.push(current); }

  // Reduce to line objects with text, position and font metrics
  const lineObjs = lines.map(ln => {
    const xMin = Math.min.apply(null, ln.map(r=>r.x));
    const fAvg = ln.reduce((a,r)=>a+(r.fontSize||0),0) / Math.max(1, ln.length);
    let text = ln.map(r=>r.str).join(' ').replace(/[ \t]+/g,' ').trim();
    // Merge hyphenation at line ends like "word-" + next line "wrap" will be handled during paragraph join
    return {
      text,
      x: xMin,
      y: ln[0].y,
      f: fAvg,
      isBullet: /^\s*(?:[•·\-–]\s|\d+[\.)]\s)/.test(text)
    };
  });

  // Heuristic thresholds
  const headingSize = medianSize * 1.25;         // larger font → heading
  const paraGap = medianSize * 1.1;              // bigger vertical gap → paragraph break
  const sameLineGap = medianSize * 0.5;          // small vertical drift still same paragraph
  const indentClose = Math.max(4, medianSize*0.6); // treat similar indent as continuation

  // Build paragraphs by grouping lines
  const paragraphs = [];
  let cur = null;
  for (let i=0;i<lineObjs.length;i++){
    const L = lineObjs[i];
    const prev = cur && cur.lines[cur.lines.length-1];

    const isHeading = L.f >= headingSize && !L.isBullet && L.text.length <= 120;
    const newParagraph = (() => {
      if (!cur) return true;
      if (isHeading) return true; // headings stand alone
      const yGap = Math.abs(prev.y - L.y);
      // Bullet starts begin a new paragraph; following lines with similar indent continue same bullet item
      if (L.isBullet) return true;
      // Paragraph break if vertical gap is clearly larger than a line height
      if (yGap > paraGap) return true;
      // If indent drastically changes (e.g., list/quote) start new paragraph
      if (Math.abs(L.x - cur.baseX) > indentClose*2 && !prev.isBullet) return true;
      return false;
    })();

    if (newParagraph){
      cur && paragraphs.push(cur);
      cur = { baseX: L.x, heading: isHeading, lines: [L] };
    } else {
      cur.lines.push(L);
    }
  }
  if (cur) paragraphs.push(cur);

  // Compose plain text: join lines inside a paragraph with spaces; keep bullets on one line
  const joined = paragraphs.map(p => {
    const parts = [];
    for (let i=0;i<p.lines.length;i++){
      let t = p.lines[i].text;
      // If previous line ended with hyphen, merge without space
      if (parts.length){
        const prev = parts[parts.length-1];
        if (/[-\u2010\u2011]$/.test(prev)){
          parts[parts.length-1] = prev.replace(/[-\u2010\u2011]$/,'') + t.replace(/^\s+/, '');
          continue;
        }
      }
      // Space join inside paragraph (except bullets, which should already include bullet char)
      if (parts.length) parts.push(' ');
      parts.push(t);
    }
    return parts.join('').trim();
  });

  return joined.join('\n\n').replace(/\s+\n/g,'\n').trim();
}

export async function extractPdfText(blob){
  if (!(blob instanceof Blob)) fail('invalid-pdf-blob');
  const pdfjs = await loadPdfJs();
  const { getDocument, GlobalWorkerOptions } = pdfjs;
  try { if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = '/editor/vendor/pdfjs/pdf.worker.mjs'; } catch {}
  const data = await blob.arrayBuffer();
  const doc = await getDocument({ data }).promise;
  const out = [];
  const n = doc.numPages || 0;
  for (let i=1;i<=n;i++){
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const text = reconstructPageText(tc);
    out.push({ index: i, text });
  }
  try{ doc.cleanup?.(); doc.destroy?.(); }catch{}
  return out;
}

// Render pages using pdf.js TextLayer into HTML that preserves layout closely.
export async function extractPdfRich(blob, { scale = 1.5 } = {}){
  if (!(blob instanceof Blob)) fail('invalid-pdf-blob');
  const pdfjs = await loadPdfJs();
  const { getDocument, GlobalWorkerOptions, TextLayer, setLayerDimensions } = pdfjs;
  try { if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = '/editor/vendor/pdfjs/pdf.worker.mjs'; } catch {}
  const data = await blob.arrayBuffer();
  const doc = await getDocument({ data }).promise;
  const pages = [];
  const n = doc.numPages || 0;
  for (let i=1;i<=n;i++){
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale });
    const tc = await page.getTextContent();
    // Build a detached container and let TextLayer render into it
    const container = document.createElement('div');
    container.className = 'pdf-rich-page';
    setLayerDimensions(container, viewport);
    const textLayer = new TextLayer({ textContentSource: tc, container, viewport, textDivs: [] });
    await textLayer.render();
    const html = container.outerHTML;
    pages.push({ index: i, html, width: Math.round(viewport.width), height: Math.round(viewport.height) });
  }
  try{ doc.cleanup?.(); doc.destroy?.(); }catch{}
  return pages;
}
