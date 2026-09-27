import type { LabReport } from "../labApi";
import "../lab-summary.css";

export default function LabSummary({report}:{report?:LabReport|null}) {
  if(!report) return null;
  return <section className="labSummary" aria-label="Результат испытания">
    <span className="eyebrow">{report.kind === "programming" ? "Программа робота" : "Испытание моста"}</span>
    <h3>{report.success ? "Испытание выполнено успешно" : "Результат для следующей попытки"}</h3>
    <p>{report.summary}</p>
    <dl className="labSummaryMetrics">{report.metrics.map(metric => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl>
    <details><summary>{report.kind === "programming" ? "Посмотреть программу" : "Параметры конструкции"}</summary>
      {report.kind === "programming" ? <><p>Маршрут: {report.config.challenge === "delivery" ? "Доставка" : "Лестница"}</p><pre className="labSavedCode">{report.config.code}</pre></> : <p>Пролёт {report.config.span_cm} см · ширина {report.config.width_cm} см · слоёв: {report.config.layers} · нагрузка {report.config.load_g} г · {report.config.orientation === "flat" ? "плашмя" : "на ребро"}. Это расчёт учебной модели.</p>}
    </details>
  </section>;
}
