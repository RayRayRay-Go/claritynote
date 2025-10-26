import { useCallback, useEffect, useMemo, useState } from 'react';
import { load, save } from '../lib/storage.js';

export function useBubbles() {
  const [list, setList] = useState(() => {
    const initial = load();
    // ensure newest first
    return initial.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  });

  useEffect(() => {
    save(list);
  }, [list]);

  const add = useCallback((bubble) => {
    setList((prev) => [bubble, ...prev]);
  }, []);

  const update = useCallback((id, patch) => {
    setList((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }, []);

  const remove = useCallback((id) => {
    setList((prev) => prev.filter((b) => b.id !== id));
  }, []);

  return useMemo(() => ({ list, add, update, remove }), [list, add, update, remove]);
}

