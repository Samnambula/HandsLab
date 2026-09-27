export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "handslab_theme_v1";

const listeners = new Set<() => void>();
let consumers = 0;
let stopListening: (() => void) | undefined;
let explicitTheme: Theme | null = null;
let storageWriteFailed = false;

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

function storedTheme(): Theme | null {
  if (storageWriteFailed) return explicitTheme;
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return explicitTheme;
  }
}

function systemTheme(): Theme {
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const changed = root.dataset.theme !== theme;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const background = theme === "dark" ? "#191f1c" : "#e7e1d5";
  root.style.backgroundColor = background;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
  if (changed) listeners.forEach(listener => listener());
}

export function readTheme(): Theme {
  if (typeof window === "undefined") return "light";
  const applied = document.documentElement.dataset.theme;
  return isTheme(applied) ? applied : storedTheme() ?? systemTheme();
}

export function setTheme(theme: Theme) {
  if (!isTheme(theme) || typeof window === "undefined") return;
  explicitTheme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    storageWriteFailed = false;
  } catch { storageWriteFailed = true; }
  applyTheme(theme);
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Shared by every visible switch; the final unmount releases browser listeners. */
export function initializeTheme(): () => void {
  if (typeof window === "undefined") return () => {};
  consumers += 1;
  if (consumers === 1) {
    explicitTheme = storedTheme();
    applyTheme(explicitTheme ?? systemTheme());
    let query: MediaQueryList | undefined;
    try { query = window.matchMedia?.("(prefers-color-scheme: dark)"); } catch { /* Older or restricted browser. */ }
    const onSystemChange = (event: MediaQueryListEvent) => {
      if (explicitTheme === null) applyTheme(event.matches ? "dark" : "light");
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      try { if (event.storageArea && event.storageArea !== window.localStorage) return; } catch { /* Storage may be blocked. */ }
      storageWriteFailed = false;
      explicitTheme = isTheme(event.newValue) ? event.newValue : null;
      applyTheme(explicitTheme ?? systemTheme());
    };
    window.addEventListener("storage", onStorage);
    if (query?.addEventListener) query.addEventListener("change", onSystemChange);
    else query?.addListener?.(onSystemChange);
    stopListening = () => {
      window.removeEventListener("storage", onStorage);
      if (query?.removeEventListener) query.removeEventListener("change", onSystemChange);
      else query?.removeListener?.(onSystemChange);
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    consumers -= 1;
    if (consumers === 0) { stopListening?.(); stopListening = undefined; }
  };
}
