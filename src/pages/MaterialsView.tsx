import { useContext } from "react";
import { MaterialsContext } from "../MaterialsContext";
import type { Experiment } from "../types";
import ExperimentCard from "../components/ExperimentCard";
import MaterialIcon from "../components/MaterialIcon";

export default function MaterialsView({selected,toggle,age,setAge,matches,onStart,onCatalog,loading=false,error=""}:{loading?:boolean;error?:string;selected:string[];toggle:(id:string)=>void;age:number;setAge:(n:number)=>void;matches:{x:Experiment;score:number;missing_materials:string[];ready:boolean}[];onStart:(e:Experiment)=>void;onCatalog:()=>void}) {
  const materials=useContext(MaterialsContext);
  return <main className="page">
    <div className="pageHead"><div><div className="eyebrow">ПОДБОР ЭКСПЕРИМЕНТА</div><h1>Что есть под рукой?</h1><p>Отметь материалы, и мы найдём подходящие опыты.</p></div><div data-guide="age" className="ageBox"><label htmlFor="age">Возраст</label><select id="age" value={age} onChange={e=>setAge(+e.target.value)}>{Array.from({length:8},(_,i)=><option key={i} value={8+i}>{8+i} лет</option>)}</select></div></div>
    <div data-guide="materials" className="materialGrid">{materials.map(m=><button key={m.id} aria-pressed={selected.includes(m.id)} className={`material ${selected.includes(m.id)?"chosen":""}`} onClick={()=>toggle(m.id)}><span className="materialIcon"><MaterialIcon id={m.id}/></span><span className="materialName">{m.label}</span><span className="materialSelect" aria-hidden="true">{selected.includes(m.id)?"−":"+"}</span></button>)}</div>
    <div className="selectionBar"><div><b>{selected.length}</b> материалов выбрано</div><button className="ghost" onClick={()=>selected.forEach(toggle)}>Сбросить</button></div>
    <section className="recommend"><div className="recommendHead"><div><span className="eyebrow">ПО ТВОИМ МАТЕРИАЛАМ</span><h2>Подходящие эксперименты</h2></div><button className="textBtn" onClick={onCatalog}>Смотреть все <span aria-hidden="true">↗</span></button></div>
      {loading?<div className="loadingState compactLoading" role="status"><span className="spinner" aria-hidden="true"/>Подбираем опыты…</div>:error?<p role="alert" className="formError">{error}</p>:matches.length===0?<div className="empty"><h3>{selected.length?"Подходящих опытов пока нет":"Выбери хотя бы один материал"}</h3><p>{selected.length?"Добавь материалы или измени возраст.":"Например, отметь соду и уксус."}</p></div>:<div className="matchGrid">{matches.slice(0,4).map(({x,missing_materials,ready})=><div key={x.id}><ExperimentCard e={x} onStart={onStart}/><p className="matchNote">{ready?"Все материалы есть":"Ещё понадобится: "+missing_materials.map(id=>materials.find(m=>m.id===id)?.label??id).join(", ")}</p></div>)}</div>}
    </section>
  </main>;
}
