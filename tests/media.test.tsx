import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ResultMedia, { MediaGallery } from "../src/components/ResultMedia";
import { IMAGE_LIMIT, VIDEO_LIMIT, mediaApi, type MediaAttachment } from "../src/mediaApi";

vi.mock("../src/mediaApi", async importOriginal => {
  const original = await importOriginal<typeof import("../src/mediaApi")>();
  return { ...original, mediaApi: { list: vi.fn(), upload: vi.fn(), remove: vi.fn() } };
});

const mediaId = "1fbfc095-b46e-47a0-a120-a19f9d00dfe1";
const photo: MediaAttachment = { id: mediaId, attempt_id: "attempt-1", filename: "Мой опыт.png", mime_type: "image/png", size_bytes: 24, kind: "image", created_at: "2026-09-27T10:00:00Z", url: `/api/media/${mediaId}` };
const video: MediaAttachment = { ...photo, id: "2fbfc095-b46e-47a0-a120-a19f9d00dfe2", filename: "Реакция.mp4", mime_type: "video/mp4", kind: "video", url: "/api/media/2fbfc095-b46e-47a0-a120-a19f9d00dfe2" };
const file = () => new File(["image bytes"], photo.filename, { type: "image/png" });
const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  createObjectURL.mockReturnValue("blob:local-preview");
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  vi.mocked(mediaApi.list).mockResolvedValue([]);
  vi.mocked(mediaApi.remove).mockResolvedValue(undefined);
  vi.mocked(mediaApi.upload).mockResolvedValue(photo);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function readyInput() {
  const input = screen.getByLabelText("Добавить фото или видео") as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  return screen.getByLabelText("Добавить фото или видео") as HTMLInputElement;
}

