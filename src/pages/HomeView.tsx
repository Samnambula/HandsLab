import { useState } from "react";
import SciencePhoto from "../components/SciencePhoto";
import { getExperimentPhoto } from "../data/photos";

export default function HomeView({onStart,onLabs,completed,level,total}:{total:number;onStart:()=>void;onLabs?:()=>void;completed:number;level:string}) {
  const [hasOil, setHasOil] = useState(false);
  const bridgePhoto = getExperimentPhoto("bridge-lab");
  return <main className="heroWrap">
    <section className="hero">
      <div className="heroCopy">
        <div className="eyebrow">ДОМАШНЯЯ ЛАБОРАТОРИЯ · 8–15 ЛЕТ</div>
        <h1>Наука начинается<br/><em>с любопытства.</em></h1>
        <p>Обычные вещи. Неожиданные открытия. Выбирай материалы, проводи опыты и находи объяснение тому, что видишь.</p>
        <div className="heroBtns">
          <button data-guide="home-start" className="primary big" onClick={onStart}>Подобрать эксперимент <span aria-hidden="true">↗</span></button>
          <button className="secondary big" onClick={()=>document.getElementById("how")?.scrollIntoView({behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"})}>Как это работает</button>
        </div>
        <div className="heroNote"><b>{total} опытов</b><span>От домашних опытов до кода и инженерии</span></div>
      </div>
      <div className="liveDemo">
        <div className="demoHeader"><span>01 / ЖИВАЯ МОДЕЛЬ</span><span>ПЛОТНОСТЬ</span></div>
        <svg className="demoDiagram" viewBox="0 0 400 280" role="img" aria-label={hasOil?"Масло находится над водой в стакане":"Стакан с водой"}>
          <path d="M102 35v203h155V35" fill="none" stroke="currentColor" strokeWidth="2"/>
          <rect x="104" y="115" width="151" height="121" fill="#496456"/>
          <g className={`oilLayer ${hasOil?"visible":""}`}><rect x="104" y="73" width="151" height="42" fill="#98713c"/><path d="M257 89h39" stroke="currentColor"/><text x="304" y="94">масло</text></g>
          <path d="M257 177h39" stroke="currentColor"/><text x="304" y="182">вода</text>
          <path d="M83 73h12m-12 42h12m-12 42h12m-12 42h12" stroke="currentColor"/>
          <path d="M72 251h218" stroke="currentColor"/><text x="109" y="270" fontSize="11" letterSpacing="2">НАБЛЮДАЙ И СРАВНИВАЙ</text>
        </svg>
        <div className="demoControls"><div><h2>Смешаются ли они?</h2><p aria-live="polite">{hasOil?"Масло легче воды и не растворяется в ней. Оно остаётся сверху.":"В стакане вода. Добавь масло и посмотри, где оно окажется."}</p></div><button className="demoButton" onClick={()=>setHasOil(v=>!v)}>{hasOil?"Начать заново":"Добавить масло"}<span aria-hidden="true">{hasOil?"↺":"+"}</span></button></div>
      </div>
    </section>
    {onLabs&&<section className="homePhotoStory"><div><span className="eyebrow">STEM БЕЗ ОБОРУДОВАНИЯ</span><h2>Запрограммируй робота. Испытай мост.</h2><p>Напиши команды, измени конструкцию, проверь гипотезу. Две интерактивные лаборатории с видимым результатом каждого решения доступны прямо в браузере.</p><button data-guide="home-labs" className="primary" onClick={onLabs}>Открыть лаборатории <span aria-hidden="true">↗</span></button></div>{bridgePhoto&&<SciencePhoto photo={bridgePhoto} variant="feature"/>}</section>}
    <section id="how" className="how">
      <div className="sectionTitle"><span>МЕТОД</span><div><h2>Думай как исследователь.</h2><p>Три этапа, которые помогают понять каждый опыт.</p></div></div>
      <ol className="methodList">
        <li><span>01</span><h3>Предскажи</h3><p>Сделай предположение до начала опыта.</p></li>
        <li><span>02</span><h3>Наблюдай</h3><p>Выполни шаги и сравни результат с прогнозом.</p></li>
        <li><span>03</span><h3>Объясни</h3><p>Разберись, какое научное явление ты увидел.</p></li>
      </ol>
    </section>
    <section className="dashboardStrip"><div><small>Твой прогресс</small><b>{level}</b></div><div className="meter" aria-hidden="true"><span style={{width:`${Math.min(completed/Math.max(total,1)*100,100)}%`}}/></div><div><b>{completed}/{total}</b><small>экспериментов</small></div></section>
  </main>;
}
