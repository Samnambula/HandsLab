import { useEffect, useId, useRef, useState } from "react";
import { labApi, type ProgrammingConfig, type ProgrammingReport, type RobotDirection } from "../labApi";
import "../programming-lab.css";

type Props = { onReport: (report: ProgrammingReport | null) => void; initialReport?: ProgrammingReport | null };
const FAILURE_EXAMPLE = "forward\nforward";
const EXAMPLES = {
  delivery: "left\nrepeat 5 {\n  forward\n}\nright\nrepeat 5 {\n  forward\n}",
  stairs: "repeat 5 {\n  forward\n  left\n  forward\n  right\n}",
};
const DIRECTIONS: Record<RobotDirection, string> = { north: "вверх", east: "вправо", south: "вниз", west: "влево" };
const ANGLES: Record<RobotDirection, number> = { north: -90, east: 0, south: 90, west: 180 };
const ACTIONS: Record<string, string> = { forward: "шаг вперёд", left: "поворот влево", right: "поворот вправо" };

function teachingGrid(challenge: ProgrammingConfig["challenge"]): ProgrammingReport["grid"] {
  const path = new Set(["0,5", ...Array.from({ length: 5 }, (_, index) => [`${index + 1},${5 - index}`, `${index + 1},${4 - index}`]).flat()]);
  const obstacles = challenge === "delivery"
    ? [{ x: 2, y: 5 }, { x: 2, y: 4 }, { x: 3, y: 3 }, { x: 4, y: 3 }]
    : Array.from({ length: 36 }, (_, index) => ({ x: index % 6, y: Math.floor(index / 6) })).filter(cell => !path.has(`${cell.x},${cell.y}`));
  return { size: 6, start: { x: 0, y: 5, direction: "east" }, goal: { x: 5, y: 0 }, obstacles };
}

