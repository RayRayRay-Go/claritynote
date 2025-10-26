import { useCallback, useEffect, useRef, useState } from 'react';

export function useSelectionWatcher(isSidebarOpen) {
  const [rect, setRect] = useState(null);
  const [selectionText, setSelectionText] = useState('');
  const [visible, setVisible] = useState(false);
  const lastTextRef = useRef('');

  const compute = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      setVisible(false);
      setRect(null);
      setSelectionText('');
      lastTextRef.current = '';
      return;
    }
    const text = sel.toString();
    if (!text.trim() || !isSidebarOpen) {
      setVisible(false);
      setRect(null);
      setSelectionText('');
      lastTextRef.current = '';
      return;
    }
    try {
      const range = sel.getRangeAt(0);
      const r = range.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) {
        setVisible(false);
        setRect(null);
        setSelectionText('');
        lastTextRef.current = '';
        return;
      }
      const clamped = {
        top: Math.max(0, Math.min(window.innerHeight - 40, r.top - 8)),
        left: Math.max(0, Math.min(window.innerWidth - 160, r.left)),
      };
      setRect(clamped);
      setSelectionText(text);
      lastTextRef.current = text;
      setVisible(true);
    } catch {
      setVisible(false);
      setRect(null);
      setSelectionText('');
      lastTextRef.current = '';
    }
  }, [isSidebarOpen]);

  useEffect(() => {
    const onSelectionChange = () => compute();
    const onScroll = () => setVisible(false);
    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('mouseup', onSelectionChange);
    window.addEventListener('keyup', onSelectionChange);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('mouseup', onSelectionChange);
      window.removeEventListener('keyup', onSelectionChange);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [compute]);

  const clearSelection = useCallback(() => {
    try {
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
    } catch {}
    setVisible(false);
    setRect(null);
    setSelectionText('');
    lastTextRef.current = '';
  }, []);

  useEffect(() => {
    if (!isSidebarOpen) {
      setVisible(false);
    } else if (lastTextRef.current) {
      // recompute when sidebar opens again
      compute();
    }
  }, [isSidebarOpen, compute]);

  return { rect, selectionText, visible, clearSelection };
}
