import { useEffect, useId, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import "../onboarding.css";

export type HintStep = {
  id: string;
  target: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
};
type Props = { step: HintStep; stepIndex: number; total: number; onNext: () => void; onDismiss: () => void };
type Rect = { left: number; top: number; width: number; height: number };
type Viewport = { width: number; height: number };
export type HintLayout = {
  viewport: Viewport;
  hole: Rect | null;
  panel: { left: number; top: number; width: number; maxHeight: number };
  placement: "below" | "above" | "right" | "left" | "bottom";
};

const MARGIN = 12;
const GAP = 12;
const PADDING = 6;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)));

export function computeHintLayout(target: Rect, viewport: Viewport, panelHeight = 230): HintLayout {
  const width = Math.min(336, Math.max(1, viewport.width - MARGIN * 2));
  const maxHeight = Math.max(1, viewport.height - MARGIN * 2);
  const height = Math.min(maxHeight, Math.max(1, panelHeight));
  const visible = target.width > 0 && target.height > 0 && target.left < viewport.width && target.top < viewport.height && target.left + target.width > 0 && target.top + target.height > 0;
  const left = clamp(target.left - PADDING, 0, viewport.width);
  const top = clamp(target.top - PADDING, 0, viewport.height);
  const right = clamp(target.left + target.width + PADDING, 0, viewport.width);
  const bottom = clamp(target.top + target.height + PADDING, 0, viewport.height);
  const hole: Rect | null = visible ? { left, top, width: right - left, height: bottom - top } : null;
  let panelLeft = clamp(target.left, MARGIN, viewport.width - width - MARGIN);
  let panelTop = viewport.height - height - MARGIN;
  let placement: HintLayout["placement"] = "bottom";
  if (visible && bottom + GAP + height <= viewport.height - MARGIN) { panelTop = bottom + GAP; placement = "below"; }
  else if (visible && top - GAP - height >= MARGIN) { panelTop = top - GAP - height; placement = "above"; }
  else if (visible && right + GAP + width <= viewport.width - MARGIN) { panelLeft = right + GAP; panelTop = clamp(target.top, MARGIN, viewport.height - height - MARGIN); placement = "right"; }
  else if (visible && left - GAP - width >= MARGIN) { panelLeft = left - GAP - width; panelTop = clamp(target.top, MARGIN, viewport.height - height - MARGIN); placement = "left"; }
  return { viewport, hole, panel: { left: panelLeft, top: clamp(panelTop, MARGIN, viewport.height - height - MARGIN), width, maxHeight }, placement };
}

export default function OnboardingHint({ step, stepIndex, total, onNext, onDismiss }: Props) {
  const [layout, setLayout] = useState<HintLayout | null>(null);
  const [panelNode, setPanelNode] = useState<HTMLDivElement | null>(null);
  const maskId = `onboarding-mask-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onDismiss(); };
    const dismissOutside = (event: PointerEvent) => {
      if (panelNode && !event.composedPath().includes(panelNode)) onDismiss();
    };
    window.addEventListener("keydown", dismissOnEscape);
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => {
      window.removeEventListener("keydown", dismissOnEscape);
      document.removeEventListener("pointerdown", dismissOutside, true);
    };
  }, [onDismiss, panelNode]);

  useLayoutEffect(() => {
    let active = true;
    let scheduled: number | null = null;
    let targetNode: Element | null = null;
    const requestFrame = window.requestAnimationFrame?.bind(window) ?? ((callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 16));
    const cancelFrame = window.cancelAnimationFrame?.bind(window) ?? window.clearTimeout.bind(window);
    const schedule = () => { if (active && scheduled === null) scheduled = requestFrame(() => { scheduled = null; measure(); }); };
    const sizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    const measure = () => {
      if (!active) return;
      let found: Element | null = null;
      try { found = document.querySelector(step.target); } catch { /* An unavailable selector leaves the page fully usable. */ }
      if (found !== targetNode) {
        if (targetNode) sizeObserver?.unobserve(targetNode);
        targetNode = found;
        if (targetNode) sizeObserver?.observe(targetNode);
      }
      if (!targetNode) { setLayout(null); return; }
      const rect = targetNode.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) { setLayout(null); return; }
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const height = panelNode?.getBoundingClientRect().height || 230;
      const next = computeHintLayout(rect, viewport, height);
      setLayout(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    if (panelNode) sizeObserver?.observe(panelNode);
    const domObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    domObserver?.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    measure();
    return () => {
      active = false;
      if (scheduled !== null) cancelFrame(scheduled);
      sizeObserver?.disconnect(); domObserver?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [step.id, step.target, panelNode]);

  if (!layout) return null;
  const last = stepIndex >= Math.max(1, total) - 1;
  const hole = layout.hole;
  return createPortal(<div className="onboardingLayer" data-placement={layout.placement}>
    {hole && <svg className="onboardingSpotlight" width="100%" height="100%" viewBox={`0 0 ${layout.viewport.width} ${layout.viewport.height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs><mask id={maskId}><rect width="100%" height="100%" fill="white"/><rect x={hole.left} y={hole.top} width={hole.width} height={hole.height} fill="black"/></mask></defs>
      <rect className="onboardingDim" width="100%" height="100%" mask={`url(#${maskId})`}/>
      <rect className="onboardingOutline" x={hole.left + .5} y={hole.top + .5} width={Math.max(0, hole.width - 1)} height={Math.max(0, hole.height - 1)}/>
    </svg>}
    <div ref={setPanelNode} className="onboardingCard" role="region" aria-label="Подсказка" style={{ left: layout.panel.left, top: layout.panel.top, width: layout.panel.width, maxHeight: layout.panel.maxHeight }}>
      <div className="onboardingCardHeader"><span>{Math.max(1, stepIndex + 1)} / {Math.max(1, total)}</span><button type="button" className="onboardingDismiss" onClick={onDismiss}>Пропустить подсказки</button></div>
      <div className="onboardingCopy" aria-live="polite" aria-atomic="true"><div key={step.id} className="onboardingCopyContent"><h2>{step.title}</h2><p>{step.description}</p></div></div>
      <div className="onboardingActions">{step.onAction && <button type="button" className="secondary" onClick={step.onAction}>{step.actionLabel ?? "Показать"}</button>}<button type="button" className="primary" onClick={onNext}>{last ? "Понятно" : "Далее"}</button></div>
    </div>
  </div>, document.body);
}
