import { useEffect, useId, useRef, useState } from "react";
import { labApi, type EngineeringConfig, type EngineeringReport } from "../labApi";
import "../engineering-lab.css";

type Props = { onReport: (report: EngineeringReport | null) => void; initialReport?: EngineeringReport | null };
type Parameter = "span_cm" | "width_cm" | "layers" | "load_g";
type Draft = Record<Parameter, string>;
type HistoryEntry = { number: number; report: EngineeringReport };
const defaults: EngineeringConfig = { kind: "engineering", span_cm: 40, width_cm: 10, layers: 1, load_g: 500, orientation: "flat" };
const controls: { key: Parameter; label: string; min: number; max: number; sliderStep: number; hint: string }[] = [
  { key: "span_cm", label: "Пролёт, см", min: 20, max: 80, sliderStep: 1, hint: "Расстояние между опорами" },
  { key: "width_cm", label: "Ширина полосы, см", min: 4, max: 20, sliderStep: 1, hint: "Ширина материала до поворота балки" },
  { key: "layers", label: "Количество слоёв", min: 1, max: 8, sliderStep: 1, hint: "Один слой имеет толщину 2 мм" },
  { key: "load_g", label: "Нагрузка, г", min: 50, max: 2000, sliderStep: 50, hint: "Груз в середине пролёта" },
];
const toDraft = (config: EngineeringConfig): Draft => ({ span_cm: String(config.span_cm), width_cm: String(config.width_cm), layers: String(config.layers), load_g: String(config.load_g) });
const number = (value: number, digits = 2) => value.toLocaleString("ru-RU", { maximumFractionDigits: digits });

function validate(draft: Draft) {
  const errors: Partial<Record<Parameter, string>> = {};
  for (const field of controls) {
    const value = Number(draft[field.key]);
    if (!draft[field.key].trim() || !Number.isFinite(value) || value < field.min || value > field.max) errors[field.key] = `Введи число от ${field.min} до ${field.max}.`;
    else if (field.key === "layers" && !Number.isInteger(value)) errors[field.key] = "Количество слоёв должно быть целым.";
  }
  return errors;
}

