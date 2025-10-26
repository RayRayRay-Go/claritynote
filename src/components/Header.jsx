import React from 'react';
import styles from './Header.module.css';

export default function Header({ onOpenFull }) {
  return (
    <header className={styles.header}>
      <div className={styles.title}>ClarityNote</div>
      <div className={styles.actions}>
        <button
          className={styles.fullBtn}
          onClick={onOpenFull}
          aria-label="Open Full Edit Mode"
          title="Full Edit Mode"
        >
          Full Edit Mode
        </button>
      </div>
    </header>
  );
}

