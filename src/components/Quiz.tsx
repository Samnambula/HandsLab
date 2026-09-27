import { useRef, useState } from "react";
import type { Experiment } from "../types";
import { api, type Result } from "../api";
import type { LabConfig } from "../labApi";
export default function Quiz({e,answers,setAnswers,onFinish,prediction,observation,onSaved,assignmentId,onRecorded,lab}:{e:Experiment;answers:number[];setAnswers:(a:number[])=>void;onFinish:()=>void;prediction:string;observation:string;onSaved:()=>Promise<void>;assignmentId?:string;onRecorded?:(result:Result)=>void;lab?:LabConfig}) {
 const [result,setResult]=useState<Result|null>(null), [busy,setBusy]=useState(false), [error,setError]=useState("");
 const submission=useRef(crypto.randomUUID()), sending=useRef(false);
 const submit=async()=>{
  if(sending.current)return; sending.current=true;setBusy(true);setError("");
  try { const saved=result??await (lab ? api.submit(e.id,answers,prediction,observation,submission.current,assignmentId,lab) : assignmentId ? api.submit(e.id,answers,prediction,observation,submission.current,assignmentId) : api.submit(e.id,answers,prediction,observation,submission.current));setResult(saved);onRecorded?.(saved);await onSaved(); }
  catch(e){setError(e instanceof Error?e.message:"Не удалось сохранить результат");}
  finally{sending.current=false;setBusy(false);}
 };
 const q=e.quiz[answers.length];
 if(q)return <div className="phaseCard"><div className="phaseBadge"> MINI QUIZ · {answers.length+1}/{e.quiz.length}</div><h2>{q.q}</h2><div className="options">{q.options.map((o,i)=><button key={o} onClick={()=>setAnswers([...answers,i])}><span>{String.fromCharCode(65+i)}</span>{o}<span aria-hidden="true">→</span></button>)}</div></div>;
 return <div className="phaseCard quizResult" aria-busy={busy}><div className="phaseBadge"> РЕЗУЛЬТАТ</div>
  {result?<><h2>{result.score} из {result.total}</h2><p>{assignmentId ? "Работа отправлена учителю и сохранена в твоём журнале." : "Результат сохранён."} {result.score===result.total?"Отлично! Ты понял принцип опыта.":"Можно перечитать объяснение и попробовать снова."}</p></>:<><h2>Ответы готовы</h2><p>{assignmentId ? "Сохрани результат, чтобы отправить учителю ответы, прогноз и наблюдение." : "Проверь ответы и сохрани свой результат."}</p></>}
  {error&&<p role="alert">{error}</p>}
  {(!result||error)?<button className="primary continue" disabled={busy} onClick={submit}>{busy?<><span className="spinner" aria-hidden="true"/>Сохраняем…</>:error?"Повторить":"Проверить ответы"}</button>:<button className="primary continue" disabled={busy} onClick={onFinish}>Завершить эксперимент </button>}
 </div>;
}
