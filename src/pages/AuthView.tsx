import { useRef, useState, type FormEvent } from "react";
import { api, type Account } from "../api";

export default function AuthView({ onAuthenticated, onRegistered }: { onAuthenticated: (user: Account) => void; onRegistered?: (user: Account) => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [role, setRole] = useState<Account["role"]>("student");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);

  function changeMode(next: typeof mode) {
    if (busy) return;
    setMode(next); setError(""); setPassword(""); setConfirmation("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    setError("");
    if (mode === "register" && password !== confirmation) {
      setError("Пароли не совпадают.");
      return;
    }
    if (mode === "register" && name.trim().length < 2) {
      setError("Введи имя: хотя бы 2 символа.");
      return;
    }
    sending.current = true; setBusy(true);
    try {
      const account = mode === "register"
        ? await api.register({ username: username.trim(), display_name: name.trim(), password, role })
        : await api.login(username.trim(), password);
      setPassword(""); setConfirmation("");
      onAuthenticated(account);
      if(mode === "register") onRegistered?.(account);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось войти. Попробуй ещё раз.");
    } finally { sending.current = false; setBusy(false); }
  }

  return <main className="page authPage">
    <aside className="authAside">
      <span className="eyebrow">Личный кабинет / HandsLab</span>
      <h1>Место для<br/>твоих открытий.</h1>
      <p>Сохраняй опыты, возвращайся к наблюдениям и продолжай с любого устройства.</p>
      <div className="authNote"><span>01 / Ученик</span><p>Присоединяться к классу по коду, выполнять задания и получать обратную связь.</p></div>
      <div className="authNote"><span>02 / Учитель</span><p>Создавать классы, назначать опыты, проверять результаты и сохранять планы уроков.</p></div>
      <p className="fieldHint">При регистрации твой гостевой прогресс перейдёт в аккаунт. Логин пригодится для входа, email не нужен.</p>
    </aside>
    <section data-guide="auth-form" className="authPanel" aria-label="Доступ к аккаунту">
      <div className="authTabs" role="group" aria-label="Выбор действия">
        <button type="button" aria-pressed={mode === "register"} disabled={busy} onClick={() => changeMode("register")}>Регистрация</button>
        <button type="button" aria-pressed={mode === "login"} disabled={busy} onClick={() => changeMode("login")}>Вход</button>
      </div>
      <h2>{mode === "register" ? "Создать аккаунт" : "С возвращением"}</h2>
      <form onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy}>
          {mode === "register" && <>
            <legend className="formLegend">Кто будет пользоваться аккаунтом?</legend>
            <div className="roleChoices">
              <label className={role === "student" ? "selected" : ""}><input type="radio" name="role" value="student" checked={role === "student"} onChange={() => setRole("student")}/><span>Ученик</span></label>
              <label className={role === "teacher" ? "selected" : ""}><input type="radio" name="role" value="teacher" checked={role === "teacher"} onChange={() => setRole("teacher")}/><span>Учитель</span></label>
            </div>
            <label className="formField" htmlFor="display-name">Как тебя называть<input id="display-name" autoComplete="nickname" required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Имя или псевдоним"/></label>
          </>}
          <label className="formField" htmlFor="username">Логин<input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={32} pattern="[A-Za-z0-9_]{3,32}" value={username} onChange={e => setUsername(e.target.value)} aria-describedby="username-hint"/></label>
          <p id="username-hint" className="fieldHint">От 3 до 32 латинских букв, цифр или знаков _.</p>
          <label className="formField" htmlFor="password">Пароль<input id="password" type={visible ? "text" : "password"} autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 8 : undefined} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} aria-describedby={mode === "register" ? "password-hint" : undefined}/></label>
          <button type="button" className="passwordToggle" aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? "Скрыть пароль" : "Показать пароль"}</button>
          {mode === "register" && <>
            <p id="password-hint" className="fieldHint">Не меньше 8 символов. Используй отдельный пароль для HandsLab.</p>
            <label className="formField" htmlFor="confirm-password">Повтори пароль<input id="confirm-password" type={visible ? "text" : "password"} autoComplete="new-password" required minLength={8} maxLength={128} value={confirmation} onChange={e => setConfirmation(e.target.value)}/></label>
          </>}
          {error && <p className="formError" role="alert">{error}</p>}
          <button className="primary authSubmit" type="submit" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true"/>{mode === "register" ? "Создаём аккаунт…" : "Входим…"}</> : mode === "register" ? "Зарегистрироваться" : "Войти в аккаунт"}</button>
        </fieldset>
      </form>
    </section>
  </main>;
}
