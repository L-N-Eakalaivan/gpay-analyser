export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_KEY = 'gpay-analyser.theme-mode';
/** Older builds always wrote 'dark' on boot, so only 'light' proves a user choice. */
const LEGACY_THEME_KEY = 'gpay-analyser.theme';
const SYSTEM_QUERY = '(prefers-color-scheme: dark)';

/** Explicit choice if the user ever made one, otherwise follow the OS. */
export function readThemeMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    if (localStorage.getItem(LEGACY_THEME_KEY) === 'light') return 'light';
  } catch {
    /* storage can be unavailable in hardened webviews — fall through to system */
  }
  return 'system';
}

export function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia(SYSTEM_QUERY).matches ? 'dark' : 'light';
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? systemTheme() : mode;
}

/** Applies the resolved theme to <html> and returns what was applied. */
export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.style.colorScheme = resolved;
  return resolved;
}

export function storeThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* ignore quota/security errors — the session still applies the theme */
  }
}

/** Calls back when the OS appearance changes, so `system` stays live. */
export function watchSystemTheme(onChange: (theme: ResolvedTheme) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(SYSTEM_QUERY);
  const listener = () => onChange(query.matches ? 'dark' : 'light');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
