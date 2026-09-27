import type { Experiment } from "../types";
import ExperimentCard from "../components/ExperimentCard";
import "../lab-summary.css";
const directions = [["all","Все направления"],["digital","Без оборудования"],["science","Естественные науки"],["programming","Программирование"],["engineering","Инженерия"]] as const;
export default function CatalogView({experiments,search,setSearch,age,done,onStart,direction="all",setDirection}:{experiments:Experiment[];search:string;setSearch:(s:string)=>void;age:number;done:string[];onStart:(e:Experiment)=>void;direction?:string;setDirection?:(value:string)=>void}) {
  const list=experiments.filter(x=>(x.title+" "+x.subject+" "+x.phenomenon).toLowerCase().includes(search.trim().toLowerCase())&&x.age[0]<=age&&x.age[1]>=age&&(direction==="all"||(direction==="digital"?!!x.lab:direction==="science"?!x.lab:x.lab===direction)));
  return <main className="page"><div className="pageHead"><div><div className="eyebrow">БИБЛИОТЕКА</div><h1>Эксперименты</h1><p>Сценарии для возраста {age} лет. Выбери то, что хочется исследовать.</p></div><label data-guide="catalog-search" className="search"><span className="srOnly">Поиск эксперимента</span><input placeholder="Поиск эксперимента..." value={search} onChange={e=>setSearch(e.target.value)}/><span aria-hidden="true">↵</span></label></div>
    {setDirection&&<nav data-guide="directions" className="catalogDirections" aria-label="Направление эксперимента">{directions.map(([value,label])=><button key={value} aria-pressed={direction===value} onClick={()=>setDirection(value)}>{label}</button>)}</nav>}
    {list.length===0&&<p className="empty" role="status">По этому запросу опытов нет.</p>}<div className="catalogGrid">{list.map(x=><ExperimentCard key={x.id} e={x} completed={done.includes(x.id)} onStart={onStart}/>)}</div>
  </main>;
}
