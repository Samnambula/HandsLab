import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import App from "../src/App";
import { api, type Account } from "../src/api";
import { schoolApi } from "../src/schoolApi";
import { accountGuideKey, VISITOR_GUIDE_KEY } from "../src/onboarding";
import data from "../backend/app/data/catalog.json";
import type { Experiment } from "../src/types";

vi.mock("../src/api", () => ({ api: {
  experiments: vi.fn(), materials: vi.fn(), progress: vi.fn(), match: vi.fn(), submit: vi.fn(),
  session: vi.fn(), register: vi.fn(), login: vi.fn(), logout: vi.fn(),
} }));
vi.mock("../src/schoolApi", async importOriginal => {
  const original = await importOriginal<typeof import("../src/schoolApi")>();
  return { ...original, schoolApi: {
    teacher: vi.fn(), student: vi.fn(), createClass: vi.fn(), rotateCode: vi.fn(), createAssignment: vi.fn(),
    setAssignmentState: vi.fn(), feedback: vi.fn(), createPlan: vi.fn(), deletePlan: vi.fn(), join: vi.fn(),
  } };
});

const student: Account = { id: "guide-student", username: "guide_student", display_name: "Ученица для проверки", role: "student" };
const teacher: Account = { id: "guide-teacher", username: "guide_teacher", display_name: "Учитель для проверки", role: "teacher" };
const hint = () => screen.queryByRole("region", { name: "Подсказка" });
const help = () => screen.getByRole("button", { name: "Показать подсказки", exact: true });
const skip = () => fireEvent.click(screen.getByRole("button", { name: "Пропустить подсказки", exact: true }));
const flush = async () => { await act(async () => { await Promise.resolve(); }); };
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.useFakeTimers();
  vi.mocked(api.experiments).mockResolvedValue(data.experiments as Experiment[]);
  vi.mocked(api.materials).mockResolvedValue(data.materials);
  vi.mocked(api.progress).mockResolvedValue({ completed: [], count: 0, level: "Исследователь", badges: [], attempts: [] });
  vi.mocked(api.match).mockResolvedValue([]);
  vi.mocked(api.session).mockResolvedValue(null);
  vi.mocked(api.logout).mockResolvedValue(undefined);
  vi.mocked(schoolApi.teacher).mockResolvedValue({ classes: [], assignments: [], results: [], plans: [] });
  vi.mocked(schoolApi.student).mockResolvedValue({ classes: [], assignments: [] });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 80, y: 100, top: 100, left: 80, right: 280, bottom: 144, width: 200, height: 44, toJSON: () => ({}),
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function renderReady() {
  const view = render(<App/>);
  await flush();
  return view;
}

function fillRegistration(account: Account) {
  fireEvent.click(screen.getByRole("radio", { name: account.role === "teacher" ? "Учитель" : "Ученик", exact: true }));
  fireEvent.change(screen.getByLabelText("Как тебя называть"), { target: { value: account.display_name } });
  fireEvent.change(screen.getByLabelText("Логин"), { target: { value: account.username } });
  fireEvent.change(screen.getByLabelText("Пароль", { exact: true }), { target: { value: "guide_password" } });
  fireEvent.change(screen.getByLabelText("Повтори пароль"), { target: { value: "guide_password" } });
}

async function registerFromHome(account: Account) {
  vi.mocked(api.register).mockResolvedValueOnce(account);
  fireEvent.click(screen.getByRole("button", { name: "Войти", exact: true }));
  fillRegistration(account);
  fireEvent.click(screen.getByRole("button", { name: "Зарегистрироваться" }));
  await flush();
  expect(screen.getByRole("heading", { name: account.display_name, exact: true })).toBeTruthy();
}

function finishTour() {
  let remaining = 8;
  while (hint() && remaining-- > 0) {
    const card = within(hint()!);
    fireEvent.click(card.queryByRole("button", { name: "Далее", exact: true }) ?? card.getByRole("button", { name: "Понятно", exact: true }));
  }
  expect(hint()).toBeNull();
}

