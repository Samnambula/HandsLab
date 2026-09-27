import LabSummary from "../components/LabSummary";
import { useState } from "react";
import { api, type Account, type Progress } from "../api";
import type { Experiment } from "../types";
import ResultMedia, { MediaGallery } from "../components/ResultMedia";

export default function AccountView({user,progress,experiments,loading,onLogout,onCatalog,onTeacher,onSchool,onProgressChanged}:{
  user:Account; progress:Progress; experiments:Experiment[]; loading:boolean;
  onLogout:()=>void; onCatalog:()=>void; onTeacher:()=>void; onSchool:(tab?:"classes"|"assignments"|"results"|"plans")=>void;
  onProgressChanged?:()=>void|Promise<void>;
}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [editingMedia,setEditingMedia] = useState<string|null>(null);
  const [historyCount,setHistoryCount] = useState(10);
  async function logout() {
    if(busy) return;
    setBusy(true); setError("");
    try { await api.logout(); onLogout(); }
    catch(cause) { setError(cause instanceof Error ? cause.message : "Не удалось выйти. Попробуй ещё раз."); }
    finally { setBusy(false); }
  }
  const attempts = [...(progress.attempts ?? [])].reverse();
  return <main className="page accountPage">
    <div className="pageHead"><div><span className="eyebrow">Личный кабинет</span><h1>{user.display_name}</h1><p>@{user.username} <span aria-hidden="true">/</span> <span className="accountBadge">{user.role === "teacher" ? "Учитель" : "Ученик"}</span></p></div><button className="logoutButton secondary" disabled={busy} onClick={() => void logout()}>{busy ? <><span className="spinner" aria-hidden="true"/>Выходим…</> : "Выйти из аккаунта"}</button></div>
    {error && <p className="formError" role="alert">{error}</p>}
    <section className="accountSchool" aria-label="Учебные разделы">
      <h2>{user.role === "teacher" ? "Управление обучением" : "Задания твоего класса"}</h2>
      <p>{user.role === "teacher" ? "Создавай классы, назначай опыты, проверяй работы и собирай планы уроков. Ученики присоединяются по коду приглашения." : "Введи код учителя, чтобы получать задания и комментарии к своим опытам."}</p>
      <nav className="accountSchoolNav" aria-label="Разделы обучения">{user.role === "teacher" ? ([["classes","Классы"],["assignments","Задания"],["results","Результаты"],["plans","Планы уроков"]] as const).map(([tab,label]) => <button data-guide={`account-${tab}`} className="secondary" key={tab} onClick={() => onSchool(tab)}>{label}<span aria-hidden="true">↗</span></button>) : <button data-guide="account-join" className="primary" onClick={() => onSchool()}>Мои задания <span aria-hidden="true">↗</span></button>}</nav>
    </section>
    <section className="accountSummary">
      <div><span className="eyebrow">{user.role === "teacher" ? "Рабочая тетрадь учителя" : "Твоя лабораторная тетрадь"}</span><h2>{user.role === "teacher" ? "Подготовь следующий опыт." : "Продолжай исследовать."}</h2><p>{user.role === "teacher" ? "Выбирай сценарий для урока, открывай шаги на экране и сохраняй свои наблюдения." : "Каждая проверенная гипотеза остаётся в твоей истории. Выбирай новый опыт и сравнивай результаты."}</p><div className="accountActions"><button data-guide="account-explore" className="primary" onClick={onCatalog}>Выбрать эксперимент <span aria-hidden="true">↗</span></button>{user.role === "teacher" && <button className="secondary" onClick={onTeacher}>Перейти к демонстрации</button>}</div></div>
      <div className="accountStats" aria-live="polite">{loading ? <p className="loadingState" role="status"><span className="spinner" aria-hidden="true"/>Загружаем прогресс…</p> : <><strong>{progress.count}<span> / {experiments.length}</span></strong><p>опытов пройдено</p><b>{progress.level}</b><p>{progress.badges.length ? progress.badges.join(" · ") : "Первое открытие впереди"}</p></>}</div>
    </section>
    <section data-guide="account-history" className="accountHistory"><div className="sectionTitle"><span>Журнал</span><h2>Последние наблюдения</h2></div>{!loading && !attempts.length ? <p>Здесь появятся результаты завершённых опытов.</p> : <ol>{attempts.slice(0,historyCount).map(attempt => <li key={attempt.id}>
      <div className="historyHeading"><h3>{experiments.find(e => e.id === attempt.experiment_id)?.title ?? attempt.experiment_id}</h3><span>{attempt.score} / {attempt.total}</span></div><time dateTime={attempt.created_at}>{new Date(attempt.created_at).toLocaleDateString("ru-RU")}</time>{attempt.prediction && <p><b>Прогноз:</b> {attempt.prediction}</p>}{attempt.observation && <p><b>Наблюдение:</b> {attempt.observation}</p>}
      <LabSummary report={attempt.lab_result}/>{editingMedia !== attempt.id && <MediaGallery attachments={attempt.media ?? []}/>}
      {user.role === "student" && !attempt.assignment_closed && <button className="secondary" aria-expanded={editingMedia === attempt.id} onClick={() => setEditingMedia(current => current === attempt.id ? null : attempt.id)}>{editingMedia === attempt.id ? "Свернуть вложения" : "Добавить фото или видео"}</button>}
      {user.role === "student" && editingMedia === attempt.id && <ResultMedia attemptId={attempt.id} initialMedia={attempt.media} editable={!attempt.assignment_closed} sharedWithTeacher={!!attempt.assignment_id} onChanged={onProgressChanged}/>}
      {attempt.assignment_closed && <p className="fieldHint">Учитель закрыл задание. Прикреплённые материалы доступны для просмотра.</p>}
    </li>)}</ol>}{attempts.length > historyCount && <button className="secondary" onClick={() => setHistoryCount(count => count+10)}>Показать ещё наблюдения</button>}</section>
  </main>;
}
