import LabSummary from "../components/LabSummary";
import { useEffect, useRef, useState } from "react";
import { schoolApi, schoolDate, type StudentAssignment, type StudentDashboard } from "../schoolApi";
import type { Experiment } from "../types";
import ResultMedia, { MediaGallery } from "../components/ResultMedia";
import "../school.css";

const errorText = (error: unknown) => error instanceof Error ? error.message : "Не удалось загрузить задания. Попробуй ещё раз.";

export default function StudentWorkspace({ experiments, onStart }: {
  experiments: Experiment[]; onStart: (experiment: Experiment, assignment: StudentAssignment) => void;
}) {
  const [data, setData] = useState<StudentDashboard | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [code, setCode] = useState(""), [joining, setJoining] = useState(false), [joinError, setJoinError] = useState("");
  const [notice, setNotice] = useState(""), [classId, setClassId] = useState("");
  const [editingMedia,setEditingMedia] = useState<string|null>(null);
  const active = useRef(true), sending = useRef(false), revision = useRef(0);
  async function refresh() {
    const current = ++revision.current;
    setLoading(true); setError("");
    try { const next = await schoolApi.student(); if (active.current && current === revision.current) setData(next); }
    catch (cause) { if (active.current && current === revision.current) setError(errorText(cause)); }
    finally { if (active.current && current === revision.current) setLoading(false); }
  }
  useEffect(() => { active.current = true; void refresh(); return () => { active.current = false; revision.current++; }; }, []);
  async function join(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    const clean = code.trim().toUpperCase();
    if (!clean) { setJoinError("Введи код, который дал учитель."); return; }
    sending.current = true; setJoining(true); setJoinError(""); setNotice("");
    try {
      const classroom = await schoolApi.join(clean);
      if (active.current) { setCode(""); setClassId(classroom.id); setNotice(`Ты в классе «${classroom.name}». Здесь появятся задания учителя.`); await refresh(); }
    } catch (cause) { if (active.current) setJoinError(errorText(cause)); }
    finally { sending.current = false; if (active.current) setJoining(false); }
  }
  const assignments = data?.assignments.filter(item => !classId || item.classroom_id === classId) ?? [];
  return <main className="page schoolPage">
    <div className="schoolHead"><div><span className="eyebrow">Учебное пространство</span><h1>Мои задания</h1><p>Присоединяйся к классу, проводи опыты и читай комментарии учителя.</p></div><button className="secondary" disabled={loading || joining} onClick={() => void refresh()}>{loading ? <><span className="spinner" aria-hidden="true"/>Обновляем…</> : "Обновить задания"}</button></div>
    <section className="schoolPanel" aria-labelledby="join-title">
      <h2 id="join-title">Присоединиться к классу</h2><p>Попроси учителя прислать код приглашения.</p>
      <form data-guide="student-join" className="schoolForm" onSubmit={join} aria-busy={joining}>
        <label className="schoolField">Код класса<input value={code} onChange={event => setCode(event.target.value)} maxLength={16} autoCapitalize="characters" autoComplete="off" spellCheck={false} required disabled={joining}/></label>
        <div className="schoolActions"><button className="primary" disabled={joining}>{joining ? <><span className="spinner" aria-hidden="true"/>Присоединяемся…</> : "Присоединиться"}</button></div>
        {joinError && <p className="schoolNotice error" role="alert">{joinError}</p>}
        {notice && <p className="schoolText" role="status">{notice}</p>}
      </form>
    </section>
    {error && <p className="schoolNotice error" role="alert">{error} <button className="textBtn" disabled={loading} onClick={() => void refresh()}>Повторить загрузку заданий</button></p>}
    {loading && <p className="loadingState" role="status"><span className="spinner" aria-hidden="true"/>Загружаем классы и задания…</p>}
    {data && <>
      <section className="schoolPanel" aria-labelledby="student-classes-title"><h2 id="student-classes-title">Мои классы</h2>{data.classes.length ? <ul className="schoolList">{data.classes.map(classroom => <li className="schoolItem" key={classroom.id}><b>{classroom.name}</b><p className="schoolMeta">Учитель: {classroom.teacher_name} · Возраст: {classroom.age} лет</p></li>)}</ul> : <p className="schoolEmpty">Ты пока не состоишь в классе. Введи код приглашения выше.</p>}</section>
      <section data-guide="student-assignments" className="schoolPanel" aria-labelledby="student-assignments-title">
        <div className="schoolRow"><h2 id="student-assignments-title">Задания учителя</h2>{data.classes.length > 1 && <label className="schoolField">Показать класс<select value={classId} onChange={event => setClassId(event.target.value)}><option value="">Все классы</option>{data.classes.map(classroom => <option key={classroom.id} value={classroom.id}>{classroom.name}</option>)}</select></label>}</div>
        {!assignments.length ? <p className="schoolEmpty">Заданий пока нет. Они появятся, когда учитель назначит опыт твоему классу.</p> : <ul className="schoolList">{assignments.map(assignment => {
          const experiment = experiments.find(item => item.id === assignment.experiment_id);
          const late = assignment.due_at && new Date(assignment.due_at).getTime() < Date.now() && !assignment.attempt_id && !assignment.closed;
          return <li className="schoolItem" key={assignment.id}>
            <div className="schoolRow"><h3>{assignment.title}</h3><span className="schoolStatus">{assignment.closed ? "Приём закрыт" : assignment.attempt_id ? "Работа отправлена" : "Ждёт выполнения"}</span></div>
            <p className="schoolMeta">{assignment.classroom_name} · {experiment?.title ?? assignment.experiment_id}</p>
            <p className="schoolMeta">Срок: {schoolDate(assignment.due_at)}{late ? " · Срок прошёл, работу ещё можно отправить" : ""}</p>
            {assignment.instructions && <p className="schoolText">{assignment.instructions}</p>}
            {assignment.attempt_id && <p>Последний результат: <b>{assignment.score} / {assignment.total}</b> · {schoolDate(assignment.submitted_at)}</p>}
            {assignment.feedback && <div className="schoolFeedback"><b>Комментарий учителя</b><p className="schoolText">{assignment.feedback}</p></div>}
            <LabSummary report={assignment.lab_result}/>{editingMedia !== assignment.attempt_id && <MediaGallery attachments={assignment.media ?? []}/>}
            {assignment.attempt_id && !assignment.closed && <div className="schoolActions"><button className="secondary" aria-expanded={editingMedia === assignment.attempt_id} onClick={() => setEditingMedia(current => current === assignment.attempt_id ? null : assignment.attempt_id)}>{editingMedia === assignment.attempt_id ? "Свернуть вложения" : "Добавить фото или видео"}</button></div>}
            {assignment.attempt_id && editingMedia === assignment.attempt_id && <ResultMedia key={assignment.attempt_id} attemptId={assignment.attempt_id} initialMedia={assignment.media} editable={!assignment.closed} sharedWithTeacher onChanged={refresh}/>}
            <div className="schoolActions"><button className="primary" disabled={assignment.closed || !experiment || loading} onClick={() => experiment && onStart(experiment, assignment)}>{assignment.closed ? "Задание закрыто" : assignment.attempt_id ? "Выполнить ещё раз" : "Начать задание"}</button></div>
            {assignment.attempt_id && !assignment.closed && <p className="schoolMeta">Учитель увидит последнюю отправленную попытку. Новый результат заменит её в журнале класса.</p>}
          </li>;
        })}</ul>}
      </section>
    </>}
  </main>;
}
