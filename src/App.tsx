import { useEffect, useRef, useState } from "react";
import { api, type Account, type Match, type Progress } from "./api";
import { MaterialsContext } from "./MaterialsContext";
import type { Experiment, ExperimentPhase, Material } from "./types";
import HomeView from "./pages/HomeView";
import MaterialsView from "./pages/MaterialsView";
import CatalogView from "./pages/CatalogView";
import ExperimentView from "./pages/ExperimentView";
import TeacherView from "./pages/TeacherView";
import AuthView from "./pages/AuthView";
import AccountView from "./pages/AccountView";
import TeacherWorkspace from "./pages/TeacherWorkspace";
import StudentWorkspace from "./pages/StudentWorkspace";
import type { StudentAssignment } from "./schoolApi";
import ThemeToggle from "./components/ThemeToggle";
import OnboardingHint from "./components/OnboardingHint";
import { useOnboarding } from "./useOnboarding";
import { guideSteps, type GuideAction } from "./onboarding";

type Screen = "home" | "materials" | "catalog" | "experiment" | "teacher" | "account" | "school";
const emptyProgress: Progress = {completed:[],count:0,level:"Исследователь",badges:[],attempts:[]};
const message = (error: unknown) => error instanceof Error ? error.message : "Что-то пошло не так. Попробуй ещё раз.";

