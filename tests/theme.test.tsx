import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import ThemeToggle from "../src/components/ThemeToggle";
import { initializeTheme, readTheme, setTheme, THEME_STORAGE_KEY } from "../src/theme";

let systemDark = false;
let mediaListeners: Set<(event: MediaQueryListEvent) => void>;
let query: MediaQueryList;

function changeSystem(dark: boolean) {
  systemDark = dark;
  act(() => mediaListeners.forEach(listener => listener({ matches: dark } as MediaQueryListEvent)));
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("style");
  systemDark = false;
  mediaListeners = new Set();
  query = {
    get matches() { return systemDark; }, media: "(prefers-color-scheme: dark)", onchange: null,
    addEventListener: vi.fn((_type, listener) => mediaListeners.add(listener)),
    removeEventListener: vi.fn((_type, listener) => mediaListeners.delete(listener)),
    addListener: vi.fn(listener => mediaListeners.add(listener)),
    removeListener: vi.fn(listener => mediaListeners.delete(listener)), dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;
  vi.stubGlobal("matchMedia", vi.fn(() => query));
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // Clear a failed-storage preference after restoring the browser implementation.
  setTheme("light");
  window.localStorage.clear();
});

describe("site theme", () => {
  it("uses accessible controls and persists the selected theme across remounts", () => {
    const first = render(<ThemeToggle />);
    const group = screen.getByRole("group", { name: "Тема сайта" });
    expect(group.getAttribute("data-guide")).toBe("theme");
    expect(screen.getByRole("button", { name: "Светлая" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Тёмная" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(group.title).toBe("Текущая тема: тёмная");
    first.unmount();
    render(<ThemeToggle />);
    expect(screen.getByRole("button", { name: "Тёмная" }).getAttribute("aria-pressed")).toBe("true");
    expect(readTheme()).toBe("dark");
  });

  it("uses OS preference initially and follows changes until a user chooses", () => {
    systemDark = true;
    render(<ThemeToggle />);
    expect(readTheme()).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    changeSystem(false);
    expect(readTheme()).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "Светлая" }));
    changeSystem(true);
    expect(readTheme()).toBe("light");
  });

  it("honours an explicit saved choice over the OS", () => {
    systemDark = true;
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    render(<ThemeToggle />);
    expect(readTheme()).toBe("light");
  });

  it("ignores invalid saved values and falls back to light without matchMedia", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "unexpected");
    vi.stubGlobal("matchMedia", undefined);
    render(<ThemeToggle />);
    expect(readTheme()).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "Тёмная" }));
    expect(readTheme()).toBe("dark");
  });

  it("synchronizes visible switches, including storage changes and preference removal", () => {
    render(<><ThemeToggle /><ThemeToggle /></>);
    const groups = screen.getAllByRole("group", { name: "Тема сайта" });
    fireEvent.click(within(groups[0]).getByRole("button", { name: "Тёмная" }));
    expect(within(groups[1]).getByRole("button", { name: "Тёмная" }).getAttribute("aria-pressed")).toBe("true");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "light" })));
    expect(screen.getAllByRole("button", { name: "Светлая" }).every(button => button.getAttribute("aria-pressed") === "true")).toBe(true);
    systemDark = true;
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: null })));
    expect(readTheme()).toBe("dark");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "unrelated", newValue: "light" })));
    expect(readTheme()).toBe("dark");
    systemDark = false;
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: null, newValue: null })));
    expect(readTheme()).toBe("light");
  });

  it("keeps switching usable when persistent storage is blocked", () => {
    const mounted = render(<ThemeToggle />);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    fireEvent.click(screen.getByRole("button", { name: "Тёмная" }));
    expect(readTheme()).toBe("dark");
    mounted.unmount();
    render(<ThemeToggle />);
    expect(readTheme()).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Светлая" }));
    expect(readTheme()).toBe("light");
  });

  it("shares event listeners and releases them when the last consumer unmounts", () => {
    const first = render(<ThemeToggle />);
    const second = render(<ThemeToggle />);
    expect(query.addEventListener).toHaveBeenCalledTimes(1);
    first.unmount();
    expect(query.removeEventListener).not.toHaveBeenCalled();
    second.unmount();
    expect(query.removeEventListener).toHaveBeenCalledTimes(1);
    expect(mediaListeners.size).toBe(0);
  });

  it("supports older media-query listeners and idempotent cleanup", () => {
    Object.assign(query, { addEventListener: undefined, removeEventListener: undefined });
    const release = initializeTheme();
    expect(query.addListener).toHaveBeenCalledTimes(1);
    changeSystem(true);
    expect(readTheme()).toBe("dark");
    release();
    release();
    expect(query.removeListener).toHaveBeenCalledTimes(1);
  });

  it("applies initial stored theme before React and styles load", () => {
    const source = readFileSync("index.html", "utf8");
    const inlineScript = source.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(inlineScript).toBeTruthy();
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    new Function(inlineScript!)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(document.documentElement.style.backgroundColor).toBe("rgb(25, 31, 28)");
    expect(source.indexOf(inlineScript!)).toBeLessThan(source.indexOf('<script type="module"'));
  });

  it("initial script falls back to OS when storage is inaccessible", () => {
    const source = readFileSync("index.html", "utf8");
    const inlineScript = source.match(/<script>([\s\S]*?)<\/script>/)![1];
    systemDark = true;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(() => new Function(inlineScript)()).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
