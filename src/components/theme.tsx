'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { cx } from '@/components/ui';

/*
 * Light / dark mode. The choice is kept per browser in localStorage; with no choice
 * saved it follows the system setting. An inline script in the root layout sets the
 * class before the first paint (see app/layout.tsx), so pages don't flash.
 */

export const THEME_KEY = 'reno:theme';
const listeners = new Set<() => void>();

function saved(): 'light' | 'dark' | null {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** Puts the .dark class on <html> to match the saved choice (or the system). */
export function applyTheme() {
  const dark = (saved() ?? (systemDark() ? 'dark' : 'light')) === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  listeners.forEach((l) => l());
}

export function setTheme(mode: 'light' | 'dark') {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* still applies for this page */
  }
  applyTheme();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

const isDark = () => document.documentElement.classList.contains('dark');

/** True while dark mode is on. Canvases use it to pick their colours. */
export function useDark(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false);
}

/** Mounted once in the root layout: re-applies the theme and follows system / other-tab changes. */
export function ThemeSync() {
  useLayoutEffect(() => {
    applyTheme(); // React's dev remount can clear the class the inline script set
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystem = () => saved() === null && applyTheme();
    const onStorage = (e: StorageEvent) => e.key === THEME_KEY && applyTheme();
    mq?.addEventListener('change', onSystem);
    window.addEventListener('storage', onStorage);
    return () => {
      mq?.removeEventListener('change', onSystem);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return null;
}

export function ThemeToggle({ className, label }: { className?: string; label?: boolean }) {
  const dark = useDark();
  return (
    <button
      className={cx('btn btn-ghost px-1.5', className)}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {dark ? <Sun size={14} /> : <Moon size={14} />}
      {label && <span>{dark ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );
}
