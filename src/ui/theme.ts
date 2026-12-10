/** Light and dark looks. The colors themselves are the CSS variables in index.css. */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export type ThemeChoice = 'light' | 'dark' | 'system';

const KEY = 'omniscan_theme';
const listeners = new Set<() => void>();
const systemDark = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

export function getThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* ignore */ }
  return 'light';
}

export function isDark(choice: ThemeChoice = getThemeChoice()): boolean {
  return choice === 'dark' || (choice === 'system' && !!systemDark()?.matches);
}

export function applyTheme(): void {
  const dark = isDark();
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0e1217' : '#f4f6f8');
  if (Capacitor.isNativePlatform()) {
    // "Dark" means light icons for a dark background
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
  listeners.forEach(l => l());
}

export function setThemeChoice(choice: ThemeChoice): void {
  try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  applyTheme();
}

export function initTheme(): void {
  applyTheme();
  systemDark()?.addEventListener?.('change', applyTheme);
}

export function subscribeTheme(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** A theme color for canvas drawing, which cannot use CSS classes. */
export function themeColor(name: 'bg' | 'surface' | 'surface2' | 'line' | 'ink' | 'sub' | 'faint' | 'accent' | 'warn' | 'bad', alpha = 1): string {
  const rgb = getComputedStyle(document.documentElement).getPropertyValue(`--c-${name}`).trim().split(/\s+/);
  if (rgb.length !== 3) return '#888888';
  return alpha < 1 ? `rgba(${rgb.join(',')},${alpha})` : `rgb(${rgb.join(',')})`;
}
