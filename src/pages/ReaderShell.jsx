import React, { useCallback, useMemo, useState } from 'react';
import Sidebar from '../components/Sidebar.jsx';
import FloatingAddButton from '../components/FloatingAddButton.jsx';
import { useSelectionWatcher } from '../hooks/useSelectionWatcher.js';
import { useBubbles } from '../hooks/useBubbles.js';
import styles from './ReaderShell.module.css';
import { useToast } from '../components/Toast.jsx';

export default function ReaderShell() {
  const [isOpen, setIsOpen] = useState(true);
  const [targetLang, setTargetLang] = useState('en');
  const { list, add, update, remove } = useBubbles();
  const toast = useToast();

  const { selectionText, rect, visible, clearSelection } = useSelectionWatcher(isOpen);

  const onAdd = useCallback(() => {
    if (!selectionText) return;
    add({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      title: document.title,
      url: location.href,
      text: selectionText,
    });
    clearSelection();
    toast.push('Added to notes', 'success');
  }, [selectionText, add, clearSelection, toast]);

  const toggleOpen = useCallback(() => setIsOpen((v) => !v), []);

  const sidebarProps = useMemo(() => ({
    isOpen,
    onToggle: toggleOpen,
    targetLang,
    setTargetLang,
    list,
    update,
    remove,
  }), [isOpen, toggleOpen, targetLang, list, update, remove]);

  return (
    <div className={styles.shell}>
      <main className={styles.reader}>
        <article className={styles.content}>
          <h1>Sample Reading Content</h1>
          <p>
            Select any text on this page to add it to your notes. The floating
            “+ Add to notes” button will appear near your selection when the sidebar is open.
          </p>
          <p>
            This is placeholder content for demonstration. You can simplify or translate saved
            notes using Chrome on-device AI APIs (Gemini Nano) if available.
          </p>
          <p>
            The sidebar on the right is resizable and stores your notes locally. Refresh to confirm
            persistence.
          </p>
        </article>
      </main>

      <Sidebar {...sidebarProps} />

      {!isOpen && (
        <button
          className={styles.openHandle}
          aria-label="Open ClarityNote sidebar"
          title="Open notes"
          onClick={toggleOpen}
        >
          Notes
        </button>
      )}

      {visible && rect && (
        <FloatingAddButton rect={rect} onClick={onAdd} />
      )}
    </div>
  );
}
