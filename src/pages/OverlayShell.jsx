import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Sidebar from '../components/Sidebar.jsx';
import FloatingAddButton from '../components/FloatingAddButton.jsx';
import { useSelectionWatcher } from '../hooks/useSelectionWatcher.js';
import { useBubbles } from '../hooks/useBubbles.js';
import { ToastProvider, useToast } from '../components/Toast.jsx';
import './overlay.css';

function OverlayInner() {
  const [isOpen, setIsOpen] = useState(true);
  const [targetLang, setTargetLang] = useState('en');
  const { list, add, update, remove } = useBubbles();
  // Always show the Add button to make extension visible even when sidebar is closed
  const { selectionText, rect, visible, clearSelection } = useSelectionWatcher(true);
  const toast = useToast();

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
  useEffect(() => {
    const onToggle = () => setIsOpen((v) => !v);
    window.addEventListener('claritynote-toggle', onToggle);
    return () => window.removeEventListener('claritynote-toggle', onToggle);
  }, []);

  // Notify fallback about sidebar open state
  useEffect(() => {
    try { window.dispatchEvent(new CustomEvent('claritynote-sidebar-open', { detail: isOpen })); } catch {}
  }, [isOpen]);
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
    <div className="clarity-overlay-root">
      <Sidebar {...sidebarProps} />
      {!isOpen && (
        <button
          className="clarity-open-handle"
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

export default function OverlayShell() {
  // Notify that React overlay is mounted
  useEffect(() => {
    try { window.dispatchEvent(new CustomEvent('claritynote-react-mounted')); } catch {}
  }, []);

  return (
    <ToastProvider>
      <OverlayInner />
    </ToastProvider>
  );
}

// Helper to mount the overlay without the content script needing React imports
export function mountOverlay(container) {
  try {
    const root = createRoot(container);
    root.render(<OverlayShell />);
  } catch (e) {
    // swallow; content script will continue fallback
  }
}
