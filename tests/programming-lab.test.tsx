import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProgrammingLab from "../src/components/ProgrammingLab";
import { labApi, type ProgrammingReport, type RobotFrame } from "../src/labApi";

vi.mock("../src/labApi", () => ({ labApi: { run: vi.fn() } }));
const workingCode = "left\nrepeat 5 { forward }\nright\nrepeat 5 { forward }";
const trace: RobotFrame[] = [
  { x: 0, y: 5, direction: "east", command: "start", line: 0 },
  { x: 0, y: 5, direction: "north", command: "left", line: 1 },
  ...Array.from({ length: 5 }, (_, index) => ({ x: 0, y: 4 - index, direction: "north" as const, command: "forward", line: 2 })),
  { x: 0, y: 0, direction: "east", command: "right", line: 3 },
  ...Array.from({ length: 5 }, (_, index) => ({ x: index + 1, y: 0, direction: "east" as const, command: "forward", line: 4 })),
];
const success: ProgrammingReport = {
  kind: "programming", config: { kind: "programming", challenge: "delivery", code: workingCode }, success: true,
  summary: "Робот доставил груз к финишу.", metrics: [{ label: "Выполнено команд", value: "12" }],
  grid: { size: 6, start: { x: 0, y: 5, direction: "east" }, goal: { x: 5, y: 0 }, obstacles: [{ x: 2, y: 5 }, { x: 2, y: 4 }, { x: 3, y: 3 }, { x: 4, y: 3 }] },
  trace, steps: 12, reason: "goal",
};
const collision: ProgrammingReport = {
  ...success, config: { kind: "programming", challenge: "delivery", code: "forward\nforward" }, success: false,
  summary: "На второй команде робот встретил препятствие.", metrics: [{ label: "Выполнено команд", value: "2" }],
  trace: [trace[0], { x: 1, y: 5, direction: "east", command: "forward", line: 1 }, { x: 1, y: 5, direction: "east", command: "forward", line: 2 }], steps: 2, reason: "collision",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(labApi.run).mockResolvedValue(success);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const run = () => fireEvent.click(screen.getByRole("button", { name: "Выполнить программу" }));
const edit = (code: string) => fireEvent.change(screen.getByLabelText("Программа робота"), { target: { value: code } });

describe("interactive programming laboratory", () => {
  it("starts with a real editable obstacle example and only requests execution on click", async () => {
    const onReport = vi.fn();
    render(<ProgrammingLab onReport={onReport} />);
    expect((screen.getByLabelText("Программа робота") as HTMLTextAreaElement).value).toBe("forward\nforward");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("столбец 1, строка 6, направление вправо");
    expect(labApi.run).not.toHaveBeenCalled();
    edit(workingCode);
    run();
    expect(await screen.findByText("Маршрут пройден")).toBeTruthy();
    expect(labApi.run).toHaveBeenCalledWith({ kind: "programming", challenge: "delivery", code: workingCode });
    expect(onReport).toHaveBeenLastCalledWith(success);
    expect(screen.getByText("Начальная позиция. Выполнение ещё не показано.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Следующая команда" }));
    expect(screen.getByText("Команда 1 из 12: поворот влево. Строка 1.")).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("направление вверх");
    fireEvent.click(screen.getByRole("button", { name: "Следующая команда" }));
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("столбец 1, строка 5");
  });

  it("plays one command at a time, pauses, resets, and stops after the last frame", async () => {
    render(<ProgrammingLab onReport={vi.fn()} initialReport={success} />);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getByText("Команда 1 из 12: поворот влево. Строка 1.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Пауза" }));
    act(() => vi.advanceTimersByTime(2600));
    expect(screen.getByText("Команда 1 из 12: поворот влево. Строка 1.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Сначала" }));
    expect(screen.getByText("Начальная позиция. Выполнение ещё не показано.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
    for (let index = 0; index < 12; index++) act(() => vi.advanceTimersByTime(650));
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("столбец 6, строка 1");
    expect(screen.getByRole("button", { name: "Воспроизвести" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Следующая команда" }) as HTMLButtonElement).disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports a collision as a valid experiment result and retains it in run history", async () => {
    vi.mocked(labApi.run).mockResolvedValue(collision);
    const onReport = vi.fn();
    render(<ProgrammingLab onReport={onReport} />);
    run();
    expect(await screen.findByText("Есть что улучшить")).toBeTruthy();
    expect(screen.getByText(/Неудачная попытка помогает проверить идею/)).toBeTruthy();
    expect(onReport).toHaveBeenLastCalledWith(collision);
    expect(screen.getByText("Последние запуски: 1")).toBeTruthy();
    expect(screen.getByText("Доставка: маршрут не завершён")).toBeTruthy();
  });

  it("shows an API error, retries the same code and blocks a rapid duplicate request", async () => {
    let reject!: (reason: unknown) => void;
    vi.mocked(labApi.run).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    render(<ProgrammingLab onReport={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Выполнить программу" });
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(labApi.run).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Выполняем программу…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => reject(new Error("Сервер временно недоступен.")));
    expect(screen.getByRole("alert").textContent).toBe("Сервер временно недоступен.");
    run();
    expect(await screen.findByText("Маршрут пройден")).toBeTruthy();
    expect(labApi.run).toHaveBeenCalledTimes(2);
    expect(vi.mocked(labApi.run).mock.calls[0]).toEqual(vi.mocked(labApi.run).mock.calls[1]);
  });

  it("clears the published result on edits and ignores an old request after the code changes", async () => {
    let resolve!: (result: ProgrammingReport) => void;
    vi.mocked(labApi.run).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const onReport = vi.fn();
    render(<ProgrammingLab onReport={onReport} initialReport={success} />);
    edit("right");
    expect(onReport).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText("Маршрут пройден")).toBeNull();
    run();
    edit("left");
    expect((screen.getByRole("button", { name: "Выполнить программу" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => resolve(success));
    expect(screen.queryByText("Маршрут пройден")).toBeNull();
    expect(onReport).not.toHaveBeenCalledWith(success);
    expect((screen.getByLabelText("Программа робота") as HTMLTextAreaElement).value).toBe("left");
  });

  it("resets the board and report when changing challenge and provides a working loop example", async () => {
    const onReport = vi.fn();
    render(<ProgrammingLab onReport={onReport} initialReport={success} />);
    fireEvent.click(screen.getByRole("button", { name: "Следующая команда" }));
    fireEvent.change(screen.getByLabelText("Задача"), { target: { value: "stairs" } });
    expect(screen.queryByText("Маршрут пройден")).toBeNull();
    expect(onReport).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("направление вправо");
    fireEvent.click(screen.getByRole("button", { name: "Маршрут к финишу" }));
    const code = (screen.getByLabelText("Программа робота") as HTMLTextAreaElement).value;
    expect(code).toBe("repeat 5 {\n  forward\n  left\n  forward\n  right\n}");
    run();
    await waitFor(() => expect(labApi.run).toHaveBeenCalledWith({ kind: "programming", challenge: "stairs", code }));
  });

  it("does not send an empty program and displays parser errors without inventing a report", async () => {
    const onReport = vi.fn();
    render(<ProgrammingLab onReport={onReport} />);
    edit("   "); run();
    expect(screen.getByRole("alert").textContent).toContain("Напиши хотя бы одну команду");
    expect(labApi.run).not.toHaveBeenCalled();
    vi.mocked(labApi.run).mockRejectedValue(new Error("Строка 1: неизвестная команда jump."));
    edit("jump"); run();
    expect((await screen.findByRole("alert")).textContent).toContain("неизвестная команда jump");
    expect(onReport.mock.calls.every(([value]) => value === null)).toBe(true);
    expect(screen.queryByText(/Последние запуски:/)).toBeNull();
  });

  it("cleans up playback timers and suppresses callbacks after unmount", async () => {
    const first = render(<ProgrammingLab onReport={vi.fn()} initialReport={success} />);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
    expect(vi.getTimerCount()).toBe(1);
    first.unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    let resolve!: (result: ProgrammingReport) => void;
    vi.mocked(labApi.run).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const onReport = vi.fn();
    const second = render(<ProgrammingLab onReport={onReport} />);
    run(); onReport.mockClear(); second.unmount();
    await act(async () => resolve(success));
    expect(onReport).not.toHaveBeenCalled();
  });

  it("respects reduced motion and leaves manual controls available", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    render(<ProgrammingLab onReport={vi.fn()} initialReport={success} />);
    expect(screen.getByText(/Плавное перемещение отключено/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Следующая команда" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Следующая команда" }));
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("направление вверх");
  });

  it("keeps only the last five run summaries", async () => {
    render(<ProgrammingLab onReport={vi.fn()} />);
    for (let index = 0; index < 6; index++) { run(); await screen.findByText("Маршрут пройден"); }
    expect(screen.getByText("Последние запуски: 5")).toBeTruthy();
    expect(screen.getAllByText("Доставка: финиш достигнут")).toHaveLength(5);
  });
});
