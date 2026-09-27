import SciencePhoto from "../components/SciencePhoto";
import { teachingPhoto } from "../data/photos";

export default function TeacherView({onStart}:{onStart:()=>void}) {
  return <main className="page teacherPage">
    <section className="teacherHero"><div><div className="eyebrow">ДЛЯ УЧИТЕЛЯ</div><h1>Открытия,<br/><em>которые объединяют.</em></h1><p>Покажите опыт всему классу. Соберите предположения, проведите эксперимент вместе и обсудите результат.</p><button data-guide="teacher-demo" className="primary big" onClick={onStart}>Запустить демонстрацию <span aria-hidden="true">↗</span></button></div>
    <div className="lessonSheet"><div className="demoHeader"><span>ПЛАН ЗАНЯТИЯ</span><span>HandsLab</span></div><h2>От вопроса<br/>к объяснению.</h2><ol><li><b>До опыта</b><span>Обсудите вопрос и запишите прогнозы учеников.</span></li><li><b>Во время</b><span>Следуйте инструкции на экране и наблюдайте за изменениями.</span></li><li><b>После опыта</b><span>Сравните предположения с результатом и пройдите вопросы.</span></li></ol><p className="sheetNote">Демонстрация открывает библиотеку готовых опытов.</p></div></section>
    <div className="teacherFeatures"><div><span className="eyebrow">ПОДГОТОВКА</span><h3>Материалы под рукой</h3><p>Подберите сценарий по возрасту и доступным материалам до начала урока.</p></div><div><span className="eyebrow">ПРОВЕДЕНИЕ</span><h3>Понятный маршрут</h3><p>В каждом опыте есть предупреждения, пошаговая инструкция и научное объяснение.</p></div></div>
    <section className="teacherPhotoStory"><SciencePhoto photo={teachingPhoto} variant="feature"/><div><span className="eyebrow">УЧИМСЯ ЧЕРЕЗ НАБЛЮДЕНИЕ</span><h2>Один опыт. Разные вопросы.</h2><p>Предложите ученикам изменить одно условие, зафиксировать наблюдение и сравнить результаты. Для первого исследования достаточно семян, воды и простых материалов.</p><p>Фотографии помогают рассмотреть детали. Свои снимки и видео ученики могут приложить к завершённой работе, а вы сможете обсудить их в результатах класса.</p></div></section>
  </main>;
}
