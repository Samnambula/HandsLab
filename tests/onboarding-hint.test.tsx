import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OnboardingHint, { computeHintLayout, type HintStep } from "../src/components/OnboardingHint";

const step: HintStep = { id: "materials", target: '[data-hint="materials"]', title: "Начни с материалов", description: "Выбери, что есть дома, чтобы найти подходящий опыт." };
const rect = (left = 80, top = 100, width = 160, height = 50): DOMRect => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) });
const observers: { observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
let target: HTMLButtonElement;
let style: HTMLStyleElement;

beforeEach(() => {
  vi.clearAllMocks(); observers.length = 0;
  vi.stubGlobal("innerWidth", 1024); vi.stubGlobal("innerHeight", 768);
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0)));
  vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => window.clearTimeout(id)));
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn();
    constructor() { observers.push(this); }
  });
  target = document.createElement("button"); target.dataset.hint = "materials"; target.textContent = "Материалы";
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue(rect());
  document.body.append(target);
  style = document.createElement("style");
  style.textContent = readFileSync(resolve("src/onboarding.css"), "utf8");
  document.head.append(style);
});
afterEach(() => { cleanup(); target.remove(); style.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("nonmodal onboarding hint", () => {
  it("provides next, final, custom action and skip controls without taking focus", () => {
    const onNext = vi.fn(), onDismiss = vi.fn(), onAction = vi.fn();
    target.focus();
    const view = render(<OnboardingHint step={{ ...step, actionLabel: "Выбрать материалы", onAction }} stepIndex={0} total={3} onNext={onNext} onDismiss={onDismiss} />);
    expect(screen.getByRole("region", { name: "Подсказка" })).toBeTruthy();
    expect(document.activeElement).toBe(target);
    expect(screen.getByText("1 / 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Выбрать материалы" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Далее" }));
    expect(onNext).toHaveBeenCalledTimes(1);
    view.rerender(<OnboardingHint step={step} stepIndex={2} total={3} onNext={onNext} onDismiss={onDismiss} />);
    expect(screen.queryByRole("button", { name: "Выбрать материалы" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Понятно" }));
    expect(onNext).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Пропустить подсказки" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("leaves the page clickable and scrollable and Escape does not consume the keyboard event", () => {
    const click = vi.fn(), dismiss = vi.fn();
    target.addEventListener("click", click);
    const overflowBefore = document.body.style.overflow;
    render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={dismiss} />);
    const panel = screen.getByRole("region", { name: "Подсказка" });
    expect(getComputedStyle(panel.parentElement!).pointerEvents).toBe("none");
    expect(getComputedStyle(panel).pointerEvents).toBe("auto");
    expect(getComputedStyle(document.querySelector(".onboardingSpotlight")!).pointerEvents).toBe("none");
    expect(document.querySelector("[aria-modal], [inert]")).toBeNull();
    expect(document.body.style.overflow).toBe(overflowBefore);
    fireEvent.click(target);
    expect(click).toHaveBeenCalledTimes(1);
    expect(dismiss).not.toHaveBeenCalled();
    const tabEvent = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    target.dispatchEvent(tabEvent);
    expect(tabEvent.defaultPrevented).toBe(false);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    target.dispatchEvent(escape);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(escape.defaultPrevented).toBe(false);
  });

  it("announces copy politely without placing controls in the live region", () => {
    const view = render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={vi.fn()} />);
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toContain(step.title);
    expect(live.textContent).toContain(step.description);
    expect(live.querySelector("button")).toBeNull();
    view.rerender(<OnboardingHint step={{ ...step, id: "next", title: "Теперь выбери опыт" }} stepIndex={1} total={2} onNext={vi.fn()} onDismiss={vi.fn()} />);
    expect(document.querySelector('[aria-live="polite"]')).toBe(live);
    expect(live.textContent).toContain("Теперь выбери опыт");
  });

  it("dismisses on an outside pointer action while preserving the native click and focused target", async () => {
    const click = vi.fn(), dismiss = vi.fn();
    target.addEventListener("click", click);
    target.focus();
    function Page() {
      const [visible, setVisible] = useState(true);
      return visible ? <OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={() => { dismiss(); setVisible(false); }} /> : null;
    }
    render(<Page />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Далее" }));
    expect(dismiss).not.toHaveBeenCalled();
    await userEvent.setup().click(target);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(target);
    expect(screen.queryByRole("region", { name: "Подсказка" })).toBeNull();
  });

  it("does not dismiss for an Escape already handled by another control", () => {
    const dismiss = vi.fn();
    render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={dismiss} />);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    escape.preventDefault();
    target.dispatchEvent(escape);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("hides when the target is missing or hidden and handles a target added later", async () => {
    target.remove();
    const view = render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Подсказка" })).toBeNull();
    document.body.append(target);
    expect(await screen.findByRole("region", { name: "Подсказка" })).toBeTruthy();
    vi.mocked(target.getBoundingClientRect).mockReturnValue(rect(0, 0, 0, 0));
    fireEvent.resize(window);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Подсказка" })).toBeNull());
    view.rerender(<OnboardingHint step={{ ...step, id: "invalid", target: "[" }} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Подсказка" })).toBeNull();
  });

  it("remeasures viewport and scroll positions without scrolling or focusing the target", async () => {
    const focus = vi.spyOn(target, "focus");
    const scroll = vi.fn(); target.scrollIntoView = scroll;
    render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={vi.fn()} />);
    expect((screen.getByRole("region", { name: "Подсказка" }) as HTMLElement).style.width).toBe("336px");
    vi.stubGlobal("innerWidth", 320); vi.stubGlobal("innerHeight", 480);
    vi.mocked(target.getBoundingClientRect).mockReturnValue(rect(20, 20, 100, 40));
    fireEvent.resize(window);
    await waitFor(() => expect((screen.getByRole("region", { name: "Подсказка" }) as HTMLElement).style.width).toBe("296px"));
    vi.mocked(target.getBoundingClientRect).mockReturnValue(rect(20, -100, 100, 40));
    fireEvent.scroll(window);
    await waitFor(() => expect(document.querySelector(".onboardingSpotlight")).toBeNull());
    expect(screen.getByRole("region", { name: "Подсказка" })).toBeTruthy();
    expect(focus).not.toHaveBeenCalled(); expect(scroll).not.toHaveBeenCalled();
  });

  it("disconnects size observers, cancels scheduled frames and removes Escape on unmount", () => {
    const dismiss = vi.fn();
    const view = render(<OnboardingHint step={step} stepIndex={0} total={2} onNext={vi.fn()} onDismiss={dismiss} />);
    act(() => fireEvent.resize(window));
    view.unmount();
    expect(observers.length).toBeGreaterThan(0);
    expect(observers.every(observer => observer.disconnect.mock.calls.length > 0)).toBe(true);
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(dismiss).not.toHaveBeenCalled();
    expect(document.querySelector(".onboardingLayer")).toBeNull();
  });
});

describe("spotlight layout boundaries", () => {
  it("places cards below or above the target when that avoids overlap", () => {
    const below = computeHintLayout(rect(50, 50, 100, 40), { width: 1024, height: 768 }, 180);
    expect(below.placement).toBe("below"); expect(below.panel.top).toBeGreaterThanOrEqual(90);
    const above = computeHintLayout(rect(500, 650, 100, 40), { width: 1024, height: 768 }, 180);
    expect(above.placement).toBe("above"); expect(above.panel.top + 180).toBeLessThan(650);
  });

  it("uses available side space before falling back to the bottom", () => {
    const right = computeHintLayout(rect(20, 100, 80, 500), { width: 1024, height: 768 }, 250);
    expect(right.placement).toBe("right"); expect(right.panel.left).toBeGreaterThan(100);
    const left = computeHintLayout(rect(850, 100, 80, 500), { width: 1024, height: 768 }, 250);
    expect(left.placement).toBe("left"); expect(left.panel.left + left.panel.width).toBeLessThan(850);
  });

  it("fits a 320px viewport and a short screen while clipping the spotlight to visible bounds", () => {
    const compact = computeHintLayout(rect(8, 20, 304, 200), { width: 320, height: 260 }, 400);
    expect(compact.placement).toBe("bottom");
    expect(compact.panel.left).toBe(12); expect(compact.panel.width).toBe(296);
    expect(compact.panel.top).toBe(12); expect(compact.panel.maxHeight).toBe(236);
    const clipped = computeHintLayout(rect(-20, -10, 100, 100), { width: 320, height: 480 });
    expect(clipped.hole).toEqual({ left: 0, top: 0, width: 86, height: 96 });
    const offscreen = computeHintLayout(rect(400, 0, 100, 100), { width: 320, height: 480 });
    expect(offscreen.hole).toBeNull(); expect(offscreen.placement).toBe("bottom");
  });
});
