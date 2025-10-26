import React, { useMemo, useState } from 'react';
import styles from './BubbleCard.module.css';
import { simplify, translate, detectLanguage, AIUnavailableError } from '../lib/aiClient.js';
import { useToast } from './Toast.jsx';

export default function BubbleCard({ bubble, targetLang, onUpdate, onRemove }) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();

  const onToggle = () => setExpanded((v) => !v);

  const actions = useMemo(() => ({
    async simplify() {
      setExpanded(true);
      setLoading(true);
      try {
        const result = await simplify(bubble.text);
        onUpdate(bubble.id, { simplified: String(result || '').trim() });
      } catch (e) {
        if (e instanceof AIUnavailableError) {
          toast.push(e.message, 'error');
        } else {
          toast.push('Failed to simplify', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    async translate() {
      setExpanded(true);
      setLoading(true);
      try {
        const lang = await detectLanguage(bubble.text);
        const result = await translate(bubble.text, targetLang);
        onUpdate(bubble.id, { lang, translation: String(result || '').trim() });
      } catch (e) {
        if (e instanceof AIUnavailableError) {
          toast.push(e.message, 'error');
        } else {
          toast.push('Failed to translate', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    cite() {
      try {
        const cite = `${bubble.title} — ${bubble.url}`;
        navigator.clipboard?.writeText?.(cite);
        toast.push('Copied citation (placeholder)', 'success');
      } catch {
        toast.push('Copied citation (placeholder)', 'success');
      }
    },
    async remove() {
      setDeleting(true);
      setTimeout(() => onRemove(bubble.id), 200);
    },
    makeSimplified() {
      if (!bubble.simplified) return;
      onUpdate(bubble.id, { text: bubble.simplified, simplified: undefined });
    },
    makeTranslated() {
      if (!bubble.translation) return;
      onUpdate(bubble.id, { text: bubble.translation, translation: undefined });
    },
  }), [bubble, onUpdate, onRemove, targetLang, toast]);

  return (
    <div className={`${styles.card} ${deleting ? styles.deleting : ''}`}>
      <div className={styles.body} onClick={onToggle} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onToggle(); }}
        aria-expanded={expanded}
      >
        <div className={`${styles.text} ${expanded ? styles.expanded : styles.collapsed}`}>
          {bubble.text}
        </div>
        {expanded && (
          <div className={styles.meta}>
            <div className={styles.row}><span className={styles.label}>Source:</span> <a href={bubble.url} target="_blank" rel="noreferrer">{bubble.title}</a></div>
            {bubble.lang && <div className={styles.row}><span className={styles.label}>Detected:</span> {bubble.lang}</div>}
          </div>
        )}
      </div>

      {expanded && (
        <div className={styles.previewWrap}>
          {loading && <div className={styles.spinner} aria-label="Loading" />}

          {bubble.simplified && (
            <div className={styles.previewBlock}>
              <div className={styles.previewHeader}>Simplified</div>
              <div className={styles.previewText}>{bubble.simplified}</div>
              <div className={styles.previewActions}>
                <button onClick={actions.makeSimplified} className={styles.primaryBtn}>
                  Make this the note
                </button>
              </div>
            </div>
          )}

          {bubble.translation && (
            <div className={styles.previewBlock}>
              <div className={styles.previewHeader}>Translated</div>
              <div className={styles.previewText}>{bubble.translation}</div>
              <div className={styles.previewActions}>
                <button onClick={actions.makeTranslated} className={styles.primaryBtn}>
                  Make this the note
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className={styles.footer}>
        <button className={styles.iconBtn} onClick={actions.simplify} title="Simplify" aria-label="Simplify">S</button>
        <button className={styles.iconBtn} onClick={actions.translate} title="Translate" aria-label="Translate">T</button>
        <button className={styles.iconBtn} onClick={actions.cite} title="Cite" aria-label="Cite">C</button>
        <button className={styles.iconBtn} onClick={actions.remove} title="Delete" aria-label="Delete">X</button>
      </div>
    </div>
  );
}

