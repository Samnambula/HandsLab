// Copy to frontend src/api.ts. Uses the existing src/types.ts.
import type { Experiment } from "./types";

export type ApiExperiment = Omit<Experiment, "quiz"> & {
  quiz: { q: string; options: string[] }[];
};
type Progress = {
  completed: string[]; count: number; level: string; badges: string[];
  attempts: { id: string; experiment_id: string; score: number; total: number;
    prediction: string; observation: string; created_at: string }[];
};
const base = "http://localhost:8000"; // Replace for deployment.
const key = "handslab_guest_token_v1";
let pendingGuest: Promise<string> | undefined;

async function request<T>(path: string, method = "GET", body?: unknown, token?: string): Promise<T> {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`API ${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

async function guestToken(): Promise<string> {
  const saved = localStorage.getItem(key);
  if (saved) return saved;
  if (!pendingGuest) pendingGuest = request<{token: string}>("/api/guests", "POST")
    .then(({token}) => { localStorage.setItem(key, token); return token; })
    .finally(() => { pendingGuest = undefined; });
  return pendingGuest;
}

export const api = {
  materials: () => request<{id: string; label: string}[]>("/api/materials"),
  experiments: (age: number, search = "") => request<ApiExperiment[]>(`/api/experiments?age=${age}&search=${encodeURIComponent(search)}`),
  match: (materials: string[], age: number) => request<{x: ApiExperiment; score: number; missing_materials: string[]; ready: boolean}[]>("/api/match", "POST", {materials, age}),
  progress: async () => request<Progress>("/api/progress", "GET", undefined, await guestToken()),
  submit: async (id: string, answers: number[], prediction = "", observation = "") =>
    request<{attempt_id: string; score: number; total: number; correct_answers: number[]}>(
      `/api/experiments/${encodeURIComponent(id)}/submit`, "POST", {answers, prediction, observation}, await guestToken()),
};
