import React from 'react';
import BubbleCard from './BubbleCard.jsx';
import styles from './BubbleList.module.css';

export default function BubbleList({ list, targetLang, onUpdate, onRemove }) {
  return (
    <div className={styles.list}>
      {list.map((b) => (
        <BubbleCard
          key={b.id}
          bubble={b}
          targetLang={targetLang}
          onUpdate={onUpdate}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

