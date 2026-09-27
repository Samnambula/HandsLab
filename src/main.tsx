import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

class ErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("HandsLab runtime error:", error);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="page" role="alert">
          <span className="eyebrow">HandsLab</span>
          <h1>Не удалось открыть страницу</h1>
          <p>Попробуй перезагрузить приложение. Отправленные результаты останутся в твоём профиле.</p>
          <button className="primary" onClick={() => window.location.reload()}>Перезагрузить страницу</button>
        </main>
      );
    }
    return this.props.children;
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

createRoot(root).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
