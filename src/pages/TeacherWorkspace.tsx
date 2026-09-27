import LabSummary from "../components/LabSummary";
import { useEffect, useRef, useState } from "react";
import MaterialBadge from "../components/MaterialBadge";
import { MediaGallery } from "../components/ResultMedia";
import { schoolApi, schoolDate, type AssignmentResult, type LessonPlan, type TeacherDashboard } from "../schoolApi";
import type { Experiment } from "../types";
import "../school.css";

export type TeacherTab = "classes" | "assignments" | "results" | "plans";
const tabs: { id: TeacherTab; label: string }[] = [
  { id: "classes", label: "Классы" },
  { id: "assignments", label: "Задания" },
  { id: "results", label: "Результаты" },
  { id: "plans", label: "Планы уроков" },
];
const message = (error: unknown) => error instanceof Error ? error.message : "Не удалось выполнить действие. Попробуйте ещё раз.";
const initial: TeacherDashboard = { classes: [], assignments: [], results: [], plans: [] };

export default function TeacherWorkspace({ experiments, onStart, initialTab = "classes" }: {
  experiments: Experiment[];
  onStart: (experiment: Experiment) => void;
  initialTab?: TeacherTab;
}) {
  const [tab, setTab] = useState<TeacherTab>(initialTab);
  const [data, setData] = useState<TeacherDashboard>(initial);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const requestId = useRef(0);
  const operation = useRef("");

  const [className, setClassName] = useState("");
  const [age, setAge] = useState(12);
  const [assignmentClass, setAssignmentClass] = useState("");
  const [assignmentExperiment, setAssignmentExperiment] = useState("");
  const [assignmentTitle, setAssignmentTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [due, setDue] = useState("");
  const [filterClass, setFilterClass] = useState("");
  const [filterAssignment, setFilterAssignment] = useState("");
  const [planTitle, setPlanTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [notes, setNotes] = useState("");
  const [duration, setDuration] = useState(45);
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [deleteId, setDeleteId] = useState("");

  async function refresh() {
    if (operation.current) return;
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const dashboard = await schoolApi.teacher();
      if (!mounted.current || id !== requestId.current) return;
      setData(dashboard);
      setLoaded(true);
    } catch (caught) {
      if (mounted.current && id === requestId.current) setError(message(caught));
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; requestId.current += 1; };
  }, []);

  async function perform<T>(key: string, action: () => Promise<T>, complete: (value: T) => void, success: string) {
    if (operation.current || loading) return;
    operation.current = key;
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const value = await action();
      if (!mounted.current) return;
      complete(value);
      setNotice(success);
    } catch (caught) {
      if (mounted.current) setError(message(caught));
    } finally {
      operation.current = "";
      if (mounted.current) setBusy("");
    }
  }

  function selectTab(next: TeacherTab) {
    setTab(next);
    if (loaded) setError("");
    setNotice("");
    setDeleteId("");
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      if (mounted.current) setNotice("Код скопирован. Отправьте его ученикам: они введут его в разделе «Мои задания».");
    } catch {
      if (mounted.current) setError("Не удалось скопировать код автоматически. Выделите код класса и скопируйте его вручную.");
    }
  }

  const disabled = loading || !!busy;
  const selectedClass = assignmentClass || data.classes[0]?.id || "";
  const filteredAssignments = data.assignments.filter(item => !filterClass || item.classroom_id === filterClass);
  const filteredResults = data.results.filter(item => filteredAssignments.some(assignment => assignment.id === item.assignment_id) && (!filterAssignment || item.assignment_id === filterAssignment));
  const submitted = data.results.filter(item => item.attempt_id);
  const studentCount = new Set(data.classes.flatMap(item => item.students.map(student => student.id))).size;
  const chosenExperiments = planIds.map(id => experiments.find(experiment => experiment.id === id)).filter((item): item is Experiment => !!item);

  function moveExperiment(index: number, direction: -1 | 1) {
    setPlanIds(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return <main className="page schoolPage">
    <header className="schoolHead">
      <div><span className="eyebrow">КАБИНЕТ УЧИТЕЛЯ</span><h1>От подготовки к открытию.</h1><p>Объединяйте учеников в классы, задавайте опыты и обсуждайте их наблюдения.</p></div>
      <button data-guide="school-refresh" className="secondary" disabled={disabled} onClick={() => { setNotice(""); void refresh(); }}>{loading && <span className="spinner" aria-hidden="true"/>}{loading ? "Обновляем..." : "Обновить данные"}</button>
    </header>
    {loaded && <p className="schoolSummary"><span>Классов <b>{data.classes.length}</b></span><span>Учеников <b>{studentCount}</b></span><span>Открытых заданий <b>{data.assignments.filter(item => !item.closed).length}</b></span><span>Сданных работ <b>{submitted.length}</b></span></p>}
    <nav data-guide="school-tabs" className="schoolTabs" aria-label="Разделы кабинета учителя">
      {tabs.map(item => <button key={item.id} className={tab === item.id ? "active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => selectTab(item.id)}>{item.label}</button>)}
    </nav>
    {error && <div className="schoolNotice error" role="alert"><p>{error}</p>{!loaded && <button className="secondary" disabled={loading} onClick={() => void refresh()}>Повторить загрузку</button>}</div>}
    {notice && <p className="schoolNotice" role="status">{notice}</p>}
    {loading && !loaded && <div className="schoolLoading" role="status"><span className="spinner" aria-hidden="true"/>Загружаем классы, задания и планы уроков...</div>}
    {loaded && <div className="schoolContent" key={tab}>
      {tab === "classes" && <>
        <section className="schoolPanel" aria-labelledby="create-class-title">
          <div className="schoolSectionHead"><div><span className="eyebrow">01 / ОРГАНИЗАЦИЯ</span><h2 id="create-class-title">Создайте свой класс</h2></div><p>Ученики присоединятся по коду со своих аккаунтов. Каждый класс получает отдельные задания.</p></div>
          <form className="schoolForm" onSubmit={event => {
            event.preventDefault();
            if (!className.trim()) { setError("Введите название класса."); return; }
            void perform("class", () => schoolApi.createClass(className.trim(), age), classroom => {
              setData(current => ({ ...current, classes: [classroom, ...current.classes] }));
              setClassName(""); setAssignmentClass(classroom.id);
            }, "Класс создан. Передайте ученикам код приглашения.");
          }}>
            <div className="schoolFields"><label className="schoolField">Название класса<input value={className} onChange={event => setClassName(event.target.value)} placeholder="Например, 6 «А»" required maxLength={120} disabled={disabled}/></label>
              <label className="schoolField">Возраст учеников<select value={age} onChange={event => setAge(Number(event.target.value))} disabled={disabled}>{Array.from({ length: 8 }, (_, index) => index + 8).map(value => <option key={value} value={value}>{value} лет</option>)}</select></label></div>
            <div className="schoolActions"><button className="primary" disabled={disabled}>{busy === "class" && <span className="spinner" aria-hidden="true"/>}{busy === "class" ? "Создаём класс..." : "Создать класс"}</button></div>
          </form>
        </section>
        <section aria-labelledby="my-classes-title"><div className="schoolSectionHead"><h2 id="my-classes-title">Мои классы</h2><span className="schoolMeta">{data.classes.length} всего</span></div>
          {!data.classes.length ? <div className="schoolEmpty"><h3>Первый класс начинается здесь</h3><p>Заполните форму выше, затем пригласите учеников с помощью кода.</p></div> : <div className="schoolList">{data.classes.map(classroom => <article className="schoolItem" key={classroom.id}>
            <div className="schoolRow"><div><h3>{classroom.name}</h3><p className="schoolMeta">Возраст: {classroom.age} лет · Учеников: {classroom.students.length}</p></div><button className="secondary" onClick={() => { setAssignmentClass(classroom.id); selectTab("assignments"); }}>Выдать задание</button></div>
            <div className="schoolInvite"><div><span className="schoolMeta">Код приглашения</span><strong className="schoolCode">{classroom.join_code}</strong></div><div className="schoolActions"><button className="secondary" onClick={() => void copyCode(classroom.join_code)}>Копировать код</button><button className="ghost" disabled={disabled} onClick={() => void perform(`rotate-${classroom.id}`, () => schoolApi.rotateCode(classroom.id), updated => setData(current => ({ ...current, classes: current.classes.map(item => item.id === updated.id ? updated : item) })), "Код приглашения обновлён. Ученики, которые уже вступили в класс, сохраняют доступ.")}>{busy === `rotate-${classroom.id}` ? "Обновляем код..." : "Обновить код"}</button></div></div>
            <p className="schoolHint">Новый код заменяет прежний. Вступившие ученики остаются в классе.</p>
            <details className="schoolDetails"><summary>Состав класса ({classroom.students.length})</summary>{classroom.students.length ? <ul className="schoolRoster">{classroom.students.map(student => <li key={student.id}><b>{student.display_name}</b><span>@{student.username}</span></li>)}</ul> : <p className="schoolText">Пока никто не присоединился. Попросите учеников открыть «Мои задания» и ввести код класса.</p>}</details>
          </article>)}</div>}
        </section>
      </>}

      {tab === "assignments" && <>
        <section className="schoolPanel" aria-labelledby="create-assignment-title">
          <div className="schoolSectionHead"><div><span className="eyebrow">02 / ПРАКТИКА</span><h2 id="create-assignment-title">Опыт для всего класса</h2></div><p>Ученик получает инструкцию, сохраняет прогноз и наблюдения, затем отвечает на вопросы.</p></div>
          {!data.classes.length ? <div className="schoolEmpty"><p>Сначала создайте класс. Затем сможете назначить ему опыт.</p><button className="primary" onClick={() => selectTab("classes")}>Создать первый класс</button></div> : <form className="schoolForm" onSubmit={event => {
            event.preventDefault();
            if (!assignmentTitle.trim()) { setError("Введите название задания."); return; }
            const parsed = due ? new Date(due) : null;
            if (parsed && Number.isNaN(parsed.getTime())) { setError("Укажите корректный срок сдачи."); return; }
            void perform("assignment", () => schoolApi.createAssignment({ classroom_id: selectedClass, experiment_id: assignmentExperiment, title: assignmentTitle.trim(), instructions: instructions.trim(), due_at: parsed?.toISOString() ?? null }), assignment => {
              const classroom = data.classes.find(item => item.id === assignment.classroom_id);
              const pending: AssignmentResult[] = (classroom?.students ?? []).map(student => ({ assignment_id: assignment.id, student_id: student.id, display_name: student.display_name, username: student.username, attempt_id: null, score: null, total: null, submitted_at: null, prediction: "", observation: "", feedback: "", reviewed_at: null }));
              setData(current => ({ ...current, assignments: [assignment, ...current.assignments], results: [...pending, ...current.results] }));
              setAssignmentTitle(""); setInstructions(""); setDue(""); setAssignmentExperiment("");
            }, "Задание опубликовано в аккаунтах учеников выбранного класса.");
          }}>
            <div className="schoolFields"><label className="schoolField">Класс<select value={selectedClass} onChange={event => setAssignmentClass(event.target.value)} required disabled={disabled}>{data.classes.map(item => <option key={item.id} value={item.id}>{item.name} · {item.age} лет</option>)}</select></label>
              <label className="schoolField">Эксперимент<select value={assignmentExperiment} onChange={event => { const selected = experiments.find(item => item.id === event.target.value); setAssignmentExperiment(event.target.value); if (!assignmentTitle && selected) setAssignmentTitle(selected.title); }} required disabled={disabled}><option value="">Выберите опыт</option>{experiments.map(item => <option key={item.id} value={item.id}>{item.title} · {item.age[0]}–{item.age[1]} лет</option>)}</select></label></div>
            <label className="schoolField">Название задания<input value={assignmentTitle} onChange={event => setAssignmentTitle(event.target.value)} required maxLength={120} disabled={disabled}/></label>
            <label className="schoolField">Указания ученикам <span className="schoolOptional">Необязательно</span><textarea value={instructions} onChange={event => setInstructions(event.target.value)} maxLength={2000} rows={3} placeholder="На что обратить внимание и что записать в наблюдениях" disabled={disabled}/></label>
            <label className="schoolField schoolNarrow">Срок сдачи <span className="schoolOptional">Необязательно, местное время</span><input type="datetime-local" value={due} onChange={event => setDue(event.target.value)} disabled={disabled}/></label>
            <p className="schoolHint">Срок служит ориентиром. Чтобы остановить приём работ, закройте задание.</p>
            <div className="schoolActions"><button className="primary" disabled={disabled || !experiments.length}>{busy === "assignment" && <span className="spinner" aria-hidden="true"/>}{busy === "assignment" ? "Публикуем..." : "Выдать задание"}</button></div>
          </form>}
        </section>
        <section aria-labelledby="assignments-title"><div className="schoolSectionHead"><h2 id="assignments-title">Выданные задания</h2><span className="schoolMeta">{data.assignments.length} всего</span></div>
          {!data.assignments.length ? <div className="schoolEmpty"><h3>Заданий пока нет</h3><p>Выберите класс и эксперимент в форме выше, чтобы начать совместную работу.</p></div> : <div className="schoolList">{data.assignments.map(assignment => {
            const results = data.results.filter(item => item.assignment_id === assignment.id);
            const experiment = experiments.find(item => item.id === assignment.experiment_id);
            return <article key={assignment.id} className="schoolItem"><div className="schoolRow"><div><span className="eyebrow">{assignment.classroom_name}</span><h3>{assignment.title}</h3></div><span className={`schoolStatus ${assignment.closed ? "closed" : ""}`}>{assignment.closed ? "Закрыто" : "Приём открыт"}</span></div>
              <p className="schoolMeta">{experiment?.title ?? "Эксперимент"} · Срок: {schoolDate(assignment.due_at)} · Сдано: {results.filter(item => item.attempt_id).length} из {results.length}</p>
              {assignment.instructions && <p className="schoolText">{assignment.instructions}</p>}
              <div className="schoolActions"><button className="secondary" onClick={() => { setFilterClass(assignment.classroom_id); setFilterAssignment(assignment.id); selectTab("results"); }}>Посмотреть результаты</button><button className="ghost" disabled={disabled} onClick={() => void perform(`state-${assignment.id}`, () => schoolApi.setAssignmentState(assignment.id, !assignment.closed), updated => setData(current => ({ ...current, assignments: current.assignments.map(item => item.id === updated.id ? updated : item) })), assignment.closed ? "Приём работ снова открыт." : "Задание закрыто. Сданные работы сохранены.")}>{busy === `state-${assignment.id}` ? "Сохраняем..." : assignment.closed ? "Открыть снова" : "Закрыть приём"}</button></div>
            </article>;
          })}</div>}
        </section>
      </>}

      {tab === "results" && <section aria-labelledby="results-title">
        <div className="schoolSectionHead"><div><span className="eyebrow">03 / ОБРАТНАЯ СВЯЗЬ</span><h2 id="results-title">Как продвигается класс</h2></div><p>Здесь показаны последние работы по вашим заданиям. Личные опыты учеников остаются в их тетрадях.</p></div>
        <div className="schoolFields schoolFilters"><label className="schoolField">Класс для просмотра<select value={filterClass} onChange={event => { setFilterClass(event.target.value); setFilterAssignment(""); }}><option value="">Все классы</option>{data.classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="schoolField">Задание для просмотра<select value={filterAssignment} onChange={event => setFilterAssignment(event.target.value)}><option value="">Все задания</option>{filteredAssignments.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label></div>
        <p className="schoolMeta">Сдано: {filteredResults.filter(item => item.attempt_id).length} · Ожидаются: {filteredResults.filter(item => !item.attempt_id).length} · С комментарием: {filteredResults.filter(item => item.feedback).length}</p>
        {!filteredResults.length ? <div className="schoolEmpty"><h3>Пока нет работ для просмотра</h3><p>После вступления учеников в класс и выдачи задания здесь появится список участников и их результаты.</p><button className="secondary" onClick={() => selectTab(data.classes.length ? "assignments" : "classes")}>{data.classes.length ? "Перейти к заданиям" : "Создать класс"}</button></div> : <div className="schoolList">{filteredResults.map(result => {
          const assignment = data.assignments.find(item => item.id === result.assignment_id);
          return <ResultReview key={`${result.assignment_id}-${result.student_id}-${result.attempt_id ?? "pending"}`} result={result} title={assignment?.title ?? "Задание"} classroom={assignment?.classroom_name ?? ""} busy={busy === `feedback-${result.attempt_id}`} disabled={disabled} onSave={feedback => {
            if (!result.attempt_id) return;
            void perform(`feedback-${result.attempt_id}`, () => schoolApi.feedback(result.attempt_id!, feedback.trim()), () => setData(current => ({ ...current, results: current.results.map(item => item.attempt_id === result.attempt_id ? { ...item, feedback: feedback.trim(), reviewed_at: new Date().toISOString() } : item) })), "Комментарий сохранён. Ученик увидит его рядом со своей работой.");
          }}/>;
        })}</div>}
      </section>}

      {tab === "plans" && <>
        <section className="schoolPanel" aria-labelledby="create-plan-title">
          <div className="schoolSectionHead"><div><span className="eyebrow">04 / ПОДГОТОВКА</span><h2 id="create-plan-title">Соберите план урока</h2></div><p>Выберите последовательность опытов, соберите материалы и сохраните заметки для проведения занятия.</p></div>
          <form className="schoolForm" onSubmit={event => {
            event.preventDefault();
            if (!planTitle.trim()) { setError("Введите название плана урока."); return; }
            if (!planIds.length) { setError("Добавьте хотя бы один эксперимент в план урока."); return; }
            void perform("plan", () => schoolApi.createPlan({ title: planTitle.trim(), objective: objective.trim(), notes: notes.trim(), duration_minutes: duration, experiment_ids: planIds }), plan => {
              setData(current => ({ ...current, plans: [plan, ...current.plans] }));
              setPlanTitle(""); setObjective(""); setNotes(""); setDuration(45); setPlanIds([]);
            }, "План урока сохранён. Материалы и демонстрации доступны в нём в любой момент.");
          }}>
            <div className="schoolFields"><label className="schoolField">Название урока<input value={planTitle} onChange={event => setPlanTitle(event.target.value)} required maxLength={120} disabled={disabled}/></label><label className="schoolField">Продолжительность, минут<input type="number" min={5} max={240} step={1} required value={Number.isNaN(duration) ? "" : duration} onChange={event => setDuration(event.target.valueAsNumber)} disabled={disabled}/></label></div>
            <label className="schoolField">Цель урока <span className="schoolOptional">Необязательно</span><input value={objective} onChange={event => setObjective(event.target.value)} maxLength={1000} placeholder="Что ученики смогут объяснить после занятия" disabled={disabled}/></label>
            <label className="schoolField">Добавить эксперимент<select value="" onChange={event => { const id = event.target.value; if (id) setPlanIds(current => current.includes(id) || current.length >= 20 ? current : [...current, id]); }} disabled={disabled || planIds.length >= 20 || !experiments.some(item => !planIds.includes(item.id))}><option value="">Выберите следующий опыт</option>{experiments.filter(item => !planIds.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.title} · {item.duration} мин</option>)}</select></label>
            {chosenExperiments.length > 0 && <><ol className="schoolSequence">{chosenExperiments.map((experiment, index) => <li key={experiment.id}><div><b>{experiment.title}</b><span className="schoolMeta">{experiment.duration} мин · {experiment.age[0]}–{experiment.age[1]} лет</span></div><div className="schoolActions"><button type="button" className="ghost" aria-label={`Поднять «${experiment.title}»`} disabled={disabled || index === 0} onClick={() => moveExperiment(index, -1)}>Выше</button><button type="button" className="ghost" aria-label={`Опустить «${experiment.title}»`} disabled={disabled || index === chosenExperiments.length - 1} onClick={() => moveExperiment(index, 1)}>Ниже</button><button type="button" className="ghost" aria-label={`Убрать «${experiment.title}»`} disabled={disabled} onClick={() => setPlanIds(current => current.filter(id => id !== experiment.id))}>Убрать</button></div></li>)}</ol><p className="schoolHint">Опыты займут около {chosenExperiments.reduce((sum, item) => sum + item.duration, 0)} мин. Оставьте время на обсуждение и подготовку.</p><LessonMaterials experiments={chosenExperiments}/></>}
            <label className="schoolField">Заметки к проведению <span className="schoolOptional">Необязательно</span><textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={2000} rows={3} placeholder="Вопросы для обсуждения, порядок работы, выводы" disabled={disabled}/></label>
            <div className="schoolActions"><button className="primary" disabled={disabled || !experiments.length}>{busy === "plan" && <span className="spinner" aria-hidden="true"/>}{busy === "plan" ? "Сохраняем план..." : "Сохранить план урока"}</button></div>
          </form>
        </section>
        <section aria-labelledby="saved-plans-title"><div className="schoolSectionHead"><h2 id="saved-plans-title">Мои планы уроков</h2><span className="schoolMeta">{data.plans.length} всего</span></div>
          {!data.plans.length ? <div className="schoolEmpty"><h3>Подготовьте следующий урок</h3><p>Сохраните последовательность опытов в форме выше. План останется в вашем кабинете.</p></div> : <div className="schoolList">{data.plans.map(plan => <SavedPlan key={plan.id} plan={plan} experiments={experiments} onStart={onStart} disabled={disabled} deleting={busy === `delete-${plan.id}`} confirming={deleteId === plan.id} onAskDelete={() => setDeleteId(plan.id)} onCancelDelete={() => setDeleteId("")} onDelete={() => void perform(`delete-${plan.id}`, () => schoolApi.deletePlan(plan.id), () => { setData(current => ({ ...current, plans: current.plans.filter(item => item.id !== plan.id) })); setDeleteId(""); }, "План урока удалён.")}/>)}</div>}
        </section>
      </>}
    </div>}
  </main>;
}

function ResultReview({ result, title, classroom, disabled, busy, onSave }: {
  result: AssignmentResult; title: string; classroom: string; disabled: boolean; busy: boolean; onSave: (feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState(result.feedback);
  useEffect(() => setFeedback(result.feedback), [result.feedback]);
  return <article className="schoolItem">
    <div className="schoolRow"><div><h3>{result.display_name}</h3><p className="schoolMeta">@{result.username} · {classroom}</p></div><span className={`schoolStatus ${result.attempt_id ? "" : "closed"}`}>{result.attempt_id ? `${result.score} из ${result.total}` : "Ожидается работа"}</span></div>
    <p className="schoolText"><b>{title}</b>{result.submitted_at && <span className="schoolMeta"> · Сдано: {schoolDate(result.submitted_at)}</span>}</p>
    {result.attempt_id && <details className="schoolDetails"><summary>{result.feedback ? "Посмотреть работу и комментарий" : "Посмотреть работу и оставить комментарий"}</summary>
      <dl className="schoolObservations"><div><dt>Прогноз ученика</dt><dd>{result.prediction || "Прогноз не записан."}</dd></div><div><dt>Наблюдения</dt><dd>{result.observation || "Наблюдения не записаны."}</dd></div></dl>
      <LabSummary report={result.lab_result}/><MediaGallery attachments={result.media ?? []}/>
      <form className="schoolForm" onSubmit={event => { event.preventDefault(); onSave(feedback); }}><label className="schoolField">Комментарий ученику<textarea rows={3} value={feedback} maxLength={2000} disabled={disabled} onChange={event => setFeedback(event.target.value)} placeholder="Что удалось и над чем ещё поработать"/></label><div className="schoolActions"><button className="primary" disabled={disabled || feedback.trim() === result.feedback}>{busy && <span className="spinner" aria-hidden="true"/>}{busy ? "Сохраняем..." : "Сохранить комментарий"}</button>{result.reviewed_at && <span className="schoolMeta">Последнее изменение: {schoolDate(result.reviewed_at)}</span>}</div></form>
    </details>}
  </article>;
}

function LessonMaterials({ experiments }: { experiments: Experiment[] }) {
  const materials = [...new Set(experiments.flatMap(item => item.materials))];
  return <details className="schoolDetails"><summary>Материалы и безопасность ({materials.length} материалов)</summary><div className="schoolMaterials">{materials.map(id => <MaterialBadge key={id} id={id}/>)}</div><div className="schoolSafety"><h4>Перед проведением</h4>{experiments.map(item => <p key={item.id}><b>{item.title}:</b> {item.safety}</p>)}</div></details>;
}

function SavedPlan({ plan, experiments, onStart, disabled, deleting, confirming, onAskDelete, onCancelDelete, onDelete }: {
  plan: LessonPlan; experiments: Experiment[]; onStart: (experiment: Experiment) => void; disabled: boolean; deleting: boolean; confirming: boolean; onAskDelete: () => void; onCancelDelete: () => void; onDelete: () => void;
}) {
  const chosen = plan.experiment_ids.map(id => experiments.find(item => item.id === id)).filter((item): item is Experiment => !!item);
  return <article className="schoolItem"><div className="schoolRow"><div><h3>{plan.title}</h3><p className="schoolMeta">{plan.duration_minutes} мин · Опытов: {plan.experiment_ids.length}</p></div><button className="ghost" disabled={disabled} onClick={onAskDelete}>Удалить план</button></div>
    {plan.objective && <p className="schoolText"><b>Цель:</b> {plan.objective}</p>}
    {plan.notes && <p className="schoolText">{plan.notes}</p>}
    <ol className="schoolSequence">{chosen.map(experiment => <li key={experiment.id}><div><b>{experiment.title}</b><span className="schoolMeta">{experiment.duration} мин</span></div><button className="secondary" disabled={disabled} onClick={() => onStart(experiment)}>Запустить демонстрацию</button></li>)}</ol>
    {chosen.length > 0 && <LessonMaterials experiments={chosen}/>}
    {chosen.length !== plan.experiment_ids.length && <p className="schoolHint">Часть опытов сейчас недоступна в библиотеке.</p>}
    {confirming && <div className="schoolDelete" role="group" aria-label={`Удаление плана ${plan.title}`}><p>Удалить «{plan.title}»? Восстановить план будет нельзя.</p><div className="schoolActions"><button className="secondary" disabled={disabled} onClick={onCancelDelete}>Оставить план</button><button className="primary" disabled={disabled} onClick={onDelete}>{deleting && <span className="spinner" aria-hidden="true"/>}{deleting ? "Удаляем..." : "Удалить окончательно"}</button></div></div>}
  </article>;
}