describe("first visitor onboarding in the real application", () => {
  it("waits for account readiness and 600 ms before showing the first hint without taking focus", async () => {
    let restore!: (value: Account | null) => void;
    vi.mocked(api.session).mockReturnValue(new Promise(resolve => { restore = resolve; }));
    await renderReady();
    await advance(1200);
    expect(hint()).toBeNull();
    expect(localStorage.getItem(VISITOR_GUIDE_KEY)).toBeNull();
    await act(async () => restore(null));
    const catalog = screen.getByRole("button", { name: "Эксперименты", exact: true });
    catalog.focus();
    await advance(599);
    expect(hint()).toBeNull();
    await advance(1);
    expect(within(hint()!).getByRole("heading", { name: "Начни с того, что под рукой" })).toBeTruthy();
    expect(document.activeElement).toBe(catalog);
    expect(localStorage.getItem(VISITOR_GUIDE_KEY)).toBe("seen");
    expect(api.register).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it.each(["skip", "finish"] as const)("remembers %s across a reload and permits manual replay", async action => {
    const first = await renderReady();
    await advance(600);
    expect(hint()).toBeTruthy();
    if (action === "skip") skip(); else finishTour();
    expect(hint()).toBeNull();
    first.unmount();
    await renderReady();
    await advance(900);
    expect(hint()).toBeNull();
    fireEvent.click(help());
    expect(within(hint()!).getByRole("heading", { name: "Начни с того, что под рукой" })).toBeTruthy();
    fireEvent.click(within(hint()!).getByRole("button", { name: "Далее", exact: true }));
    expect(within(hint()!).getByRole("heading", { name: "Исследуй без оборудования" })).toBeTruthy();
    skip();
    expect(hint()).toBeNull();
    expect(api.register).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it("cancels the delayed welcome when the visitor starts browsing before it opens", async () => {
    await renderReady();
    await advance(300);
    fireEvent.click(screen.getByRole("button", { name: "Эксперименты", exact: true }));
    await advance(1000);
    expect(screen.getByRole("heading", { name: "Эксперименты", exact: true })).toBeTruthy();
    expect(hint()).toBeNull();
    expect(localStorage.getItem(VISITOR_GUIDE_KEY)).toBe("seen");
    fireEvent.click(screen.getByRole("button", { name: "Главная", exact: true }));
    await advance(800);
    expect(hint()).toBeNull();
  });

  it("keeps browsing and manual help usable when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage disabled"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage disabled"); });
    await renderReady();
    await advance(600);
    expect(hint()).toBeTruthy();
    skip();
    fireEvent.click(screen.getByRole("button", { name: "Эксперименты", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Главная", exact: true }));
    await advance(800);
    expect(hint()).toBeNull();
    fireEvent.click(help());
    expect(hint()).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(hint()).toBeNull();
  });
});

describe("registration and role-specific onboarding", () => {
  it.each([student, teacher])("starts the correct guide immediately after successful $role registration", async account => {
    await renderReady();
    await registerFromHome(account);
    const title = account.role === "teacher" ? "Начни с класса" : "Присоединись к своему классу";
    expect(within(hint()!).getByRole("heading", { name: title })).toBeTruthy();
    expect(localStorage.getItem(accountGuideKey(account))).toBe("seen");
    expect(localStorage.getItem(VISITOR_GUIDE_KEY)).toBe("seen");
    expect(screen.queryByRole("heading", { name: account.role === "teacher" ? "Присоединись к своему классу" : "Начни с класса" })).toBeNull();
    finishTour();
    expect(screen.getByRole("heading", { name: account.display_name, exact: true })).toBeTruthy();
    expect(schoolApi.createClass).not.toHaveBeenCalled();
    expect(schoolApi.createAssignment).not.toHaveBeenCalled();
    expect(schoolApi.join).not.toHaveBeenCalled();
    expect(schoolApi.teacher).not.toHaveBeenCalled();
    expect(schoolApi.student).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
    fireEvent.click(help());
    expect(within(hint()!).getByRole("heading", { name: title })).toBeTruthy();
  });

  it.each(["login", "restored-session"] as const)("does not treat %s or empty progress as a new registration", async mode => {
    if (mode === "restored-session") vi.mocked(api.session).mockResolvedValue(teacher);
    else vi.mocked(api.login).mockResolvedValue(teacher);
    await renderReady();
    if (mode === "login") {
      fireEvent.click(screen.getByRole("button", { name: "Войти", exact: true }));
      fireEvent.click(screen.getByRole("button", { name: "Вход", exact: true }));
      fireEvent.change(screen.getByLabelText("Логин"), { target: { value: teacher.username } });
      fireEvent.change(screen.getByLabelText("Пароль", { exact: true }), { target: { value: "guide_password" } });
      fireEvent.click(screen.getByRole("button", { name: "Войти в аккаунт", exact: true }));
      await flush();
    } else fireEvent.click(screen.getByRole("button", { name: /Мой кабинет/ }));
    await advance(900);
    expect(screen.getByRole("heading", { name: teacher.display_name, exact: true })).toBeTruthy();
    expect(hint()).toBeNull();
    expect(localStorage.getItem(accountGuideKey(teacher))).toBeNull();
    expect(api.register).not.toHaveBeenCalled();
  });

  it("does not start the role guide after a rejected registration and starts it after successful correction", async () => {
    vi.mocked(api.register).mockRejectedValueOnce(new Error("Этот логин занят.")).mockResolvedValue(student);
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Войти", exact: true }));
    fillRegistration(student);
    fireEvent.click(screen.getByRole("button", { name: "Зарегистрироваться", exact: true }));
    await flush();
    expect(screen.getByRole("alert").textContent).toBe("Этот логин занят.");
    expect(hint()).toBeNull();
    expect(localStorage.getItem(accountGuideKey(student))).toBeNull();
    fireEvent.change(screen.getByLabelText("Логин"), { target: { value: "corrected_student" } });
    fireEvent.click(screen.getByRole("button", { name: "Зарегистрироваться", exact: true }));
    await flush();
    expect(within(hint()!).getByRole("heading", { name: "Присоединись к своему классу" })).toBeTruthy();
    expect(api.register).toHaveBeenCalledTimes(2);
  });

  it("keeps guide completion separate for two accounts using the same browser", async () => {
    await renderReady();
    await registerFromHome(teacher);
    skip();
    fireEvent.click(screen.getByRole("button", { name: "Выйти из аккаунта", exact: true }));
    await flush();
    await registerFromHome(student);
    expect(within(hint()!).getByRole("heading", { name: "Присоединись к своему классу" })).toBeTruthy();
    expect(localStorage.getItem(accountGuideKey(teacher))).toBe("seen");
    expect(localStorage.getItem(accountGuideKey(student))).toBe("seen");
    expect(screen.queryByRole("heading", { name: "Начни с класса" })).toBeNull();
  });

  it("removes a guide while another tab changes the account and shows only the new role on manual help", async () => {
    await renderReady();
    await registerFromHome(teacher);
    let restore!: (account: Account | null) => void;
    vi.mocked(api.session).mockReturnValueOnce(new Promise(resolve => { restore = resolve; }));
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "handslab_session_revision", newValue: "changed-account" })));
    expect(hint()).toBeNull();
    expect(screen.queryByRole("heading", { name: teacher.display_name, exact: true })).toBeNull();
    await act(async () => restore(student));
    expect(hint()).toBeNull();
    fireEvent.click(help());
    expect(within(hint()!).getByRole("heading", { name: "Присоединись к своему классу" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Начни с класса" })).toBeNull();
  });
});

describe("contextual help without interrupting classroom work", () => {
  it("keeps the teacher's class form, screen and focus intact while help is open and dismissed", async () => {
    vi.mocked(api.session).mockResolvedValue(teacher);
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Мои классы", exact: true }));
    await flush();
    const className = screen.getByLabelText("Название класса") as HTMLInputElement;
    fireEvent.change(className, { target: { value: "Незаконченный класс 7Б" } });
    className.focus();
    fireEvent.click(help());
    expect(within(hint()!).getByRole("heading", { name: "Четыре раздела для уроков" })).toBeTruthy();
    expect(screen.getByLabelText("Название класса")).toBe(className);
    expect(className.value).toBe("Незаконченный класс 7Б");
    expect(document.activeElement).toBe(className);
    fireEvent.click(within(hint()!).getByRole("button", { name: "Далее", exact: true }));
    expect(within(hint()!).getByRole("heading", { name: "Проверяй новые работы" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(hint()).toBeNull();
    expect(screen.getByLabelText("Название класса")).toBe(className);
    expect(className.value).toBe("Незаконченный класс 7Б");
    expect(schoolApi.teacher).toHaveBeenCalledTimes(1);
    expect(schoolApi.createClass).not.toHaveBeenCalled();
    expect(schoolApi.createAssignment).not.toHaveBeenCalled();
  });

  it("allows a deliberate onboarding action to open the actual student join form without joining automatically", async () => {
    await renderReady();
    await registerFromHome(student);
    fireEvent.click(within(hint()!).getByRole("button", { name: "Ввести код класса", exact: true }));
    await flush();
    expect(hint()).toBeNull();
    expect(screen.getByLabelText("Код класса")).toBeTruthy();
    expect(schoolApi.student).toHaveBeenCalledTimes(1);
    expect(schoolApi.join).not.toHaveBeenCalled();
  });
});
