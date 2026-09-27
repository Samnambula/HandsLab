import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MediaAttachment } from "../src/mediaApi";

const attachment: MediaAttachment = { id: "media-1", attempt_id: "attempt-1", filename: "Опыт.png", mime_type: "image/png", size_bytes: 24, kind: "image", created_at: "2026-09-27T10:00:00Z", url: "/api/media/media-1" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

class FakeXHR {
  static instances: FakeXHR[] = [];
  withCredentials = false;
  timeout = 0;
  status = 0;
  responseText = "";
  upload = { onprogress: null as ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open = vi.fn();
  setRequestHeader = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort?.());
  constructor() { FakeXHR.instances.push(this); }
  respond(value: unknown, status = 201) {
    this.status = status;
    this.responseText = JSON.stringify(value);
    this.onload?.();
  }
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  FakeXHR.instances = [];
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
});
afterEach(() => vi.unstubAllGlobals());

it("lists and removes media with account cookies and safely encoded identifiers", async () => {
  localStorage.setItem("handslab_guest_token_v1", "unrelated-guest");
  const fetchMock = vi.fn().mockResolvedValueOnce(json([attachment])).mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  const { mediaApi } = await import("../src/mediaApi");
  await expect(mediaApi.list("attempt / номер")).resolves.toEqual([attachment]);
  await expect(mediaApi.remove("media / номер")).resolves.toBeUndefined();
  expect(fetchMock.mock.calls[0][0]).toBe(`/api/attempts/${encodeURIComponent("attempt / номер")}/media`);
  expect(fetchMock.mock.calls[0][1].method).toBe("GET");
  expect(fetchMock.mock.calls[1][0]).toBe(`/api/media/${encodeURIComponent("media / номер")}/delete`);
  expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({});
  for (const [, options] of fetchMock.mock.calls) {
    expect(options.credentials).toBe("same-origin");
    expect(options.headers.Authorization).toBeUndefined();
  }
});

it("surfaces access errors for private media and announces an expired account session", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(json({ user: { id: "student", username: "student", display_name: "Ученик", role: "student" } }))
    .mockResolvedValueOnce(json({ detail: "Нет доступа к работе" }, 403))
    .mockResolvedValueOnce(json({ detail: "Войдите снова" }, 401));
  vi.stubGlobal("fetch", fetchMock);
  const expired = vi.fn();
  window.addEventListener("handslab:session-expired", expired);
  try {
    const { api } = await import("../src/api");
    const { mediaApi } = await import("../src/mediaApi");
    await api.session();
    await expect(mediaApi.list("other-attempt")).rejects.toThrow("Нет доступа");
    expect(expired).not.toHaveBeenCalled();
    await expect(mediaApi.remove("own-media")).rejects.toThrow("Сессия завершилась");
    expect(expired).toHaveBeenCalledTimes(1);
  } finally { window.removeEventListener("handslab:session-expired", expired); }
});

it("uploads raw binary with its MIME type, encoded filename, attempt and reusable upload id", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const file = new File(["png bytes"], "Мой опыт & итог.png", { type: "image/png" });
  const controller = new AbortController();
  const removeListener = vi.spyOn(controller.signal, "removeEventListener");
  const pending = mediaApi.upload("attempt / one", file, "reusable-request", vi.fn(), controller.signal);
  const xhr = FakeXHR.instances[0];
  expect(xhr.open).toHaveBeenCalledTimes(1);
  const [method, path] = xhr.open.mock.calls[0];
  expect(method).toBe("POST");
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/api/attempts/attempt%20%2F%20one/media");
  expect(url.searchParams.get("filename")).toBe(file.name);
  expect(url.searchParams.get("upload_id")).toBe("reusable-request");
  expect(xhr.withCredentials).toBe(true);
  expect(xhr.timeout).toBeGreaterThanOrEqual(60_000);
  expect(xhr.setRequestHeader).toHaveBeenCalledWith("Content-Type", "image/png");
  expect(xhr.send).toHaveBeenCalledWith(file);
  xhr.respond(attachment);
  await expect(pending).resolves.toEqual(attachment);
  expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
  controller.abort();
  expect(xhr.abort).not.toHaveBeenCalled();
});

it("reports computable upload progress while ignoring unknown totals and caps completion", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const progress = vi.fn();
  const pending = mediaApi.upload("attempt", new File(["mp4"], "clip.mp4", { type: "video/mp4" }), "request", progress, new AbortController().signal);
  const xhr = FakeXHR.instances[0];
  xhr.upload.onprogress?.({ lengthComputable: false, loaded: 30, total: 0 });
  xhr.upload.onprogress?.({ lengthComputable: true, loaded: 28, total: 100 });
  xhr.upload.onprogress?.({ lengthComputable: true, loaded: 101, total: 100 });
  expect(progress.mock.calls).toEqual([[28], [100]]);
  xhr.respond({ ...attachment, kind: "video" });
  await pending;
});