describe("student result attachments", () => {
  it("previews a selected file without uploading, reports progress and prevents duplicate submission", async () => {
    let finish!: (value: MediaAttachment) => void;
    let progress!: (percent: number) => void;
    vi.mocked(mediaApi.upload).mockImplementation((_attempt, _file, _uploadId, onProgress) => {
      progress = onProgress;
      return new Promise(resolve => { finish = resolve; });
    });
    const changed = vi.fn();
    render(<ResultMedia attemptId="attempt-1" editable sharedWithTeacher onChanged={changed}/>);
    expect(screen.getByText(/Учитель этого класса увидит/)).toBeTruthy();
    const selectedFile = file();
    fireEvent.change(await readyInput(), { target: { files: [selectedFile] } });
    expect(screen.getByRole("img", { name: `Предпросмотр: ${photo.filename}` }).getAttribute("src")).toBe("blob:local-preview");
    expect(mediaApi.upload).not.toHaveBeenCalled();
    const submit = screen.getByRole("button", { name: "Загрузить файл", exact: true });
    act(() => { fireEvent.click(submit); fireEvent.click(submit); });
    expect(mediaApi.upload).toHaveBeenCalledTimes(1);
    expect(vi.mocked(mediaApi.upload).mock.calls[0].slice(0, 2)).toEqual(["attempt-1", selectedFile]);
    expect(vi.mocked(mediaApi.upload).mock.calls[0][2]).toMatch(/^[0-9a-f-]{36}$/i);
    act(() => progress(43));
    expect(screen.getByRole("progressbar", { name: "Загрузка файла" }).getAttribute("aria-valuenow")).toBe("43");
    act(() => progress(100));
    expect(screen.getByText("Сохраняем на сервере…")).toBeTruthy();
    expect(screen.queryByText("Файл прикреплён к результату.")).toBeNull();
    await act(async () => finish(photo));
    expect(screen.getByText("Файл прикреплён к результату.")).toBeTruthy();
    expect(screen.getByRole("img", { name: `Результат опыта: ${photo.filename}` }).getAttribute("src")).toBe(photo.url);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("img", { name: `Предпросмотр: ${photo.filename}` })).toBeNull();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview");
  });

  it("cancels an upload and retries the same file with the same idempotency key", async () => {
    let finish!: (value: MediaAttachment) => void;
    vi.mocked(mediaApi.upload).mockImplementation((_attempt, _file, _id, _progress, signal) => new Promise((resolve, reject) => {
      finish = resolve;
      signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
    }));
    render(<ResultMedia attemptId="attempt-1" editable/>);
    fireEvent.change(await readyInput(), { target: { files: [file()] } });
    fireEvent.click(screen.getByRole("button", { name: "Загрузить файл", exact: true }));
    const first = vi.mocked(mediaApi.upload).mock.calls[0];
    fireEvent.click(screen.getByRole("button", { name: "Отменить загрузку" }));
    expect(await screen.findByText(/Загрузка отменена/)).toBeTruthy();
    expect(first[4].aborted).toBe(true);
    expect(screen.getByRole("img", { name: `Предпросмотр: ${photo.filename}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Загрузить файл", exact: true }));
    const retry = vi.mocked(mediaApi.upload).mock.calls[1];
    expect(retry[1]).toBe(first[1]);
    expect(retry[2]).toBe(first[2]);
    expect(retry[4]).not.toBe(first[4]);
    expect(retry[4].aborted).toBe(false);
    await act(async () => finish(photo));
    expect(screen.getAllByRole("img", { name: `Результат опыта: ${photo.filename}` })).toHaveLength(1);
  });

  it("retries a network failure without duplicating the file and tolerates a journal refresh failure", async () => {
    vi.mocked(mediaApi.upload).mockRejectedValueOnce(new Error("Связь прервалась")).mockResolvedValue(photo);
    const changed = vi.fn().mockRejectedValue(new Error("progress unavailable"));
    render(<ResultMedia attemptId="attempt-1" editable onChanged={changed}/>);
    fireEvent.change(await readyInput(), { target: { files: [file()] } });
    fireEvent.click(screen.getByRole("button", { name: "Загрузить файл", exact: true }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Связь прервалась");
    fireEvent.click(screen.getByRole("button", { name: "Загрузить файл", exact: true }));
    expect(await screen.findByText(/Журнал пока не обновился/)).toBeTruthy();
    const calls = vi.mocked(mediaApi.upload).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1][2]).toBe(calls[0][2]);
    expect(screen.getAllByRole("link", { name: `Скачать ${photo.filename}` })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Загрузить файл", exact: true })).toBeNull();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("rejects unsupported, oversized and empty files before preview or network access", async () => {
    render(<ResultMedia attemptId="attempt-1" editable/>);
    await readyInput();
    const tooLargePhoto = file();
    Object.defineProperty(tooLargePhoto, "size", { value: IMAGE_LIMIT + 1 });
    const tooLargeVideo = new File(["video"], "long.mp4", { type: "video/mp4" });
    Object.defineProperty(tooLargeVideo, "size", { value: VIDEO_LIMIT + 1 });
    for (const [candidate, expected] of [
      [new File(["svg"], "image.svg", { type: "image/svg+xml" }), "Выбери фото"],
      [tooLargePhoto, "10 МБ"],
      [tooLargeVideo, "50 МБ"],
      [new File([], "empty.png", { type: "image/png" }), "пуст"],
    ] as const) {
      fireEvent.change(screen.getByLabelText("Добавить фото или видео"), { target: { files: [candidate] } });
      expect(screen.getByRole("alert").textContent).toContain(expected);
      expect(screen.queryByRole("button", { name: "Загрузить файл", exact: true })).toBeNull();
    }
    expect(mediaApi.upload).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("clears a chosen file and releases its preview without uploading", async () => {
    render(<ResultMedia attemptId="attempt-1" editable/>);
    fireEvent.change(await readyInput(), { target: { files: [file()] } });
    fireEvent.click(screen.getByRole("button", { name: "Убрать выбранный файл" }));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button", { name: "Загрузить файл", exact: true })).toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview");
    expect(mediaApi.upload).not.toHaveBeenCalled();
  });

  it("requires inline deletion confirmation and frees a slot after deleting one of five attachments", async () => {
    const attachments = Array.from({ length: 5 }, (_, index) => ({ ...photo, id: `photo-${index}`, filename: `Опыт ${index}.png` }));
    vi.mocked(mediaApi.list).mockResolvedValue(attachments);
    let remove!: () => void;
    vi.mocked(mediaApi.remove).mockImplementation(() => new Promise(resolve => { remove = resolve; }));
    const changed = vi.fn();
    render(<ResultMedia attemptId="attempt-1" editable onChanged={changed}/>);
    await screen.findByText(/Прикреплено 5 файлов/);
    expect(screen.queryByLabelText("Добавить фото или видео")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Удалить Опыт 0.png" }));
    expect(mediaApi.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Оставить", exact: true }));
    expect(mediaApi.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Удалить Опыт 0.png" }));
    const confirm = screen.getByRole("button", { name: "Удалить файл", exact: true });
    act(() => { fireEvent.click(confirm); fireEvent.click(confirm); });
    expect(mediaApi.remove).toHaveBeenCalledTimes(1);
    expect(mediaApi.remove).toHaveBeenCalledWith("photo-0");
    await act(async () => remove());
    expect(screen.getByText("Файл удалён.")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Результат опыта: Опыт 0.png" })).toBeNull();
    expect(screen.getByLabelText("Добавить фото или видео")).toBeTruthy();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("retains an attachment after rejected deletion and lets the same confirmation retry", async () => {
    vi.mocked(mediaApi.list).mockResolvedValue([photo]);
    vi.mocked(mediaApi.remove).mockRejectedValueOnce(new Error("Задание закрыто")).mockResolvedValue(undefined);
    render(<ResultMedia attemptId="attempt-1" editable/>);
    fireEvent.click(await screen.findByRole("button", { name: `Удалить ${photo.filename}` }));
    fireEvent.click(screen.getByRole("button", { name: "Удалить файл", exact: true }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Задание закрыто");
    expect(screen.getByRole("img", { name: `Результат опыта: ${photo.filename}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Удалить файл", exact: true }));
    expect(await screen.findByText("Файл удалён.")).toBeTruthy();
    expect(mediaApi.remove).toHaveBeenCalledTimes(2);
  });

  it("blocks upload while listing files fails and permits it after a successful retry", async () => {
    vi.mocked(mediaApi.list).mockRejectedValueOnce(new Error("Не удалось загрузить файлы")).mockResolvedValue([]);
    render(<ResultMedia attemptId="attempt-1" editable/>);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Не удалось загрузить файлы");
    expect((screen.getByLabelText("Добавить фото или видео") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку списка" }));
    await readyInput();
    expect(mediaApi.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores a stale list response after switching to another completed attempt", async () => {
    let first!: (value: MediaAttachment[]) => void;
    vi.mocked(mediaApi.list).mockImplementationOnce(() => new Promise(resolve => { first = resolve; })).mockResolvedValue([video]);
    const view = render(<ResultMedia attemptId="attempt-1" editable={false}/>);
    view.rerender(<ResultMedia attemptId="attempt-2" editable={false}/>);
    await screen.findByLabelText(`Видео результата: ${video.filename}`);
    await act(async () => first([photo]));
    expect(screen.queryByRole("img", { name: `Результат опыта: ${photo.filename}` })).toBeNull();
    expect(screen.getByLabelText(`Видео результата: ${video.filename}`)).toBeTruthy();
    expect(screen.queryByLabelText("Добавить фото или видео")).toBeNull();
    expect(screen.queryByRole("button", { name: /Удалить/ })).toBeNull();
  });

  it("aborts a pending transfer when leaving the result and releases the local preview", async () => {
    let signal!: AbortSignal;
    vi.mocked(mediaApi.upload).mockImplementation((_attempt, _file, _id, _progress, abortSignal) => new Promise((_resolve, reject) => {
      signal = abortSignal;
      signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }));
    const changed = vi.fn();
    const view = render(<ResultMedia attemptId="attempt-1" editable onChanged={changed}/>);
    fireEvent.change(await readyInput(), { target: { files: [file()] } });
    fireEvent.click(screen.getByRole("button", { name: "Загрузить файл", exact: true }));
    await act(async () => view.unmount());
    expect(signal.aborted).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview");
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("teacher media gallery", () => {
  it("offers private image/video playback and download without editing controls or extra requests", () => {
    render(<MediaGallery attachments={[photo, video]}/>);
    expect(screen.getByRole("img", { name: `Результат опыта: ${photo.filename}` }).getAttribute("src")).toBe(photo.url);
    const player = screen.getByLabelText(`Видео результата: ${video.filename}`) as HTMLVideoElement;
    expect(player.controls).toBe(true);
    expect(player.preload).toBe("metadata");
    expect(player.autoplay).toBe(false);
    expect(screen.getByRole("link", { name: `Скачать ${photo.filename}` }).getAttribute("href")).toBe(photo.url);
    expect(screen.getByRole("link", { name: `Скачать ${video.filename}` }).getAttribute("download")).toBe(video.filename);
    expect(screen.queryByLabelText("Добавить фото или видео")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mediaApi.list).not.toHaveBeenCalled();
  });

  it("keeps downloads available when native playback fails and refuses unexpected URLs", () => {
    render(<MediaGallery attachments={[video, { ...photo, url: "https://outside.example/tracker.png" }]}/>);
    fireEvent.error(screen.getByLabelText(`Видео результата: ${video.filename}`));
    expect(screen.getByText(/Браузер не смог воспроизвести это видео/)).toBeTruthy();
    expect(screen.getByRole("link", { name: `Скачать ${video.filename}` })).toBeTruthy();
    expect(screen.getByText("Файл недоступен. Обнови список файлов.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("link", { name: `Скачать ${photo.filename}` })).toBeNull();
  });

  it("shows an honest empty state without synthesizing result files", () => {
    render(<MediaGallery attachments={[]}/>);
    expect(screen.getByText("Файлы пока не прикреплены.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(mediaApi.list).not.toHaveBeenCalled();
  });
});
