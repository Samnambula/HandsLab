import { expireSession, request } from "./api";

export type MediaAttachment = {
  id: string; attempt_id: string; filename: string; mime_type: string;
  size_bytes: number; kind: "image" | "video"; created_at: string; url: string;
};
export const MEDIA_LIMIT = 5;
export const IMAGE_LIMIT = 10 * 1024 * 1024;
export const VIDEO_LIMIT = 50 * 1024 * 1024;
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,.jpg,.jpeg,.png,.webp,.mp4,.webm,.mov";
const mimeByExtension: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };

export function mediaMime(file: File) { return file.type || mimeByExtension[file.name.split(".").pop()?.toLowerCase() ?? ""] || ""; }
export function validateMedia(file: File): string | null {
  const mime = mediaMime(file);
  if (!Object.values(mimeByExtension).includes(mime)) return "Выбери фото JPG, PNG, WebP или видео MP4, WebM, MOV.";
  if (!file.size) return "Этот файл пуст. Выбери другой файл.";
  if (file.size > (mime.startsWith("image/") ? IMAGE_LIMIT : VIDEO_LIMIT)) return mime.startsWith("image/") ? "Фото должно быть не больше 10 МБ." : "Видео должно быть не больше 50 МБ.";
  return null;
}
export function mediaSize(bytes: number) { return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / (1024 * 1024)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`; }

export const mediaApi = {
  list: (attemptId: string) => request<MediaAttachment[]>(`/attempts/${encodeURIComponent(attemptId)}/media`),
  remove: (id: string) => request<void>(`/media/${encodeURIComponent(id)}/delete`, {}),
  upload: (attemptId: string, file: File, uploadId: string, onProgress: (percent: number) => void, signal: AbortSignal): Promise<MediaAttachment> => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("Загрузка отменена", "AbortError")); return; }
    const xhr = new XMLHttpRequest();
    const params = new URLSearchParams({ filename: file.name, upload_id: uploadId });
    xhr.open("POST", `/api/attempts/${encodeURIComponent(attemptId)}/media?${params}`);
    xhr.withCredentials = true;
    xhr.timeout = 10 * 60 * 1000;
    xhr.setRequestHeader("Content-Type", mediaMime(file));
    const abort = () => xhr.abort();
    const finish = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.min(100, Math.round(event.loaded / event.total * 100))); };
    xhr.onload = () => {
      finish();
      let value: unknown;
      try { value = JSON.parse(xhr.responseText); } catch { /* Proxy failures can return HTML. */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (value && typeof value === "object" && "id" in value && "url" in value) resolve(value as MediaAttachment);
        else reject(new Error("Не удалось прочитать ответ сервера. Повтори загрузку."));
      } else {
        if (xhr.status === 401) expireSession();
        const detail = value && typeof value === "object" && "detail" in value ? value.detail : undefined;
        reject(new Error(typeof detail === "string" ? detail : xhr.status === 413 ? "Файл слишком большой." : "Не удалось загрузить файл. Попробуй ещё раз."));
      }
    };
    xhr.onerror = () => { finish(); reject(new Error("Связь с сервером прервалась. Повтори загрузку.")); };
    xhr.ontimeout = () => { finish(); reject(new Error("Загрузка заняла слишком много времени. Попробуй файл поменьше или повтори загрузку.")); };
    xhr.onabort = () => { finish(); reject(new DOMException("Загрузка отменена", "AbortError")); };
    xhr.send(file);
  }),
};