export default function App() {
  const [screen,setScreen] = useState<Screen>("home");
  const [catalogDirection,setCatalogDirection] = useState("all");
  const [selected,setSelected] = useState<string[]>([]), [age,setAge] = useState(12);
  const [current,setCurrent] = useState<Experiment|null>(null);
  const [assignment,setAssignment] = useState<StudentAssignment|null>(null);
  const [experimentReturn,setExperimentReturn] = useState<"school"|"catalog">("catalog");
  const [teacherTab,setTeacherTab] = useState<"classes"|"assignments"|"results"|"plans">("classes");
  const [schoolNavigation,setSchoolNavigation] = useState(0);
  const [phase,setPhase] = useState<ExperimentPhase>("predict"), [step,setStep] = useState(0);
  const [answers,setAnswers] = useState<number[]>([]), [predict,setPredict] = useState(""), [search,setSearch] = useState("");
  const [experiments,setExperiments] = useState<Experiment[]>([]), [materials,setMaterials] = useState<Material[]>([]);
  const [progress,setProgress] = useState<Progress>(emptyProgress);
  const [user,setUser] = useState<Account|null>(null);
  const [authStatus,setAuthStatus] = useState<"loading"|"ready"|"error">("loading");
  const [authError,setAuthError] = useState(""), [sessionRetry,setSessionRetry] = useState(0);
  const [identityRevision,setIdentityRevision] = useState(0);
  const identity = useRef(0);
  const [matches,setMatches] = useState<Match[]>([]), [loading,setLoading] = useState(true);
  const [error,setError] = useState(""), [retry,setRetry] = useState(0);
  const [progressError,setProgressError] = useState(""), [progressLoading,setProgressLoading] = useState(true);
  const [matching,setMatching] = useState(false), [matchError,setMatchError] = useState("");
  const [matchRetry,setMatchRetry] = useState(0);
  const guide = useOnboarding(screen,user,!loading && !error && authStatus === "ready");
  const hints = guideSteps(screen,user?.role ?? null);

  function navigate(next: Screen) { guide.dismiss(); setScreen(next); document.documentElement.scrollTop = 0; }
  function changeIdentity(account: Account | null) {
    guide.dismiss();
    identity.current++;
    setAssignment(null); setCurrent(null);
    setUser(account); setProgress(emptyProgress); setProgressError(""); setAuthError("");
    setProgressLoading(true); setAuthStatus("ready"); setIdentityRevision(n => n+1);
  }
  useEffect(() => {
    let active = true; setLoading(true); setError("");
    Promise.all([api.experiments(),api.materials()]).then(([e,m]) => {
      if(active) { setExperiments(e); setMaterials(m); }
    }).catch(e => { if(active) setError(message(e)); }).finally(() => { if(active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    let active = true; setAuthStatus("loading"); setAuthError(""); setProgress(emptyProgress);
    api.session().then(account => { if(active) changeIdentity(account); })
      .catch(e => { if(active) { setAuthStatus("error"); setAuthError(message(e)); setProgressLoading(false); } });
    return () => { active = false; };
  }, [sessionRetry]);

  useEffect(() => {
    function expired() { changeIdentity(null); setAuthError("Сессия завершилась. Войди снова, чтобы открыть свой прогресс."); navigate("account"); }
    window.addEventListener("handslab:session-expired", expired);
    return () => window.removeEventListener("handslab:session-expired", expired);
  }, []);

  useEffect(() => {
    function changed(event: StorageEvent) {
      if(event.key === "handslab_session_revision") {
        identity.current++;
        setUser(null); setCurrent(null); setAssignment(null); setProgress(emptyProgress); setSessionRetry(n => n+1);
      }
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  useEffect(() => {
    if(authStatus !== "ready") return;
    let active = true; setProgressLoading(true);
    api.progress().then(p => { if(active) { setProgress(p); setProgressError(""); } })
      .catch(e => { if(active) setProgressError(message(e)); })
      .finally(() => { if(active) setProgressLoading(false); });
    return () => { active = false; };
  }, [authStatus,identityRevision,retry]);

  useEffect(() => {
    let active = true; setMatches([]); setMatchError(""); setMatching(selected.length > 0);
    if(!selected.length) return;
    const timer = setTimeout(() => {
      api.match(selected,age).then(rows => { if(active) setMatches(rows); })
        .catch(e => { if(active) setMatchError(message(e)); }).finally(() => { if(active) setMatching(false); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [selected,age,matchRetry]);

  const start = (e: Experiment, assigned?: StudentAssignment, returnTo: "school"|"catalog" = "catalog") => { setCurrent(e); setAssignment(assigned ?? null); setExperimentReturn(assigned ? "school" : returnTo); setPhase("predict"); setStep(0); setAnswers([]); setPredict(""); navigate("experiment"); };
  const openSchool = (tab: "classes"|"assignments"|"results"|"plans" = "classes") => { setTeacherTab(tab); setSchoolNavigation(n => n+1); navigate("school"); };
  useEffect(() => { if(screen === "experiment" && !current) navigate("account"); }, [current,screen]);
  const refreshProgress = async () => {
    const started = identity.current;
    const updated = await api.progress();
    if(started === identity.current) { setProgress(updated); setProgressError(""); }
  };
  const authenticated = (account: Account) => { changeIdentity(account); navigate("account"); };
  const logout = () => { changeIdentity(null); navigate("home"); };
  function guideAction(action: GuideAction) {
    guide.dismiss();
    if(action === "history") {
      document.querySelector('[data-guide="account-history"]')?.scrollIntoView({behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});
    } else if(action === "labs") {
      setSearch("");setCatalogDirection("digital");navigate("catalog");
    } else if(action === "catalog") {
      setSearch("");setCatalogDirection("all");navigate("catalog");
    } else if(action === "classes" || action === "assignments" || action === "results" || action === "plans") {
      openSchool(action);
    } else navigate(action);
  }
  if(loading) return <main className="page loadingState" role="status"><span className="spinner" aria-hidden="true"/><h1>Загружаем лабораторию…</h1></main>;
  if(error) return <main className="page"><h1>Не удалось загрузить лабораторию</h1><p role="alert">{error}</p><button className="primary" onClick={() => setRetry(n => n+1)}>Повторить</button></main>;

  return <MaterialsContext.Provider value={materials}><div className="app">
    {screen !== "experiment" && <header className="topbar">
      <button className="brand" onClick={() => navigate("home")} aria-label="HandsLab"><span className="brandMark" aria-hidden="true">H</span><span>Hands<span>Lab</span></span></button>
      <nav aria-label="Основные разделы">{([["home","Главная"],["materials","Подбор"],["catalog","Эксперименты"],["teacher","Учителю"]] as const).map(([target,label]) => <button data-guide={target === "catalog" ? "catalog-nav" : undefined} key={target} className={screen === target ? "active" : ""} aria-current={screen === target ? "page" : undefined} onClick={() => navigate(target)}>{label}</button>)}{user && authStatus === "ready" && <button className={screen === "school" ? "active" : ""} aria-current={screen === "school" ? "page" : undefined} onClick={() => openSchool()}>{user.role === "teacher" ? "Мои классы" : "Мои задания"}</button>}</nav>
      <div className="progressMini" aria-label={`${progress.count} опытов пройдено`}><b>{progressLoading ? "…" : progress.count}</b><span>пройдено</span></div>
      <button data-guide="account" className={`accountNav ${screen === "account" ? "active" : ""}`} onClick={() => navigate("account")} aria-current={screen === "account" ? "page" : undefined}>{authStatus === "loading" ? <><span className="spinner" aria-hidden="true"/><span>Аккаунт</span></> : user ? <><span className="sessionLabel">{user.role === "teacher" ? "Учитель" : "Ученик"}</span><span>Мой кабинет</span></> : "Войти"}</button>
      <div className="sitePreferences"><ThemeToggle/><button className="guideLauncher" type="button" aria-label="Показать подсказки" title="Показать подсказки" onClick={guide.replay}>?</button></div>
    </header>}
    {authError && <div className="page formError" role="alert">{authError}{authStatus === "error" && <button className="textBtn" onClick={() => setSessionRetry(n => n+1)}>Повторить подключение</button>}</div>}
    {progressError && <div className="page formError" role="alert">Прогресс недоступен: {progressError} <button className="textBtn" onClick={() => void refreshProgress().catch(e => setProgressError(message(e)))}>Повторить загрузку прогресса</button></div>}
    <div key={screen} className="screenTransition">
      {screen === "home" && <HomeView onLabs={() => {setSearch("");setCatalogDirection("digital");navigate("catalog");}} onStart={() => navigate("materials")} completed={progress.count} level={progress.level} total={experiments.length}/>}
      {screen === "materials" && <><MaterialsView loading={matching} error={matchError} selected={selected} toggle={id => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s,id])} age={age} setAge={setAge} matches={matches} onStart={start} onCatalog={() => navigate("catalog")}/>{matchError && <div className="page"><button className="secondary" onClick={() => setMatchRetry(n => n+1)}>Повторить подбор</button></div>}</>}
      {screen === "catalog" && <CatalogView direction={catalogDirection} setDirection={setCatalogDirection} experiments={experiments} search={search} setSearch={setSearch} age={age} done={progress.completed} onStart={start}/>}
      {screen === "experiment" && current && <ExperimentView onHelp={guide.replay} key={`${current.id}:${assignment?.id ?? "personal"}:${identityRevision}`} accountRole={user?.role ?? null} onAccount={() => navigate("account")} assignment={assignment} backLabel={experimentReturn === "school" && user?.role === "teacher" ? "Вернуться к планам уроков" : undefined} e={current} phase={phase} setPhase={setPhase} step={step} setStep={setStep} predict={predict} setPredict={setPredict} answers={answers} setAnswers={setAnswers} onFinish={() => setPhase("done")} onSaved={refreshProgress} onBack={() => navigate(experimentReturn)}/>}
      {screen === "teacher" && <TeacherView onStart={() => navigate("catalog")}/>}
      {screen === "school" && (authStatus === "loading" ? <main className="page loadingState" role="status"><span className="spinner" aria-hidden="true"/>Проверяем аккаунт…</main> : user && authStatus === "ready" ? user.role === "teacher" ? <TeacherWorkspace key={`${user.id}:${schoolNavigation}`} initialTab={teacherTab} experiments={experiments} onStart={e => { setTeacherTab("plans"); start(e,undefined,"school"); }}/> : <StudentWorkspace key={user.id} experiments={experiments} onStart={start}/> : <AuthView onAuthenticated={authenticated} onRegistered={guide.registered}/>)}
      {screen === "account" && (authStatus === "loading" ? <main className="page loadingState" role="status"><span className="spinner" aria-hidden="true"/>Проверяем аккаунт…</main> : user ? <AccountView key={user.id} user={user} progress={progress} experiments={experiments} loading={progressLoading} onLogout={logout} onCatalog={() => navigate("catalog")} onTeacher={() => navigate("teacher")} onSchool={openSchool} onProgressChanged={refreshProgress}/> : <AuthView onAuthenticated={authenticated} onRegistered={guide.registered}/>)}
    </div>
    {guide.active && hints[guide.active.index] && <OnboardingHint key={`${guide.active.storageKey}:${screen}`} step={{...hints[guide.active.index],onAction:hints[guide.active.index].action ? () => guideAction(hints[guide.active!.index].action!) : undefined}} stepIndex={guide.active.index} total={hints.length} onNext={() => guide.next(hints.length)} onDismiss={guide.dismiss}/>}
  </div></MaterialsContext.Provider>;
}
