import type { Experiment } from "../types";
import MaterialBadge from "./MaterialBadge";
import MaterialIcon from "./MaterialIcon";
import ExperimentIcon from "./ExperimentIcon";

function actionLabel(text:string) {
  const t=text.toLowerCase();
  if(t.includes("налей")||t.includes("залей")||t.includes("капни")) return "Добавь жидкость";
  if(t.includes("насып")||t.includes("полож")||t.includes("опусти")||t.includes("встав")) return "Помести материал";
  if(t.includes("соедин")||t.includes("закреп")||t.includes("накрой")) return "Собери конструкцию";
  if(/(?:^|\s)(?:подож|остав)/u.test(t)) return "Подожди";
  if(t.includes("наблюд")||t.includes("сравн")||t.includes("измер")) return "Наблюдай результат";
  if(t.includes("нагре")||t.includes("прогре")) return "Осторожно нагрей";
  return "Выполни шаг";
}

export default function StepIllustration({e,stepIndex}:{e:Experiment;stepIndex:number}) {
  const hero=e.materials[0];
  const support=e.materials.slice(1,4);
  return <div className="stepIllustration">
    <div className="stepIllustrationHeader"><span>Визуальная подсказка</span><b>Шаг {stepIndex+1}</b></div>
    <div className="stepScene">
      <div className="stepSceneMaterials"><MaterialBadge id={hero}/><div className="stepSceneSupport">{support.map(m=><MaterialBadge key={m} id={m} compact/>)}</div></div>
      <div className="stepSceneCenter"><div className="sceneCard"><div className="sceneObject main"><MaterialIcon id={hero} size={58}/></div><div className="sceneArrow"><span aria-hidden="true">→</span></div><div className="sceneObject experiment"><ExperimentIcon id={e.id}/></div></div>
      <div className="sceneAction"><span className="sceneActionTag">Что делаем</span><b>{actionLabel(e.steps[stepIndex])}</b><p>{e.steps[stepIndex]}</p></div></div>
    </div>
  </div>;
}
