import type { Experiment } from "../types";
import ExperimentIcon from "./ExperimentIcon";
import MaterialBadge from "./MaterialBadge";
import SciencePhoto from "./SciencePhoto";
import { getExperimentPhoto } from "../data/photos";

export default function ExperimentCard({e,completed=false,onStart}:{e:Experiment;completed?:boolean;onStart:(e:Experiment)=>void}) {
  const photo = getExperimentPhoto(e.id);
  return <article className="expCard">
    {photo&&<SciencePhoto photo={photo} variant="card"/>}
    <div className="expTop"><span className="emoji"><ExperimentIcon id={e.id}/></span><span className="subject">{e.subject}</span>{completed&&<span className="completed">Пройдено</span>}</div>
    <h3>{e.title}</h3><p>{e.description}</p>
    <div className="expMeta"><span>{e.duration>=60?`${Math.round(e.duration/60)} ч`:`${e.duration} мин`}</span><span>{e.level}</span></div>
    <div className="cardBottom">{e.lab?<span className="digitalBadge">Без оборудования · в браузере</span>:<div className="dots">{e.materials.slice(0,4).map(m=><MaterialBadge key={m} id={m} compact/>)}</div>}<button className="smallBtn" onClick={()=>onStart(e)}>Открыть <span aria-hidden="true">↗</span></button></div>
  </article>;
}
