import React from 'react';
import styles from './FloatingAddButton.module.css';

export default function FloatingAddButton({ rect, onClick }) {
  const style = {
    top: `${rect.top}px`,
    left: `${rect.left}px`,
  };
  return (
    <button
      className={styles.addBtn}
      style={style}
      onClick={onClick}
      aria-label="Add selection to notes"
    >
      + Add to notes
    </button>
  );
}

