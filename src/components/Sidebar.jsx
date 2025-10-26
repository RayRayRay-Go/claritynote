import React, { useEffect, useMemo, useRef, useState } from 'react';
import Header from './Header.jsx';
import LanguagePicker from './LanguagePicker.jsx';
import BubbleList from './BubbleList.jsx';
import styles from './Sidebar.module.css';
import { useToast } from './Toast.jsx';

const MAX_VW = 33; // 33vw

export default function Sidebar({ isOpen, onToggle, targetLang, setTargetLang, list, update, remove }) {
  const [widthPx, setWidthPx] = useState(() => Math.min(340, Math.floor(window.innerWidth * (MAX_VW / 100))));
  const ref = useRef(null);
  const toast = useToast();

  useEffect(() => {
    const onResize = () => {
      const maxPx = Math.floor(window.innerWidth * (MAX_VW / 100));
      setWidthPx((w) => Math.min(w, maxPx));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onDrag = (e) => {
    const startX = e.clientX;
    const startWidth = widthPx;
    const maxPx = Math.floor(window.innerWidth * (MAX_VW / 100));
    const onMove = (ev) => {
      const delta = startX - ev.clientX;
      const next = Math.min(maxPx, Math.max(220, startWidth + delta));
      setWidthPx(next);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const style = useMemo(() => ({ width: isOpen ? `${widthPx}px` : '0px' }), [isOpen, widthPx]);

  const openFull = () => window.open('https://claritynote.app', '_blank');

  useEffect(() => {
    // one-time advisory if AI unavailable will be handled on demand per action.
    // Keep sidebar focused on UI only.
  }, []);

  return (
    <aside ref={ref} className={`${styles.sidebar} ${isOpen ? styles.open : styles.closed}`} style={style}>
      <div className={styles.inner}>
        <button
          className={styles.closeSide}
          aria-label="Close notes"
          title="Close notes"
          onClick={onToggle}
        >
          ×
        </button>
        <Header onOpenFull={openFull} />
        <LanguagePicker value={targetLang} onChange={setTargetLang} />
        <div className={styles.listWrap}>
          <BubbleList list={list} targetLang={targetLang} onUpdate={update} onRemove={remove} />
        </div>
        <footer className={styles.footer}>Local AI: Chrome built-in (Gemini Nano)</footer>
        <div className={styles.drag} onMouseDown={onDrag} role="separator" aria-orientation="vertical" title="Resize" />
      </div>
    </aside>
  );
}
