import { useState } from "react";
import type { Experiment, ExperimentPhase } from "../types";
import ExperimentIcon from "../components/ExperimentIcon";
import MaterialBadge from "../components/MaterialBadge";
import StepIllustration from "../components/StepIllustration";
import ExplanationPhoto from "../components/ExplanationPhoto";
import Quiz from "../components/Quiz";
import type { StudentAssignment } from "../schoolApi";
import type { Account } from "../api";
import ResultMedia from "../components/ResultMedia";
import ProgrammingLab from "../components/ProgrammingLab";
import EngineeringLab from "../components/EngineeringLab";
import LabSummary from "../components/LabSummary";
import type { LabReport } from "../labApi";
import ThemeToggle from "../components/ThemeToggle";
import SciencePhoto from "../components/SciencePhoto";
import { getExperimentPhoto } from "../data/photos";

type Props = {
  onHelp?:()=>void;
  accountRole?:Account["role"]|null;onAccount?:()=>void;backLabel?:string;assignment?:StudentAssignment|null;
  onSaved:()=>Promise<void>;e:Experiment;phase:ExperimentPhase;setPhase:(p:ExperimentPhase)=>void;
  step:number;setStep:(n:number)=>void;predict:string;setPredict:(v:string)=>void;
  answers:number[];setAnswers:(a:number[])=>void;onFinish:()=>void;onBack:()=>void;
};
export default function ExperimentView({e,phase,setPhase,step,setStep,predict,setPredict,answers,setAnswers,onFinish,onSaved,onBack,assignment,backLabel,accountRole,onAccount,onHelp}:Props) {
  const [observation,setObservation]=useState("");
  const [attemptId,setAttemptId]=useState<string|null>(null);
  const [labReport,setLabReport]=useState<LabReport|null>(null);
  const photo = getExperimentPhoto(e.id);
  const progress=phase==="predict"?15:phase==="steps"?35+step/e.steps.length*35:phase==="explain"?80:phase==="quiz"?90:100;
  return <div className="experimentPage">
    <header className="expHeader"><button onClick={onBack} className="back"><span aria-hidden="true">←</span> Назад</button><div data-guide="experiment-progress" className="expProgress"><span style={{width:`${progress}%`}}/></div><span>{Math.round(progress)}%</span><div className="sitePreferences"><ThemeToggle/>{onHelp&&<button className="guideLauncher" type="button" aria-label="Показать подсказки" title="Показать подсказки" onClick={onHelp}>?</button>}</div></header>
    <main className="experimentMain">
      {assignment&&<aside className="assignmentContext"><span className="eyebrow">Задание класса · {assignment.classroom_name}</span><h2>{assignment.title}</h2>{assignment.instructions&&<p>{assignment.instructions}</p>}<p>Ответы, прогноз, наблюдение{e.lab?" и результат испытания":""} будут доступны твоему учителю после сохранения результата.</p></aside>}
      <div data-guide="experiment-title" className="expIntro"><span className="bigEmoji"><ExperimentIcon id={e.id}/></span><div><span className="eyebrow">{e.subject}</span><h1>{e.title}</h1><p>{e.phenomenon}</p></div></div>
      {phase==="predict"&&photo&&<SciencePhoto photo={photo} className="experimentPhotoIntro" eager/>}
      {phase==="predict"&&<div className="phaseCard">
        <div className="phaseBadge">Шаг 1 · PREDICT</div><h2>Сначала предположи.</h2><p>{e.predict}</p>
        <div className="needBlock"><b>Что понадобится</b>{e.lab?<p>Только браузер и подключение к интернету. Робот и мост работают прямо на экране, специальное оборудование не нужно.</p>:<div className="needGrid">{e.materials.map(m=><MaterialBadge key={m} id={m}/>)}</div>}</div>
        <textarea aria-label="Мой прогноз" maxLength={2000} value={predict} onChange={x=>setPredict(x.target.value)} placeholder="Мой прогноз: я думаю, что..."/>
        <div className="safety"><div><b>{e.lab?"Как устроена модель":"Безопасность прежде всего"}</b><p>{e.safety}</p></div></div>
        <button className="primary continue" onClick={()=>setPhase("steps")}>Я готов наблюдать <span aria-hidden="true">→</span></button>
      </div>}
      {phase==="steps"&&<div className="phaseCard">
        <div className="phaseBadge">Шаг 2 · OBSERVE</div><h2>Проведи эксперимент</h2><div className="stepCounter">Шаг {step+1} из {e.steps.length}</div>
        <div className="currentStep"><span>{String(step+1).padStart(2,"0")}</span><p>{e.steps[step]}</p></div>
        {e.lab==="programming"?<ProgrammingLab onReport={setLabReport} initialReport={labReport?.kind==="programming"?labReport:null}/>:e.lab==="engineering"?<EngineeringLab onReport={setLabReport} initialReport={labReport?.kind==="engineering"?labReport:null}/>:<StepIllustration e={e} stepIndex={step}/>}
        <div className="stepDots">{e.steps.map((_,i)=><span key={i} className={i<=step?"on":""}/>)}</div>
        {step===e.steps.length-1&&<><textarea maxLength={2000} aria-label="Мои наблюдения" placeholder="Что получилось? Сравни с прогнозом…" value={observation} onChange={event=>setObservation(event.target.value)}/>{e.lab&&<p className="fieldHint">{labReport?"Последнее испытание сохранится вместе с наблюдением. Неудачный результат тоже помогает учиться.":"Запусти испытание с текущими настройками, прежде чем завершать опыт."}</p>}</>}
        <div className="stepBtns">{step>0&&<button className="secondary" onClick={()=>setStep(step-1)}><span aria-hidden="true">←</span> Назад</button>}{step<e.steps.length-1?<button className="primary" onClick={()=>setStep(step+1)}>Следующий шаг <span aria-hidden="true">→</span></button>:<button className="primary" disabled={!!e.lab&&!labReport} onClick={()=>setPhase("explain")}>Я закончил</button>}</div>
      </div>}
      {phase==="explain"&&<div className="phaseCard"><div className="phaseBadge">Шаг 3 · EXPLAIN</div><h2>Почему это произошло?</h2><ExplanationPhoto e={e}/><div className="explanation"><div className="explainArt"><ExperimentIcon id={e.id}/></div><div><p>{e.explanation}</p><div className="phenomenonBox"><b>Научное явление</b><span>{e.phenomenon}</span></div></div></div><LabSummary report={labReport}/><button className="primary continue" onClick={()=>setPhase("quiz")}>Проверим понимание <span aria-hidden="true">→</span></button></div>}
      {phase==="quiz"&&<Quiz lab={labReport?.config} onRecorded={result=>setAttemptId(result.attempt_id)} assignmentId={assignment?.id} prediction={predict} observation={observation} onSaved={onSaved} e={e} answers={answers} setAnswers={setAnswers} onFinish={onFinish}/>}
      {phase==="done"&&<div className="phaseCard doneCard"><div className="doneIcon">HL / ОПЫТ ЗАВЕРШЁН</div><div className="phaseBadge">ЭКСПЕРИМЕНТ ЗАВЕРШЁН</div><h2>Ты сделал это!</h2><p>Ты сделал прогноз, провёл опыт и разобрался в научном явлении.</p><LabSummary report={labReport}/>{accountRole==="student"&&attemptId&&<ResultMedia attemptId={attemptId} editable sharedWithTeacher={!!assignment} onChanged={onSaved}/>} {!accountRole&&<div className="mediaGuestNote"><p>Хочешь сохранить фото или видео результата? Зарегистрируйся как ученик. Этот опыт перейдёт в твой личный журнал, и ты сможешь прикрепить материалы там.</p>{onAccount&&<button className="secondary" onClick={onAccount}>Создать аккаунт ученика</button>}</div>}<button className="primary continue" onClick={onBack}>{backLabel??(assignment?"Вернуться к заданиям":"Вернуться к экспериментам")} <span aria-hidden="true">→</span></button></div>}
    </main>
  </div>;
}
