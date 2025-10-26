import React from 'react';
import styles from './LanguagePicker.module.css';

export default function LanguagePicker({ value, onChange }) {
  return (
    <div className={styles.wrap}>
      <label className={styles.label} htmlFor="lang-picker">Target language</label>
      <select
        id="lang-picker"
        className={styles.select}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="en">English (en)</option>
        <option value="es">Spanish (es)</option>
        <option value="de">German (de)</option>
      </select>
    </div>
  );
}

