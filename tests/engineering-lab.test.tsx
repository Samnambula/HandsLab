import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import EngineeringLab from "../src/components/EngineeringLab";
import { labApi, type EngineeringConfig, type EngineeringReport, type ProgrammingReport } from "../src/labApi";

vi.mock("../src/labApi", () => ({ labApi: { run: vi.fn() } }));

const config: EngineeringConfig = { kind: "engineering", span_cm: 40, width_cm: 10, layers: 1, load_g: 500, orientation: "flat" };
const failed: EngineeringReport = {
  kind: "engineering", config, success: false, summary: "Прогиб превышает допустимый для этой модели.", metrics: [],
  deflection_mm: 49.05, deflection_limit_mm: 2, stress_mpa: 7.3575, strength_limit_mpa: 12,
  max_load_g: 20.387, material_cm3: 80, goal_met: false,
};
const passed: EngineeringReport = {
  ...failed, config: { ...config, layers: 3 }, success: true, summary: "Конструкция прошла обе проверки.",
  deflection_mm: 1.8167, stress_mpa: .8175, max_load_g: 550.46, material_cm3: 240, goal_met: true,
};
const runButton = () => screen.getByRole("button", { name: "Испытать мост", exact: true });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(labApi.run).mockResolvedValue(failed);
});
afterEach(cleanup);

