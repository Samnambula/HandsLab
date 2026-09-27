import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MEDIA_ACCEPT, MEDIA_LIMIT, mediaApi, mediaMime, mediaSize, validateMedia, type MediaAttachment } from "../mediaApi";
import "../media.css";

type GalleryProps = { attachments: MediaAttachment[] };
type ResultMediaProps = {
  attemptId: string;
  initialMedia?: MediaAttachment[];
  editable: boolean;
  sharedWithTeacher?: boolean;
  onChanged?: () => void | Promise<void>;
};
type Selection = { file: File; uploadId: string };

const mediaUrl = (attachment: MediaAttachment) => /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attachment.url) ? attachment.url : null;
const errorText = (error: unknown) => error instanceof Error ? error.message : "Не удалось связаться с сервером. Попробуй ещё раз.";

function MediaPreview({ url, filename, kind, preview = false }: { url: string; filename: string; kind: "image" | "video"; preview?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (failed) return <p className="mediaPreviewFallback">{kind === "video" ? "Браузер не смог воспроизвести это видео." : "Не удалось показать изображение."} {preview ? "После загрузки файл можно будет скачать." : "Скачай файл, чтобы открыть его на устройстве."}</p>;
  return kind === "image"
    ? <img className="mediaVisual" src={url} alt={`${preview ? "Предпросмотр" : "Результат опыта"}: ${filename}`} loading="lazy" onError={() => setFailed(true)} />
    : <video className="mediaVisual" src={url} controls preload="metadata" aria-label={`${preview ? "Предпросмотр видео" : "Видео результата"}: ${filename}`} onError={() => setFailed(true)}>Браузер не поддерживает просмотр видео. Файл можно скачать.</video>;
}

function MediaItem({ attachment, children }: { attachment: MediaAttachment; children?: ReactNode }) {
  const url = mediaUrl(attachment);
  return <figure className="mediaItem">
    {url ? <MediaPreview url={url} filename={attachment.filename} kind={attachment.kind} /> : <p className="mediaPreviewFallback">Файл недоступен. Обнови список файлов.</p>}
    <figcaption>
      <div className="mediaCaption"><strong>{attachment.filename}</strong><span>{attachment.kind === "image" ? "Фото" : "Видео"} · {mediaSize(attachment.size_bytes)}</span></div>
      <div className="mediaItemActions">{url && <a href={url} download={attachment.filename}>Скачать <span className="mediaSrOnly">{attachment.filename}</span></a>}{children}</div>
    </figcaption>
  </figure>;
}

export function MediaGallery({ attachments }: GalleryProps) {
  if (!attachments.length) return <p className="mediaEmpty">Файлы пока не прикреплены.</p>;
  return <div className="mediaGallery">{attachments.map(attachment => <MediaItem key={attachment.id} attachment={attachment} />)}</div>;
}

export default function ResultMedia({ attemptId, initialMedia = [], editable, sharedWithTeacher = false, onChanged }: ResultMediaProps) {
  const [attachments, setAttachments] = useState(initialMedia);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [progress, setProgress] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [inputRevision, setInputRevision] = useState(0);
  const generation = useRef(0);
  const listSequence = useRef(0);
  const working = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const inputId = useId();
  const headingId = useId();
  const guidanceId = useId();
  const initialRef = useRef(initialMedia);
  initialRef.current = initialMedia;
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;

  const refresh = async (revision = generation.current) => {
    const sequence = ++listSequence.current;
    setLoading(true); setListError("");
    try {
      const result = await mediaApi.list(attemptId);
      if (generation.current === revision && listSequence.current === sequence) setAttachments(result);
    } catch (failure) {
      if (generation.current === revision && listSequence.current === sequence) setListError(errorText(failure));
    } finally {
      if (generation.current === revision && listSequence.current === sequence) setLoading(false);
    }
  };

  useEffect(() => {
    const revision = ++generation.current;
    working.current = false;
    setAttachments(initialRef.current); setSelection(null); setError(""); setStatus("");
    setBusy(null); setProgress(0); setConfirmDelete(null); setInputRevision(value => value + 1);
    void refresh(revision);
    return () => { generation.current++; controller.current?.abort(); controller.current = null; };
  }, [attemptId]);

  useEffect(() => {
    if (!selection) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(selection.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selection]);

  const notifyChanged = async (revision: number, successMessage: string) => {
    try { await changedRef.current?.(); }
    catch { if (generation.current === revision) setStatus(`${successMessage} Журнал пока не обновился. Он обновится при следующем открытии.`); }
  };

  const chooseFile = (file: File | undefined) => {
    if (!file || working.current) return;
    const validation = validateMedia(file);
    setError(validation ?? ""); setStatus(""); setProgress(0); setConfirmDelete(null);
    setSelection(validation ? null : { file, uploadId: crypto.randomUUID() });
    if (validation) setInputRevision(value => value + 1);
  };

  const upload = async () => {
    if (!selection || working.current || loading || listError || !editable || attachments.length >= MEDIA_LIMIT) return;
    const revision = generation.current;
    const activeController = new AbortController();
    controller.current = activeController;
    working.current = true; setBusy("upload"); setProgress(0); setError(""); setStatus(""); setConfirmDelete(null);
    try {
      const saved = await mediaApi.upload(attemptId, selection.file, selection.uploadId, value => {
        if (generation.current === revision) setProgress(value);
      }, activeController.signal);
      if (generation.current !== revision) return;
      setAttachments(items => items.some(item => item.id === saved.id) ? items.map(item => item.id === saved.id ? saved : item) : [...items, saved]);
      setSelection(null); setInputRevision(value => value + 1); setStatus("Файл прикреплён к результату.");
      await notifyChanged(revision, "Файл прикреплён к результату.");
    } catch (failure) {
      if (generation.current === revision) {
        if (activeController.signal.aborted) setStatus("Загрузка отменена. Можно повторить загрузку этого файла.");
        else setError(errorText(failure));
      }
    } finally {
      if (generation.current === revision) { working.current = false; setBusy(null); }
      if (controller.current === activeController) controller.current = null;
    }
  };

  const remove = async (attachment: MediaAttachment) => {
    if (working.current || loading || !editable) return;
    const revision = generation.current;
    working.current = true; setBusy("remove"); setError(""); setStatus("");
    try {
      await mediaApi.remove(attachment.id);
      if (generation.current !== revision) return;
      setAttachments(items => items.filter(item => item.id !== attachment.id)); setConfirmDelete(null); setStatus("Файл удалён.");
      await notifyChanged(revision, "Файл удалён.");
    } catch (failure) { if (generation.current === revision) setError(errorText(failure)); }
    finally { if (generation.current === revision) { working.current = false; setBusy(null); } }
  };

  return <section className="resultMedia" aria-labelledby={headingId}>
    <div className="mediaHeading"><h3 id={headingId}>Фото и видео результата</h3><span>{attachments.length} / {MEDIA_LIMIT} файлов</span></div>
    {editable && <p id={guidanceId} className="mediaGuidance">Можно показать установку или получившийся результат. Прикрепление необязательно.{sharedWithTeacher && " Учитель этого класса увидит прикреплённые файлы."}</p>}
    {loading && <p className="mediaLoading" role="status"><span className="spinner" aria-hidden="true" />Загружаем файлы…</p>}
    {listError && <div className="mediaError"><p role="alert">{listError}</p><button type="button" className="secondary" onClick={() => void refresh()} disabled={!!busy || loading}>Повторить загрузку списка</button></div>}
    {!!attachments.length && <div className="mediaGallery">{attachments.map(attachment => <MediaItem key={attachment.id} attachment={attachment}>
      {editable && (confirmDelete === attachment.id ? <div className="mediaDeleteConfirm"><span>Удалить этот файл?</span><button type="button" onClick={() => void remove(attachment)} disabled={!!busy || loading}>{busy === "remove" ? <><span className="spinner" aria-hidden="true" />Удаляем…</> : "Удалить файл"}</button><button type="button" onClick={() => setConfirmDelete(null)} disabled={!!busy}>Оставить</button></div> : <button type="button" onClick={() => { setConfirmDelete(attachment.id); setError(""); }} disabled={!!busy || loading} aria-label={`Удалить ${attachment.filename}`}>Удалить</button>)}
    </MediaItem>)}</div>}
    {!loading && !listError && !attachments.length && <p className="mediaEmpty">Файлы пока не прикреплены.</p>}
    {editable && attachments.length < MEDIA_LIMIT && <div className="mediaUpload">
      <label className="mediaInputLabel" htmlFor={inputId}>Добавить фото или видео</label>
      <input key={inputRevision} id={inputId} type="file" accept={MEDIA_ACCEPT} onChange={event => chooseFile(event.target.files?.[0])} disabled={!!busy || loading || !!listError} aria-describedby={guidanceId} />
      <p className="mediaLimits">Фото JPG, PNG, WebP до 10 МБ и 40 Мп. Видео MP4, WebM, MOV до 50 МБ. До {MEDIA_LIMIT} файлов на один опыт.</p>
      {selection && <div className="mediaSelected">
        {previewUrl && <MediaPreview url={previewUrl} filename={selection.file.name} kind={mediaMime(selection.file).startsWith("image/") ? "image" : "video"} preview />}
        <div className="mediaSelectedMeta"><strong>{selection.file.name}</strong><span>{mediaSize(selection.file.size)}</span></div>
        {busy === "upload" && <div className="mediaProgressWrap"><div className="mediaProgress" role="progressbar" aria-label="Загрузка файла" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div><span aria-live="polite">{progress === 100 ? "Сохраняем на сервере…" : `Загружено ${progress}%`}</span></div>}
        <div className="mediaUploadActions"><button type="button" className="primary" onClick={() => void upload()} disabled={!!busy || loading || !!listError}>{busy === "upload" ? <><span className="spinner" aria-hidden="true" />Загружаем…</> : "Загрузить файл"}</button>
          {busy === "upload" ? <button type="button" className="secondary" onClick={() => controller.current?.abort()}>Отменить загрузку</button> : <button type="button" className="secondary" disabled={!!busy} onClick={() => { setSelection(null); setInputRevision(value => value + 1); setError(""); setStatus(""); }}>Убрать выбранный файл</button>}
        </div>
      </div>}
    </div>}
    {editable && attachments.length >= MEDIA_LIMIT && <p className="mediaLimits">Прикреплено {MEDIA_LIMIT} файлов. Чтобы добавить другой, удали один из прикреплённых.</p>}
    {error && <p className="mediaError" role="alert">{error}</p>}
    {status && <p className="mediaStatus" role="status">{status}</p>}
  </section>;
}
