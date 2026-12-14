'use client';

import { useEffect, useState } from 'react';

type Theme = 'dark' | 'light';

export function useTheme() {
  const [theme, setTheme] = useState<Theme>('dark');

  useEffect(() => {
    const saved = localStorage.getItem('upfiy_theme') as Theme | null;
    const initial = saved ?? 'dark';
    setTheme(initial);
    document.documentElement.setAttribute('data-theme', initial);
  }, []);

  const set = (next: Theme) => {
    setTheme(next);
    try { localStorage.setItem('upfiy_theme', next); } catch { /* localStorage bloqueado */ }
    document.documentElement.setAttribute('data-theme', next);
  };
  const toggle = () => set(theme === 'dark' ? 'light' : 'dark');

  return { theme, set, toggle, isDark: theme === 'dark' };
}
