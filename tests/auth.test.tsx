import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';
import AuthView from '../src/pages/AuthView';
import { api, type Account, type Progress } from '../src/api';
import data from '../backend/app/data/catalog.json';
import type { Experiment } from '../src/types';

vi.mock('../src/api', () => ({ api: { experiments: vi.fn(), materials: vi.fn(), progress: vi.fn(), match: vi.fn(), submit: vi.fn(), session: vi.fn(), register: vi.fn(), login: vi.fn(), logout: vi.fn() } }));
const student: Account = { id: 'student-id', username: 'student_one', display_name: 'Первый ученик', role: 'student' };
const teacher: Account = { id: 'teacher-id', username: 'teacher_one', display_name: 'Первый учитель', role: 'teacher' };
const empty: Progress = { completed: [], count: 0, level: 'Исследователь', badges: [], attempts: [] };
const saved: Progress = { completed: ['volcano'], count: 1, level: 'Исследователь', badges: [], attempts: [{ id: 'attempt', experiment_id: 'volcano', score: 2, total: 2, prediction: 'Секретный прогноз', observation: 'Личное наблюдение', created_at: '2026-09-27T10:00:00Z' }] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.experiments).mockResolvedValue(data.experiments as Experiment[]);
  vi.mocked(api.materials).mockResolvedValue(data.materials);
  vi.mocked(api.progress).mockResolvedValue(empty);
  vi.mocked(api.match).mockResolvedValue([]);
  vi.mocked(api.session).mockResolvedValue(null);
  vi.mocked(api.logout).mockResolvedValue(undefined);
});
afterEach(cleanup);

function fillRegistration(role: Account['role'] = 'student', confirmation = 'secure_password') {
  fireEvent.click(screen.getByRole('radio', { name: role === 'teacher' ? 'Учитель' : 'Ученик', exact: true }));
  fireEvent.change(screen.getByLabelText('Как тебя называть'), { target: { value: '  Имя участника  ' } });
  fireEvent.change(screen.getByLabelText('Логин'), { target: { value: 'member_one' } });
  fireEvent.change(screen.getByLabelText('Пароль', { exact: true }), { target: { value: 'secure_password' } });
  fireEvent.change(screen.getByLabelText('Повтори пароль'), { target: { value: confirmation } });
}

describe('registration and login forms', () => {
  it.each(['student', 'teacher'] as const)('registers a %s with the chosen role and trimmed name', async role => {
    const account = role === 'teacher' ? teacher : student;
    const authenticated = vi.fn();
    vi.mocked(api.register).mockResolvedValue(account);
    render(<AuthView onAuthenticated={authenticated}/>);
    fillRegistration(role);
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    await waitFor(() => expect(authenticated).toHaveBeenCalledWith(account));
    expect(api.register).toHaveBeenCalledExactlyOnceWith({ username: 'member_one', display_name: 'Имя участника', password: 'secure_password', role });
    expect((screen.getByLabelText('Пароль', { exact: true }) as HTMLInputElement).value).toBe('');
  });

  it('blocks mismatching passwords before requesting registration', async () => {
    render(<AuthView onAuthenticated={vi.fn()}/>);
    fillRegistration('student', 'different_password');
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    expect(screen.getByRole('alert').textContent).toBe('Пароли не совпадают.');
    expect(api.register).not.toHaveBeenCalled();
  });

  it('shows the backend error and allows correcting and retrying registration', async () => {
    vi.mocked(api.register).mockRejectedValueOnce(new Error('Этот логин уже занят.')).mockResolvedValue(student);
    const authenticated = vi.fn();
    render(<AuthView onAuthenticated={authenticated}/>);
    fillRegistration();
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Этот логин уже занят.');
    expect(authenticated).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Логин'), { target: { value: 'free_login' } });
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    await waitFor(() => expect(authenticated).toHaveBeenCalledWith(student));
    expect(api.register).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.register).mock.calls[1][0].username).toBe('free_login');
  });

  it('shows a pending state and rejects duplicate submissions while registering', async () => {
    let complete!: (user: Account) => void;
    vi.mocked(api.register).mockReturnValue(new Promise(resolve => { complete = resolve; }));
    const authenticated = vi.fn();
    render(<AuthView onAuthenticated={authenticated}/>);
    fillRegistration();
    const form = screen.getByRole('button', { name: 'Зарегистрироваться' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', { name: 'Создаём аккаунт…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Вход', exact: true }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.register).toHaveBeenCalledTimes(1);
    await act(async () => complete(student));
    expect(authenticated).toHaveBeenCalledExactlyOnceWith(student);
  });

  it('logs in and opens the role returned by the server', async () => {
    vi.mocked(api.login).mockResolvedValue(teacher);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Войти', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Вход', exact: true }));
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.change(screen.getByLabelText('Логин'), { target: { value: 'teacher_one' } });
    fireEvent.change(screen.getByLabelText('Пароль', { exact: true }), { target: { value: 'secure_password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));
    expect(await screen.findByRole('heading', { name: teacher.display_name })).toBeTruthy();
    expect(screen.getByText('Рабочая тетрадь учителя')).toBeTruthy();
    expect(api.login).toHaveBeenCalledExactlyOnceWith('teacher_one', 'secure_password');
    expect(api.register).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Перейти к демонстрации' }));
    expect(screen.getByRole('button', { name: 'Запустить демонстрацию' })).toBeTruthy();
  });
});

