import { useEffect, useSyncExternalStore } from "react";
import { initializeTheme, readTheme, setTheme, subscribeTheme } from "../theme";
import "../theme.css";

export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light");
  useEffect(initializeTheme, []);
  return <div className="themeToggle" role="group" aria-label="Тема сайта" data-guide="theme"
    title={`Текущая тема: ${theme === "light" ? "светлая" : "тёмная"}`}>
    <button type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>Светлая</button>
    <button type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>Тёмная</button>
  </div>;
}
