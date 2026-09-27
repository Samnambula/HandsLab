import type { Experiment, Material } from "./types";
import type { MediaAttachment } from "./mediaApi";
import type { LabConfig, LabReport } from "./labApi";
export type Match = { x: Experiment; score: number; missing_materials: string[]; ready: boolean };
export type Attempt = { id: string; experiment_id: string; score: number; total: number; prediction: string; observation: string; created_at: string; media?: MediaAttachment[]; assignment_id?: string | null; assignment_closed?: boolean; lab_result?: LabReport | null };
export type Progress = { completed: string[]; count: number; level: string; badges: string[]; attempts?: Attempt[] };
export type Result = { attempt_id: string; score: number; total: number; correct_answers: number[] };
export type Account = { id: string; username: string; display_name: string; role: "student" | "teacher" };
export type Registration = { username: string; display_name: string; password: string; role: Account["role"] };
const key = "handslab_guest_token_v1";
let pending: Promise<string> | undefined;
let generation = 0;
let signedIn = false;

export function expireSession() {
  signedIn = false;
  window.dispatchEvent(new Event("handslab:session-expired"));
}

export async function request<T>(path: string, body?: unknown, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
  } catch { throw new Error("Нет связи с сервером. Проверь подключение и попробуй ещё раз."); }
  if (!response.ok) {
    let detail: unknown;
    try { detail = (await response.json()).detail; } catch { /* Proxy errors can have no JSON body. */ }
    if (response.status === 401 && signedIn && !path.startsWith("/auth/")) {
      expireSession();
      throw new Error("Сессия завершилась. Войди в аккаунт снова.");
    }
    const fallback = response.status === 401
      ? "Гостевой доступ недействителен. Войди в аккаунт, если уже зарегистрирован."
      : "Сервер не смог выполнить запрос. Попробуй ещё раз.";
    throw new Error(typeof detail === "string" ? detail : response.status === 422
      ? "Проверь введённые данные и попробуй ещё раз." : fallback);
  }
  if (response.status === 204) return undefined as T;
  try { return await response.json(); }
  catch { throw new Error("Сервер вернул некорректный ответ. Попробуй ещё раз."); }
}

function forgetGuest() {
  generation++;
  pending = undefined;
  try { localStorage.removeItem(key); } catch { /* Account access uses an HttpOnly cookie. */ }
}

function notifyOtherTabs() {
  try { localStorage.setItem("handslab_session_revision", crypto.randomUUID()); } catch { /* Cookie sessions still work without localStorage. */ }
}

async function guestToken(): Promise<string> {
  let saved: string | null;
  try { saved = localStorage.getItem(key); }
  catch { throw new Error("Разреши хранение данных в браузере, чтобы сохранять гостевой прогресс, или войди в аккаунт."); }
  if (saved) return saved;
  if (!pending) {
    const started = generation;
    pending = request<{token: string}>("/guests", {}).then(r => {
      if (generation === started) {
        try { localStorage.setItem(key, r.token); }
        catch { throw new Error("Не удалось сохранить гостевой доступ. Разреши хранение данных в браузере."); }
      }
      return r.token;
    }).finally(() => { if (generation === started) pending = undefined; });
  }
  return pending;
}

async function identityToken() { return signedIn ? undefined : guestToken(); }
async function useAccount(result: {user: Account}) {
  signedIn = true;
  forgetGuest();
  notifyOtherTabs();
  return result.user;
}

export const api = {
  materials: () => request<Material[]>("/materials"),
  experiments: () => request<Experiment[]>("/experiments"),
  match: (materials: string[], age: number) => request<Match[]>("/match", {materials, age}),
  progress: async () => request<Progress>("/progress", undefined, await identityToken()),
  submit: async (id: string, answers: number[], prediction: string, observation: string, submission_id: string, assignment_id?: string, lab?: LabConfig) =>
    request<Result>(`/experiments/${encodeURIComponent(id)}/submit`, {answers, prediction, observation, submission_id, ...(assignment_id ? {assignment_id} : {}), ...(lab ? {lab} : {})}, await identityToken()),
  session: async () => {
    const result = await request<{user: Account | null}>("/auth/me");
    signedIn = result.user !== null;
    return result.user;
  },
  register: async (data: Registration) => {
    // Attach the existing guest only; blocked localStorage must not prevent account creation.
    let guest: string | undefined;
    if (pending) guest = await pending;
    else { try { guest = localStorage.getItem(key) ?? undefined; } catch { /* No accessible guest. */ } }
    return useAccount(await request<{user: Account}>("/auth/register", data, guest));
  },
  login: async (username: string, password: string) =>
    useAccount(await request<{user: Account}>("/auth/login", {username, password})),
  logout: async () => {
    await request<void>("/auth/logout", {});
    signedIn = false;
    forgetGuest();
    notifyOtherTabs();
  },
};