describe('account session and progress', () => {
  it.each([teacher, null])('replaces private identity and progress after a cross-tab session change to %s', async nextAccount => {
    let restore!: (account: Account | null) => void;
    vi.mocked(api.session).mockResolvedValueOnce(student).mockReturnValueOnce(new Promise(resolve => { restore = resolve; }));
    vi.mocked(api.progress).mockResolvedValueOnce(saved).mockResolvedValue(empty);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /Мой кабинет/ }));
    await screen.findByText('Личное наблюдение', { exact: false });
    expect(screen.getByLabelText('1 опытов пройдено')).toBeTruthy();

    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'handslab_session_revision', newValue: 'updated-in-another-tab' })));
    expect(screen.queryByRole('heading', { name: student.display_name })).toBeNull();
    expect(screen.queryByText('Личное наблюдение', { exact: false })).toBeNull();
    expect(screen.getByLabelText('0 опытов пройдено')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Проверяем аккаунт');
    expect(api.progress).toHaveBeenCalledTimes(1);

    await act(async () => restore(nextAccount));
    expect(api.session).toHaveBeenCalledTimes(2);
    expect(api.progress).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('heading', { name: student.display_name })).toBeNull();
    expect(screen.queryByText('Секретный прогноз', { exact: false })).toBeNull();
    if (nextAccount) {
      expect(screen.getByRole('heading', { name: nextAccount.display_name })).toBeTruthy();
      expect(screen.getByText('Рабочая тетрадь учителя')).toBeTruthy();
      expect(screen.getByText('Здесь появятся результаты завершённых опытов.')).toBeTruthy();
    } else {
      expect(screen.getByRole('heading', { name: 'Создать аккаунт' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Войти', exact: true })).toBeTruthy();
    }
  });

  it('restores a student session and its saved observations', async () => {
    vi.mocked(api.session).mockResolvedValue(student);
    vi.mocked(api.progress).mockResolvedValue(saved);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /Мой кабинет/ }));
    expect(screen.getByRole('heading', { name: student.display_name })).toBeTruthy();
    expect(await screen.findByText('Личное наблюдение', { exact: false })).toBeTruthy();
    expect(screen.getByText('Твоя лабораторная тетрадь')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Перейти к демонстрации' })).toBeNull();
    expect(api.progress).toHaveBeenCalledTimes(1);
  });

  it('clears account UI and private progress after successful logout', async () => {
    vi.mocked(api.session).mockResolvedValue(student);
    vi.mocked(api.progress).mockResolvedValueOnce(saved).mockResolvedValue(empty);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /Мой кабинет/ }));
    await screen.findByText('Личное наблюдение', { exact: false });
    fireEvent.click(screen.getByRole('button', { name: 'Выйти из аккаунта' }));
    await screen.findByRole('button', { name: 'Войти', exact: true });
    await waitFor(() => expect(api.progress).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: student.display_name })).toBeNull();
    expect(screen.queryByText('Личное наблюдение', { exact: false })).toBeNull();
    expect(screen.getByLabelText('0 опытов пройдено')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Эксперименты', exact: true }));
    expect(screen.queryByText('Пройдено')).toBeNull();
    expect(api.logout).toHaveBeenCalledTimes(1);
  });

  it('keeps the account and observations when logout fails', async () => {
    vi.mocked(api.session).mockResolvedValue(student);
    vi.mocked(api.progress).mockResolvedValue(saved);
    vi.mocked(api.logout).mockRejectedValue(new Error('Нет связи с сервером.'));
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /Мой кабинет/ }));
    await screen.findByText('Личное наблюдение', { exact: false });
    fireEvent.click(screen.getByRole('button', { name: 'Выйти из аккаунта' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Нет связи с сервером.');
    expect(screen.getByRole('heading', { name: student.display_name })).toBeTruthy();
    expect(screen.getByText('Личное наблюдение', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Войти', exact: true })).toBeNull();
    expect(api.progress).toHaveBeenCalledTimes(1);
  });

  it('does not create guest progress while session restoration is unresolved', async () => {
    let complete!: (user: Account) => void;
    vi.mocked(api.session).mockReturnValue(new Promise(resolve => { complete = resolve; }));
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Аккаунт', exact: true }));
    expect(screen.getByRole('status').textContent).toContain('Проверяем аккаунт');
    expect(api.progress).not.toHaveBeenCalled();
    await act(async () => complete(student));
    expect(screen.getByRole('heading', { name: student.display_name })).toBeTruthy();
    expect(api.progress).toHaveBeenCalledTimes(1);
  });

  it('retries a failed session check before loading progress', async () => {
    vi.mocked(api.session).mockRejectedValueOnce(new Error('Нет соединения с аккаунтом.')).mockResolvedValue(student);
    render(<App/>);
    await screen.findByText('Нет соединения с аккаунтом.', { exact: false });
    expect(api.progress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить подключение' }));
    fireEvent.click(await screen.findByRole('button', { name: /Мой кабинет/ }));
    expect(screen.getByRole('heading', { name: student.display_name })).toBeTruthy();
    expect(api.session).toHaveBeenCalledTimes(2);
    expect(api.progress).toHaveBeenCalledTimes(1);
  });
});