export default function ProgrammingLab({ onReport, initialReport = null }: Props) {
  const [challenge, setChallenge] = useState<ProgrammingConfig["challenge"]>(initialReport?.config.challenge ?? "delivery");
  const [code, setCode] = useState(initialReport?.config.code ?? FAILURE_EXAMPLE);
  const [report, setReport] = useState<ProgrammingReport | null>(initialReport);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<{ id: number; report: ProgrammingReport }[]>(initialReport ? [{ id: 0, report: initialReport }] : []);
  const [reducedMotion, setReducedMotion] = useState(false);
  const sequence = useRef(0);
  const requestPending = useRef(false);
  const historySequence = useRef(0);
  const mounted = useRef(true);
  const reportCallback = useRef(onReport);
  reportCallback.current = onReport;
  const codeId = useId(), challengeId = useId(), helpId = useId(), titleId = useId();
  const trace = report?.trace.filter((item, index) => index !== 0 || item.command !== "start").slice(0, 200) ?? [];
  const grid = report?.grid ?? teachingGrid(challenge);
  const frame = cursor > 0 ? trace[cursor - 1] : null;
  const robot = frame ?? grid.start;
  const cellSize = 48;
  const boardSize = grid.size * cellSize;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current++; requestPending.current = false; };
  }, []);
  useEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!preference) return;
    const update = () => setReducedMotion(preference.matches);
    update(); preference.addEventListener?.("change", update);
    return () => preference.removeEventListener?.("change", update);
  }, []);
  useEffect(() => {
    if (!playing || !report) return;
    if (cursor >= trace.length) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setCursor(value => Math.min(value + 1, trace.length)), 650);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, report, trace.length]);

  const invalidate = () => {
    sequence.current++; requestPending.current = false;
    setBusy(false); setPlaying(false); setCursor(0); setReport(null); setError("");
    reportCallback.current(null);
  };
  const changeCode = (value: string) => { invalidate(); setCode(value); };
  const changeChallenge = (value: ProgrammingConfig["challenge"]) => { invalidate(); setChallenge(value); setCode(FAILURE_EXAMPLE); };
  const execute = async () => {
    if (requestPending.current) return;
    if (!code.trim()) { setError("Напиши хотя бы одну команду, например forward."); return; }
    if (code.length > 4000) { setError("Сократи программу до 4000 символов."); return; }
    const revision = ++sequence.current;
    requestPending.current = true; setBusy(true); setError(""); setPlaying(false); setCursor(0); setReport(null);
    reportCallback.current(null);
    try {
      const result = await labApi.run({ kind: "programming", challenge, code });
      if (!mounted.current || sequence.current !== revision) return;
      if (result.kind !== "programming") throw new Error("Сервер вернул результат другой лаборатории. Повтори запуск.");
      setReport(result);
      const id = ++historySequence.current;
      setHistory(items => [{ id, report: result }, ...items].slice(0, 5));
      reportCallback.current(result);
    } catch (failure) {
      if (mounted.current && sequence.current === revision) setError(failure instanceof Error ? failure.message : "Не удалось выполнить программу. Попробуй ещё раз.");
    } finally {
      if (mounted.current && sequence.current === revision) { requestPending.current = false; setBusy(false); }
    }
  };

  return <section className="codeLab" aria-labelledby={titleId}>
    <div className="codeLabIntro"><span className="eyebrow">ВИРТУАЛЬНАЯ ЛАБОРАТОРИЯ</span><h3 id={titleId}>Доставь робота к финишу</h3><p>Составь программу, выполни её и проследи за каждой командой. Если робот встретит препятствие, измени маршрут и попробуй снова.</p></div>
    <div className="codeLabChallenge"><label htmlFor={challengeId}>Задача</label><select id={challengeId} value={challenge} onChange={event => changeChallenge(event.target.value as ProgrammingConfig["challenge"])}><option value="delivery">Доставка: обойти препятствия</option><option value="stairs">Лестница: найти повторяющийся маршрут</option></select></div>
    <div className="codeLabWorkplace">
      <div className="codeLabMap">
        <svg className="codeLabBoard" viewBox={`0 0 ${boardSize} ${boardSize}`} role="img" aria-label={`Поле ${grid.size} на ${grid.size}. Робот: столбец ${robot.x + 1}, строка ${robot.y + 1}, направление ${DIRECTIONS[robot.direction]}. Финиш: столбец ${grid.goal.x + 1}, строка ${grid.goal.y + 1}.`}>
          <rect className="codeLabFloor" x="0" y="0" width={boardSize} height={boardSize} />
          {Array.from({ length: grid.size + 1 }, (_, index) => <g className="codeLabGridLine" key={index}><line x1={index * cellSize} y1="0" x2={index * cellSize} y2={boardSize} /><line x1="0" y1={index * cellSize} x2={boardSize} y2={index * cellSize} /></g>)}
          {grid.obstacles.map(obstacle => <g key={`${obstacle.x},${obstacle.y}`}><rect className="codeLabObstacle" x={obstacle.x * cellSize + 5} y={obstacle.y * cellSize + 5} width={cellSize - 10} height={cellSize - 10} /><path className="codeLabObstacleMark" d={`M ${obstacle.x * cellSize + 16} ${obstacle.y * cellSize + 16} l 16 16 m 0 -16 l -16 16`} /></g>)}
          <text className="codeLabStart" x={(grid.start.x + .5) * cellSize} y={(grid.start.y + .5) * cellSize + 5}>С</text>
          <rect className="codeLabGoal" x={grid.goal.x * cellSize + 6} y={grid.goal.y * cellSize + 6} width={cellSize - 12} height={cellSize - 12} />
          <text className="codeLabGoalText" x={(grid.goal.x + .5) * cellSize} y={(grid.goal.y + .5) * cellSize + 5}>Ф</text>
          <g className={`codeLabRobot${reducedMotion ? " codeLabRobotStill" : ""}`} transform={`translate(${(robot.x + .5) * cellSize} ${(robot.y + .5) * cellSize}) rotate(${ANGLES[robot.direction]})`}><polygon points="16,0 -11,-12 -6,0 -11,12" /></g>
        </svg>
        <div className="codeLabLegend"><span>С: старт</span><span>Ф: финиш</span><span>×: препятствие</span></div>
        <p className="codeLabPosition" role="status">Столбец {robot.x + 1}, строка {robot.y + 1}. Направление: {DIRECTIONS[robot.direction]}.</p>
        {report ? <div className="codeLabPlayback">
          <p className="codeLabCommand">{cursor === 0 ? "Начальная позиция. Выполнение ещё не показано." : `Команда ${cursor} из ${trace.length}: ${ACTIONS[frame?.command ?? ""] ?? frame?.command}. Строка ${frame?.line}.`}</p>
          <div className="codeLabPlaybackButtons"><button type="button" className="secondary" disabled={busy || !trace.length} onClick={() => { if (cursor >= trace.length) setCursor(0); setPlaying(value => !value); }}>{playing ? "Пауза" : "Воспроизвести"}</button><button type="button" className="secondary" disabled={busy || playing || cursor >= trace.length} onClick={() => setCursor(value => Math.min(value + 1, trace.length))}>Следующая команда</button><button type="button" className="codeLabTextButton" disabled={busy || cursor === 0 && !playing} onClick={() => { setPlaying(false); setCursor(0); }}>Сначала</button></div>
          {reducedMotion && <p className="codeLabMotionNote">Плавное перемещение отключено в настройках устройства. Можно просматривать команды по одной.</p>}
        </div> : <p className="codeLabMapHint">Робот смотрит вправо. Команда forward перемещает его на одну клетку, а left и right меняют направление.</p>}
      </div>
      <div className="codeLabProgram"><label htmlFor={codeId}>Программа робота</label><textarea className="codeLabEditor" id={codeId} value={code} maxLength={4000} rows={11} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby={helpId} onChange={event => changeCode(event.target.value)} /><p id={helpId} className="codeLabLimits">До 4000 символов и 200 выполняемых команд. Изменение программы сбрасывает текущий результат.</p>
        <button type="button" className="primary codeLabRun" onClick={() => void execute()} disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" />Выполняем программу…</> : "Выполнить программу"}</button>
        {error && <p className="codeLabError" role="alert">{error}</p>}
        <div className="codeLabExamples"><span>Попробуй и измени:</span><button type="button" onClick={() => changeCode(FAILURE_EXAMPLE)}>Пример с препятствием</button><button type="button" onClick={() => changeCode(EXAMPLES[challenge])}>Маршрут к финишу</button></div>
        <details className="codeLabHelp"><summary>Команды и правила</summary><dl><div><dt>forward</dt><dd>Шаг на одну клетку вперёд.</dd></div><div><dt>left / right</dt><dd>Поворот на 90° на месте.</dd></div><div><dt>{"repeat 5 { forward }"}</dt><dd>Повторить команды в скобках. Число повторений от 1 до 20.</dd></div><div><dt>{"if_clear { forward }"}</dt><dd>Выполнить команды, только если клетка впереди свободна.</dd></div><div><dt># комментарий</dt><dd>Пояснение до конца строки, которое робот пропускает.</dd></div></dl><p>Вложенность блоков до 3 уровней. При столкновении или выходе за границу программа останавливается. Достигни финиша к концу программы.</p></details>
      </div>
    </div>
    {report && <div className={`codeLabResult${report.success ? " codeLabSuccess" : ""}`} role="status"><h4>{report.success ? "Маршрут пройден" : "Есть что улучшить"}</h4><p>{report.summary}</p>{report.reason === "collision" && <p>Просмотри команды по шагам, найди поворот перед препятствием и исправь программу. Неудачная попытка помогает проверить идею.</p>}<dl className="codeLabMetrics">{report.metrics.map((metric, index) => <div key={`${metric.label}-${index}`}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl></div>}
    {!!history.length && <details className="codeLabHistory"><summary>Последние запуски: {history.length}</summary><ol>{history.map(item => <li key={item.id}><div><strong>{item.report.config.challenge === "delivery" ? "Доставка" : "Лестница"}: {item.report.success ? "финиш достигнут" : "маршрут не завершён"}</strong><span>{item.report.steps} команд</span></div><p>{item.report.summary}</p></li>)}</ol></details>}
  </section>;
}