describe("engineering bridge laboratory", () => {
  it("starts with a thin beam and an untested schematic without inventing results", () => {
    const notify = vi.fn();
    render(<EngineeringLab onReport={notify}/>);
    expect((screen.getByRole("spinbutton", { name: "Пролёт, см" }) as HTMLInputElement).value).toBe("40");
    expect((screen.getByRole("spinbutton", { name: "Ширина полосы, см" }) as HTMLInputElement).value).toBe("10");
    expect((screen.getByRole("spinbutton", { name: "Количество слоёв" }) as HTMLInputElement).value).toBe("1");
    expect((screen.getByRole("spinbutton", { name: "Нагрузка, г" }) as HTMLInputElement).value).toBe("500");
    expect(screen.getByRole("button", { name: "Плашмя", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("img", { name: /испытание ещё не проведено/ })).toBeTruthy();
    expect(screen.getByText(/Здесь появятся последние пять испытаний/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Мост нужно усилить" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(labApi.run).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps sliders and number fields synchronized and updates the schematic before running", () => {
    const notify = vi.fn();
    render(<EngineeringLab onReport={notify}/>);
    fireEvent.change(screen.getByRole("slider", { name: "Пролёт, см: ползунок" }), { target: { value: "60" } });
    expect((screen.getByRole("spinbutton", { name: "Пролёт, см" }) as HTMLInputElement).value).toBe("60");
    fireEvent.change(screen.getByRole("spinbutton", { name: "Ширина полосы, см" }), { target: { value: "15" } });
    expect((screen.getByRole("slider", { name: "Ширина полосы, см: ползунок" }) as HTMLInputElement).value).toBe("15");
    fireEvent.change(screen.getByRole("slider", { name: "Количество слоёв: ползунок" }), { target: { value: "3" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Нагрузка, г" }), { target: { value: "750" } });
    fireEvent.click(screen.getByRole("button", { name: "На ребро", exact: true }));
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("пролёт 60 см, ширина 15 см, 3 слоёв, на ребре, груз 750 г");
    expect(screen.getByRole("button", { name: "На ребро", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("Параметры изменены");
    expect(notify).toHaveBeenLastCalledWith(null);
    expect(labApi.run).not.toHaveBeenCalled();
  });

  it("sends the selected construction to the server and publishes even a failed physical test", async () => {
    const notify = vi.fn();
    render(<EngineeringLab onReport={notify}/>);
    fireEvent.click(runButton());
    expect(await screen.findByRole("heading", { name: "Мост нужно усилить" })).toBeTruthy();
    expect(labApi.run).toHaveBeenCalledExactlyOnceWith(config);
    expect(notify).toHaveBeenLastCalledWith(failed);
    expect(screen.getByText(failed.summary)).toBeTruthy();
    expect(screen.getByText("49,05 мм")).toBeTruthy();
    expect(screen.getByText("7,358 МПа")).toBeTruthy();
    expect(screen.getByText("80 см³")).toBeTruthy();
    expect(screen.getByText("Учебная задача пока не выполнена")).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("прогиб 49,05 мм");
    expect(screen.getByText(/Изгиб на схеме показан условно/)).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });

  it("invalidates an old result on reinforcement and reports success only after a new test", async () => {
    vi.mocked(labApi.run).mockResolvedValue(passed);
    const notify = vi.fn();
    render(<EngineeringLab initialReport={failed} onReport={notify}/>);
    fireEvent.click(screen.getByRole("button", { name: "Усилить слоями" }));
    expect((screen.getByRole("spinbutton", { name: "Количество слоёв" }) as HTMLInputElement).value).toBe("3");
    expect(notify).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("heading", { name: "Мост нужно усилить" })).toBeNull();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("испытание ещё не проведено");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(labApi.run).not.toHaveBeenCalled();
    fireEvent.click(runButton());
    expect(await screen.findByRole("heading", { name: "Мост выдержал нагрузку" })).toBeTruthy();
    expect(labApi.run).toHaveBeenCalledExactlyOnceWith({ ...config, layers: 3 });
    expect(notify).toHaveBeenLastCalledWith(passed);
    expect(screen.getByText("Учебная задача выполнена")).toBeTruthy();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("Выдержал")).toBeTruthy();
    expect(within(rows[2]).getByText("Нужно усилить")).toBeTruthy();
  });

  it("distinguishes a safe exploration configuration from completing the learning objective", async () => {
    const exploration: EngineeringReport = { ...passed, config: { ...passed.config, span_cm: 20 }, goal_met: false };
    vi.mocked(labApi.run).mockResolvedValue(exploration);
    render(<EngineeringLab onReport={vi.fn()}/>);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Пролёт, см" }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Усилить слоями" }));
    fireEvent.click(runButton());
    await screen.findByRole("heading", { name: "Мост выдержал нагрузку" });
    expect(screen.getByText("Учебная задача пока не выполнена")).toBeTruthy();
    expect(screen.queryByText("Учебная задача выполнена", { exact: true })).toBeNull();
    expect(labApi.run).toHaveBeenCalledExactlyOnceWith(exploration.config);
  });

  it("restores an existing report and its configuration without another API call", () => {
    const initial: EngineeringReport = { ...passed, config: { ...passed.config, span_cm: 55, width_cm: 15, layers: 2, load_g: 800, orientation: "edge" } };
    const notify = vi.fn();
    render(<EngineeringLab initialReport={initial} onReport={notify}/>);
    expect((screen.getByRole("spinbutton", { name: "Пролёт, см" }) as HTMLInputElement).value).toBe("55");
    expect((screen.getByRole("spinbutton", { name: "Ширина полосы, см" }) as HTMLInputElement).value).toBe("15");
    expect((screen.getByRole("spinbutton", { name: "Нагрузка, г" }) as HTMLInputElement).value).toBe("800");
    expect(screen.getByRole("button", { name: "На ребро", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "Мост выдержал нагрузку" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(labApi.run).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("validates empty, excessive, negative and fractional layer values instead of sending them", () => {
    const notify = vi.fn();
    render(<EngineeringLab initialReport={passed} onReport={notify}/>);
    const field = screen.getByRole("spinbutton", { name: "Количество слоёв" });
    for (const value of ["", "999999999999999999999", "-1", "2.5"]) {
      fireEvent.change(field, { target: { value } });
      expect((runButton() as HTMLButtonElement).disabled).toBe(true);
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByRole("alert")).toBeTruthy();
    }
    expect(screen.queryByRole("heading", { name: "Мост выдержал нагрузку" })).toBeNull();
    expect(notify).toHaveBeenLastCalledWith(null);
    expect(labApi.run).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "3" } });
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
    expect(field.getAttribute("aria-invalid")).toBe("false");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["Пролёт, см", "81"], ["Пролёт, см", "19"],
    ["Ширина полосы, см", "21"], ["Ширина полосы, см", "3"],
    ["Нагрузка, г", "2001"], ["Нагрузка, г", "49"],
  ])("enforces the configured range of %s for %s", (name, value) => {
    render(<EngineeringLab onReport={vi.fn()}/>);
    fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("Введи число от");
    fireEvent.click(runButton());
    expect(labApi.run).not.toHaveBeenCalled();
  });

  it("provides edge orientation and reset presets without silently running an experiment", () => {
    render(<EngineeringLab onReport={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button", { name: "Поставить на ребро" }));
    expect(screen.getByRole("button", { name: "На ребро", exact: true }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Усилить слоями" }));
    fireEvent.click(screen.getByRole("button", { name: "Тонкая балка" }));
    expect(screen.getByRole("button", { name: "Плашмя", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("spinbutton", { name: "Количество слоёв" }) as HTMLInputElement).value).toBe("1");
    expect(labApi.run).not.toHaveBeenCalled();
  });

  it("locks parameters during a test and deduplicates rapid repeated runs", async () => {
    let finish!: (report: EngineeringReport) => void;
    vi.mocked(labApi.run).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<EngineeringLab onReport={vi.fn()}/>);
    const run = runButton();
    act(() => { fireEvent.click(run); fireEvent.click(run); });
    expect(labApi.run).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Испытываем мост…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("spinbutton", { name: "Пролёт, см" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "Нагрузка, г: ползунок" }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Вычисляем прогиб");
    await act(async () => finish(failed));
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps parameters after a server error and allows an explicit retry", async () => {
    const selected: EngineeringReport = { ...passed, config: { ...passed.config, width_cm: 12 } };
    vi.mocked(labApi.run).mockRejectedValueOnce(new Error("Сервер недоступен. Повтори испытание.")).mockResolvedValue(selected);
    const notify = vi.fn();
    render(<EngineeringLab onReport={notify}/>);
    fireEvent.click(screen.getByRole("button", { name: "Усилить слоями" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Ширина полосы, см" }), { target: { value: "12" } });
    fireEvent.click(runButton());
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Сервер недоступен. Повтори испытание.");
    expect(screen.queryByRole("table")).toBeNull();
    expect((screen.getByRole("spinbutton", { name: "Ширина полосы, см" }) as HTMLInputElement).value).toBe("12");
    expect(notify).toHaveBeenLastCalledWith(null);
    fireEvent.click(runButton());
    await screen.findByRole("heading", { name: "Мост выдержал нагрузку" });
    expect(vi.mocked(labApi.run).mock.calls).toEqual([[selected.config], [selected.config]]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notify).toHaveBeenLastCalledWith(selected);
  });

  it("keeps only the last five actual server reports in comparison order", async () => {
    vi.mocked(labApi.run).mockImplementation(async input => ({ ...failed, config: input as EngineeringConfig, summary: `Испытание слоя ${"layers" in input ? input.layers : ""}` }));
    render(<EngineeringLab onReport={vi.fn()}/>);
    for (let layers = 1; layers <= 6; layers++) {
      fireEvent.change(screen.getByRole("spinbutton", { name: "Количество слоёв" }), { target: { value: String(layers) } });
      fireEvent.click(runButton());
      await screen.findByText(`Испытание слоя ${layers}`);
    }
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(6);
    expect(rows.slice(1).map(row => within(row).getAllByRole("cell")[0].textContent)).toEqual(["6", "5", "4", "3", "2"]);
    expect(labApi.run).toHaveBeenCalledTimes(6);
  });

  it("discards a result that completes after leaving the laboratory", async () => {
    let finish!: (report: EngineeringReport) => void;
    vi.mocked(labApi.run).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const notify = vi.fn();
    const view = render(<EngineeringLab onReport={notify}/>);
    fireEvent.click(runButton());
    notify.mockClear();
    view.unmount();
    await act(async () => finish(failed));
    expect(notify).not.toHaveBeenCalled();
  });

  it("rejects a response from a different lab without saving it as a bridge result", async () => {
    const programming: ProgrammingReport = {
      kind: "programming", config: { kind: "programming", challenge: "delivery", code: "forward()" }, success: true,
      summary: "Робот дошёл", metrics: [], grid: { size: 5, start: { x: 0, y: 0, direction: "east" }, goal: { x: 1, y: 0 }, obstacles: [] }, trace: [], steps: 1, reason: "goal",
    };
    vi.mocked(labApi.run).mockResolvedValue(programming);
    const notify = vi.fn();
    render(<EngineeringLab onReport={notify}/>);
    fireEvent.click(runButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("другой лаборатории"));
    expect(notify).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("table")).toBeNull();
  });
});
