import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

/**
 * Android back button: closes the top-most sheet first, then lets the app go back to Home,
 * and only then leaves the app.
 */
const stack: (() => void)[] = [];

export function pushBackHandler(handler: () => void): () => void {
  stack.push(handler);
  return () => {
    const i = stack.lastIndexOf(handler);
    if (i >= 0) stack.splice(i, 1);
  };
}

export function handleBack(fallback: () => boolean): boolean {
  const top = stack[stack.length - 1];
  if (top) {
    top();
    return true;
  }
  return fallback();
}

export function initBackButton(fallback: () => boolean): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = CapApp.addListener('backButton', () => {
    if (!handleBack(fallback)) void CapApp.minimizeApp();
  });
  return () => { void handle.then(h => h.remove()); };
}