it("cancels an active transfer and does not start one for an already aborted signal", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const file = new File(["png"], "sample.png", { type: "image/png" });
  const controller = new AbortController();
  const pending = mediaApi.upload("attempt", file, "request", vi.fn(), controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await rejected;
  expect(FakeXHR.instances[0].abort).toHaveBeenCalledTimes(1);
  await expect(mediaApi.upload("attempt", file, "request", vi.fn(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(FakeXHR.instances).toHaveLength(1);
});

it("preserves upload identity on a retry after a network failure", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const file = new File(["png"], "sample.png", { type: "image/png" });
  const pending = mediaApi.upload("attempt", file, "same-upload-id", vi.fn(), new AbortController().signal);
  const rejected = expect(pending).rejects.toThrow("Связь с сервером прервалась");
  FakeXHR.instances[0].onerror?.();
  await rejected;
  const retry = mediaApi.upload("attempt", file, "same-upload-id", vi.fn(), new AbortController().signal);
  expect(FakeXHR.instances[1].open.mock.calls[0]).toEqual(FakeXHR.instances[0].open.mock.calls[0]);
  FakeXHR.instances[1].respond(attachment, 200);
  await expect(retry).resolves.toEqual(attachment);
});

it.each([
  [409, { detail: "К этой работе уже прикреплено 5 файлов" }, "уже прикреплено"],
  [413, null, "Файл слишком большой"],
  [422, { detail: [{ loc: ["file"], msg: "invalid" }] }, "Не удалось загрузить файл"],
  [403, { detail: "Задание закрыто" }, "Задание закрыто"],
])("reports upload rejection %i without treating it as a saved attachment", async (status, body, expected) => {
  const { mediaApi } = await import("../src/mediaApi");
  const pending = mediaApi.upload("attempt", new File(["png"], "sample.png", { type: "image/png" }), "request", vi.fn(), new AbortController().signal);
  const rejected = expect(pending).rejects.toThrow(expected);
  FakeXHR.instances[0].respond(body, status);
  await rejected;
});

it("announces expired session after a raw upload receives 401", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const expired = vi.fn();
  window.addEventListener("handslab:session-expired", expired);
  try {
    const pending = mediaApi.upload("attempt", new File(["png"], "sample.png", { type: "image/png" }), "request", vi.fn(), new AbortController().signal);
    const rejected = expect(pending).rejects.toThrow("Войдите снова");
    FakeXHR.instances[0].respond({ detail: "Войдите снова" }, 401);
    await rejected;
    expect(expired).toHaveBeenCalledTimes(1);
  } finally { window.removeEventListener("handslab:session-expired", expired); }
});

it("reports malformed success responses and upload timeouts", async () => {
  const { mediaApi } = await import("../src/mediaApi");
  const file = new File(["png"], "sample.png", { type: "image/png" });
  const pending = mediaApi.upload("attempt", file, "request", vi.fn(), new AbortController().signal);
  const malformed = expect(pending).rejects.toThrow("Не удалось прочитать ответ сервера");
  FakeXHR.instances[0].status = 200;
  FakeXHR.instances[0].responseText = "<html>proxy response</html>";
  FakeXHR.instances[0].onload?.();
  await malformed;
  const retried = mediaApi.upload("attempt", file, "request", vi.fn(), new AbortController().signal);
  const timeout = expect(retried).rejects.toThrow("Загрузка заняла слишком много времени");
  FakeXHR.instances[1].ontimeout?.();
  await timeout;
});

it("validates formats, empty content and exact image/video size boundaries before upload", async () => {
  const { validateMedia, IMAGE_LIMIT, VIDEO_LIMIT } = await import("../src/mediaApi");
  const sized = (name: string, type: string, size: number) => {
    const file = new File(["bytes"], name, { type });
    Object.defineProperty(file, "size", { value: size });
    return file;
  };
  expect(validateMedia(sized("x.png", "image/png", IMAGE_LIMIT))).toBeNull();
  expect(validateMedia(sized("x.jpg", "image/jpeg", IMAGE_LIMIT + 1))).toMatch("10 МБ");
  expect(validateMedia(sized("x.mp4", "video/mp4", VIDEO_LIMIT))).toBeNull();
  expect(validateMedia(sized("x.mov", "video/quicktime", VIDEO_LIMIT + 1))).toMatch("50 МБ");
  expect(validateMedia(new File([], "empty.webp", { type: "image/webp" }))).toMatch("пуст");
  expect(validateMedia(sized("x.svg", "image/svg+xml", 15))).toMatch("Выбери фото");
  expect(validateMedia(sized("x.gif", "image/gif", 15))).toMatch("Выбери фото");
  expect(validateMedia(sized("x.html", "text/html", 15))).toMatch("Выбери фото");
});

it("uses known extensions when a camera/browser omits MIME and keeps readable size labels", async () => {
  const { validateMedia, mediaMime, mediaSize } = await import("../src/mediaApi");
  for (const [extension, mime] of [["JPG", "image/jpeg"], ["jpeg", "image/jpeg"], ["PNG", "image/png"], ["WEBP", "image/webp"], ["mp4", "video/mp4"], ["webm", "video/webm"], ["MOV", "video/quicktime"]]) {
    const file = new File(["bytes"], `recording.${extension}`);
    expect(mediaMime(file)).toBe(mime);
    expect(validateMedia(file)).toBeNull();
  }
  expect(validateMedia(new File(["bytes"], "unknown.bin"))).toMatch("Выбери фото");
  expect(mediaSize(512)).toBe("1 КБ");
  expect(mediaSize(1024 * 1024)).toBe("1 МБ");
  expect(mediaSize(1.5 * 1024 * 1024)).toBe("1,5 МБ");
});