export default function EngineeringLab({ onReport, initialReport = null }: Props) {
  const [config, setConfig] = useState<EngineeringConfig>(() => initialReport?.config ?? { ...defaults });
  const [draft, setDraft] = useState<Draft>(() => toDraft(initialReport?.config ?? defaults));
  const [report, setReport] = useState<EngineeringReport | null>(initialReport);
  const [history, setHistory] = useState<HistoryEntry[]>(() => initialReport ? [{ number: 1, report: initialReport }] : []);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(initialReport ? 1 : 0);
  const working = useRef(false);
  const generation = useRef(0);
  const notify = useRef(onReport);
  notify.current = onReport;
  const id = useId();
  const errors = validate(draft);
  const valid = Object.keys(errors).length === 0;

  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, []);

  function invalidate() {
    setReport(null);
    setDirty(true);
    setError("");
    notify.current(null);
  }

  function changeParameter(key: Parameter, raw: string) {
    if (working.current) return;
    const next = { ...draft, [key]: raw };
    setDraft(next);
    if (!validate(next)[key]) setConfig(current => ({ ...current, [key]: Number(raw) }));
    invalidate();
  }

  function changeConfig(next: EngineeringConfig) {
    if (working.current) return;
    setConfig(next);
    setDraft(toDraft(next));
    invalidate();
  }

  async function run() {
    if (working.current || !valid) return;
    const revision = generation.current;
    const submitted: EngineeringConfig = { ...config, span_cm: Number(draft.span_cm), width_cm: Number(draft.width_cm), layers: Number(draft.layers), load_g: Number(draft.load_g) };
    working.current = true;
    setBusy(true);
    setError("");
    setReport(null);
    notify.current(null);
    try {
      const result = await labApi.run(submitted);
      if (generation.current !== revision) return;
      if (result.kind !== "engineering") throw new Error("Сервер вернул результат другой лаборатории. Повтори испытание.");
      setReport(result);
      setDirty(false);
      const entry = { number: ++sequence.current, report: result };
      setHistory(items => [entry, ...items].slice(0, 5));
      notify.current(result);
    } catch (caught) {
      if (generation.current === revision) setError(caught instanceof Error ? caught.message : "Не удалось провести испытание. Попробуй ещё раз.");
    } finally {
      if (generation.current === revision) { working.current = false; setBusy(false); }
    }
  }

  const spanPixels = config.span_cm * 5;
  const middle = 245;
  const left = middle - spanPixels / 2;
  const right = middle + spanPixels / 2;
  const beamY = 142;
  const beamThickness = config.orientation === "flat" ? Math.max(3, config.layers * 2) : config.width_cm * 2.5;
  const bend = report ? Math.min(58, Math.max(.6, report.deflection_mm * 5)) : 0;
  const sectionWidth = config.orientation === "flat" ? config.width_cm * 3 : config.layers * 2.5;
  const sectionHeight = config.orientation === "flat" ? config.layers * 2.5 : config.width_cm * 3;
  const beamPath = `M ${left} ${beamY} Q ${middle} ${beamY + bend * 2} ${right} ${beamY}`;
  const weightWidth = 28 + config.load_g / 100;

  return <section className="bridgeLab" aria-labelledby={`${id}-title`}>
    <header className="bridgeLabHead"><div><span className="eyebrow">ИНЖЕНЕРНАЯ ЛАБОРАТОРИЯ</span><h2 id={`${id}-title`}>Как сделать мост прочнее?</h2></div><p>Измени конструкцию и проверь, как она выдержит нагрузку.</p></header>
    <div className="bridgeLabGoal"><b>Учебная задача</b><p>Перекрой пролёт от 40 см и выдержи груз от 500 г, используя не больше 3 слоёв. Мост должен пройти проверку прогиба и прочности.</p><span>Другие параметры тоже можно исследовать.</span></div>
    <div className="bridgeLabPresets" aria-label="Быстрые настройки"><span>Начни с варианта</span><button type="button" disabled={busy} onClick={() => changeConfig({ ...defaults })}>Тонкая балка</button><button type="button" disabled={busy} onClick={() => changeConfig({ ...config, layers: 3 })}>Усилить слоями</button><button type="button" disabled={busy} onClick={() => changeConfig({ ...config, orientation: "edge" })}>Поставить на ребро</button></div>
    <div className="bridgeLabDrawing">
      <svg viewBox="0 0 640 290" role="img" aria-label={`Модель моста: пролёт ${number(config.span_cm)} см, ширина ${number(config.width_cm)} см, ${config.layers} слоёв, ${config.orientation === "flat" ? "плашмя" : "на ребре"}, груз ${number(config.load_g)} г${report ? `, прогиб ${number(report.deflection_mm)} мм` : ", испытание ещё не проведено"}`}>
        <title>Схема балки на двух опорах с грузом посередине</title>
        <path className="bridgeLabGround" d="M 26 238 H 466"/>
        <path className="bridgeLabSupport" d={`M ${left - 16} 238 L ${left} ${beamY + beamThickness / 2} L ${left + 16} 238 Z M ${right - 16} 238 L ${right} ${beamY + beamThickness / 2} L ${right + 16} 238 Z`}/>
        {report && <path className="bridgeLabOriginal" d={`M ${left} ${beamY} H ${right}`}/>}
        <path className={`bridgeLabBeam ${report && !report.success ? "bridgeLabBeamFailed" : ""}`} d={beamPath} strokeWidth={beamThickness}/>
        <rect className="bridgeLabWeight" x={middle - weightWidth / 2} y={55 + bend} width={weightWidth} height="27"/>
        <path className="bridgeLabLoadArrow" d={`M ${middle} ${87 + bend} V ${beamY + bend - beamThickness / 2 - 5} m -6 -9 l 6 9 l 6 -9`}/>
        <text className="bridgeLabSvgText" x={middle} y={42 + bend} textAnchor="middle">{number(config.load_g)} г</text>
        <path className="bridgeLabDimension" d={`M ${left} 259 H ${right} M ${left} 253 V 265 M ${right} 253 V 265`}/>
        <text className="bridgeLabSvgText" x={middle} y="282" textAnchor="middle">{number(config.span_cm)} см</text>
        <path className="bridgeLabDivider" d="M 477 33 V 260"/>
        <text className="bridgeLabSvgText" x="555" y="61" textAnchor="middle">Сечение</text>
        <rect className="bridgeLabSection" x={555 - sectionWidth / 2} y={150 - sectionHeight / 2} width={sectionWidth} height={sectionHeight}/>
        {Array.from({ length: Math.max(0, config.layers - 1) }, (_, index) => config.orientation === "flat"
          ? <path key={index} className="bridgeLabLayer" d={`M ${555 - sectionWidth / 2} ${150 - sectionHeight / 2 + (index + 1) * 2.5} h ${sectionWidth}`}/>
          : <path key={index} className="bridgeLabLayer" d={`M ${555 - sectionWidth / 2 + (index + 1) * 2.5} ${150 - sectionHeight / 2} v ${sectionHeight}`}/>)}
        <text className="bridgeLabSvgText" x="555" y="217" textAnchor="middle">{config.orientation === "flat" ? "Плашмя" : "На ребре"}</text>
        <text className="bridgeLabSvgSmall" x="555" y="239" textAnchor="middle">{number(config.width_cm * 10)} × {config.layers * 2} мм</text>
      </svg>
      <p className="bridgeLabDrawingNote">{report ? "Изгиб на схеме показан условно. Точное значение указано в результате." : "Схема показывает выбранную конструкцию. Прогиб появится после испытания."}</p>
    </div>
    <div className="bridgeLabControls">
      {controls.map(field => <div className="bridgeLabControl" key={field.key}>
        <div className="bridgeLabControlTop">
          <label htmlFor={`${id}-${field.key}`}>{field.label}</label>
          <input id={`${id}-${field.key}`} type="number" min={field.min} max={field.max} step={field.key === "layers" ? 1 : "any"} value={draft[field.key]} onChange={event => changeParameter(field.key, event.target.value)} disabled={busy} aria-invalid={!!errors[field.key]} aria-describedby={[`${id}-${field.key}-hint`, errors[field.key] ? `${id}-${field.key}-error` : ""].filter(Boolean).join(" ")}/>
        </div>
        <input type="range" min={field.min} max={field.max} step={field.sliderStep} value={config[field.key]} onChange={event => changeParameter(field.key, event.target.value)} disabled={busy} aria-label={`${field.label}: ползунок`}/>
        <div className="bridgeLabRangeLabels" aria-hidden="true"><span>{field.min}</span><span>{field.max}</span></div>
        <p id={`${id}-${field.key}-hint`}>{field.hint}</p>
        {errors[field.key] && <p id={`${id}-${field.key}-error`} className="bridgeLabFieldError" role="alert">{errors[field.key]}</p>}
      </div>)}
    </div>
    <fieldset className="bridgeLabOrientation" disabled={busy}><legend>Положение балки</legend><div><button type="button" aria-pressed={config.orientation === "flat"} onClick={() => changeConfig({ ...config, orientation: "flat" })}>Плашмя</button><button type="button" aria-pressed={config.orientation === "edge"} onClick={() => changeConfig({ ...config, orientation: "edge" })}>На ребро</button></div><p>Поворот меняет высоту сечения. Количество материала остаётся прежним.</p></fieldset>
    <div className="bridgeLabRun"><button type="button" className="primary" onClick={() => void run()} disabled={busy || !valid}>{busy && <span className="spinner" aria-hidden="true"/>}{busy ? "Испытываем мост…" : "Испытать мост"}</button><p role="status">{busy ? "Вычисляем прогиб и проверяем прочность…" : dirty && !report ? "Параметры изменены. Испытай мост, чтобы получить новый результат." : !report ? "Результат появится после испытания." : "Испытание завершено."}</p></div>
    {error && <p className="bridgeLabError" role="alert">{error}</p>}
    {report && <section className={`bridgeLabReport ${report.success ? "bridgeLabReportPassed" : ""}`} aria-labelledby={`${id}-result`}>
      <div className="bridgeLabReportHead"><div><span className="eyebrow">РЕЗУЛЬТАТ ИСПЫТАНИЯ</span><h3 id={`${id}-result`}>{report.success ? "Мост выдержал нагрузку" : "Мост нужно усилить"}</h3></div><span className="bridgeLabResultStatus">{report.success ? "Проверка пройдена" : "Проверка не пройдена"}</span></div>
      <p className="bridgeLabSummary">{report.summary}</p>
      <dl className="bridgeLabMetrics"><div><dt>Прогиб</dt><dd>{number(report.deflection_mm, 3)} мм <small>Допуск: {number(report.deflection_limit_mm, 3)} мм</small></dd></div><div><dt>Напряжение</dt><dd>{number(report.stress_mpa, 3)} МПа <small>Предел: {number(report.strength_limit_mpa, 3)} МПа</small></dd></div><div><dt>Расчётная предельная нагрузка</dt><dd>{number(report.max_load_g)} г</dd></div><div><dt>Расход материала</dt><dd>{number(report.material_cm3)} см³</dd></div></dl>
      <div className="bridgeLabGoalResult"><b>{report.goal_met ? "Учебная задача выполнена" : "Учебная задача пока не выполнена"}</b><p>{report.goal_met ? "Конструкция выдержала испытание и соответствует условиям по пролёту, нагрузке и числу слоёв." : "Для учебной задачи нужны пролёт от 40 см, нагрузка от 500 г, не больше 3 слоёв и успешная проверка конструкции."}</p></div>
    </section>}
    <section className="bridgeLabHistory" aria-labelledby={`${id}-history`}><h3 id={`${id}-history`}>Сравни свои конструкции</h3>{!history.length ? <p>Здесь появятся последние пять испытаний. Меняй один параметр за раз, чтобы увидеть его влияние.</p> : <div className="bridgeLabTableWrap" tabIndex={0} role="region" aria-label="История испытаний, таблицу можно прокручивать"><table><caption>Последние пять испытаний, новые сверху</caption><thead><tr><th scope="col">№</th><th scope="col">Пролёт, см</th><th scope="col">Ширина, см</th><th scope="col">Слоёв</th><th scope="col">Положение</th><th scope="col">Груз, г</th><th scope="col">Прогиб, мм</th><th scope="col">Результат</th></tr></thead><tbody>{history.map(entry => <tr key={entry.number}><td>{entry.number}</td><td>{number(entry.report.config.span_cm)}</td><td>{number(entry.report.config.width_cm)}</td><td>{entry.report.config.layers}</td><td>{entry.report.config.orientation === "flat" ? "Плашмя" : "На ребре"}</td><td>{number(entry.report.config.load_g)}</td><td>{number(entry.report.deflection_mm, 3)}</td><td>{entry.report.success ? "Выдержал" : "Нужно усилить"}</td></tr>)}</tbody></table></div>}</section>
    <details className="bridgeLabModel"><summary>Как устроена учебная модель</summary><p>Учебная модель: одинаковый материал, слои соединены; боковое опрокидывание не учитывается.</p><p>У балки две свободные опоры, точечная нагрузка действует посередине. Толщина каждого слоя 2 мм, модуль упругости E = 2 ГПа, допустимое напряжение 12 МПа. Соединение слоёв считается идеальным, материал однородным.</p><p>Прогиб: δ = PL³ / (48EI). Момент инерции сечения: I = bh³ / 12. Здесь P обозначает силу тяжести груза, L длину пролёта, b ширину сечения, h его высоту. Для проверки прочности используется напряжение σ = PLh / (8I). В формулах применяются метры, ньютоны и паскали. Допустимый прогиб этой модели равен L / 150.</p><p>Формулы предполагают малый прогиб. При большом изгибе число служит сигналом о слабой конструкции; модель не описывает разрушение, трещины и поведение после потери прочности. Используй её для сравнения учебных вариантов. Для строительства реального моста нужны другие расчёты.</p></details>
  </section>;
}
