import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import Quiz from '../src/components/Quiz';
import StepIllustration from '../src/components/StepIllustration';
import HomeView from '../src/pages/HomeView';
import { api } from '../src/api';
import data from '../backend/app/data/catalog.json';
import type { Experiment } from '../src/types';

vi.mock('../src/api', () => ({ api: { experiments: vi.fn(), materials: vi.fn(), progress: vi.fn(), match: vi.fn(), submit: vi.fn(), session: vi.fn(), register: vi.fn(), login: vi.fn(), logout: vi.fn() } }));
const experiments = data.experiments as Experiment[];
const volcano = experiments.find(e => e.id === 'volcano')!;
const emptyProgress = { completed: [], count: 0, level: 'Исследователь', badges: [] };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.experiments).mockResolvedValue(experiments);
  vi.mocked(api.materials).mockResolvedValue(data.materials);
  vi.mocked(api.progress).mockResolvedValue(emptyProgress);
  vi.mocked(api.match).mockResolvedValue([]);
  vi.mocked(api.session).mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('interactive home page', () => {
  it('adds oil to the live density demonstration and resets it', () => {
    render(<HomeView onStart={vi.fn()} completed={0} level="Исследователь" total={10}/>);
    expect(screen.getByRole('img', { name: 'Стакан с водой' })).toBeTruthy();
    expect(screen.getByText('В стакане вода. Добавь масло и посмотри, где оно окажется.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить масло' }));
    expect(screen.getByRole('img', { name: 'Масло находится над водой в стакане' })).toBeTruthy();
    expect(screen.getByText('Масло легче воды и не растворяется в ней. Оно остаётся сверху.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Начать заново' }));
    expect(screen.getByRole('img', { name: 'Стакан с водой' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Добавить масло' })).toBeTruthy();
    expect(screen.queryByText('Масло легче воды и не растворяется в ней. Оно остаётся сверху.')).toBeNull();
  });

  it.each([true, false])('honors reduced-motion preference %s when navigating to instructions', reducedMotion => {
    const matchMedia = vi.fn().mockReturnValue({ matches: reducedMotion });
    vi.stubGlobal('matchMedia', matchMedia);
    render(<HomeView onStart={vi.fn()} completed={0} level="Исследователь" total={10}/>);
    const scrollIntoView = vi.fn();
    document.getElementById('how')!.scrollIntoView = scrollIntoView;
    fireEvent.click(screen.getByRole('button', { name: 'Как это работает' }));
    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: reducedMotion ? 'auto' : 'smooth' });
  });
});

it('does not mistake placing a bottle for waiting', () => {
  render(<StepIllustration e={volcano} stepIndex={0}/>);
  expect(screen.queryByText('Подожди')).toBeNull();
  expect(screen.getByText('Выполни шаг')).toBeTruthy();
});

describe('navigation, catalog and matching', () => {
  it('keeps the catalog accessible when progress fails', async () => {
    vi.mocked(api.progress).mockRejectedValue(new Error('Нет доступа'));
    render(<App />);
    await screen.findByText(/Прогресс недоступен/);
    fireEvent.click(screen.getByRole('button', {name: 'Эксперименты', exact: true}));
    expect(screen.getByText(volcano.title)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Поиск эксперимента...'), { target: { value: ' ВУЛКАН ' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('retries a failed catalog request', async () => {
    vi.mocked(api.experiments).mockRejectedValueOnce(new Error('Нет связи'));
    render(<App />);
    await screen.findByText('Не удалось загрузить лабораторию');
    fireEvent.click(screen.getByRole('button', {name: 'Повторить', exact: true}));
    await screen.findByRole('button', {name: 'Подобрать эксперимент'});
    expect(api.experiments).toHaveBeenCalledTimes(2);
  });

  it('opens the catalog from teacher mode', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', {name: 'Учителю'}));
    fireEvent.click(screen.getByRole('button', {name: 'Запустить демонстрацию'}));
    expect(screen.getByRole('heading', {name: 'Эксперименты'})).toBeTruthy();
  });

  it('does not mark material matches as completed and resets selection', async () => {
    vi.mocked(api.match).mockResolvedValue([{x: volcano, score: 1, missing_materials: [], ready: true}]);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', {name: 'Подбор', exact: true}));
    fireEvent.click(screen.getByRole('button', {name: 'Сода', exact: true}));
    expect(screen.queryByText('Подходящих опытов пока нет')).toBeNull();
    await screen.findByText('Все материалы есть');
    expect(screen.queryByText('Пройдено')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Сбросить'}));
    expect(screen.getByText('Выбери хотя бы один материал')).toBeTruthy();
  });

  it.each(experiments.filter(e => !e.lab).map(e => [e.id, e] as const))('completes all phases for %s', async (_, experiment) => {
    const user = userEvent.setup();
    vi.mocked(api.submit).mockResolvedValue({attempt_id:'test', score:experiment.quiz.length, total:experiment.quiz.length, correct_answers:experiment.quiz.map(q=>q.correct!)});
    render(<App />);
    await user.click(await screen.findByRole('button', {name: 'Подбор', exact: true}));
    await user.selectOptions(screen.getByLabelText('Возраст'), String(experiment.age[0]));
    await user.click(screen.getByRole('button', {name: 'Эксперименты', exact: true}));
    await user.type(screen.getByPlaceholderText('Поиск эксперимента...'), experiment.title);
    await user.click(screen.getByRole('button', {name: 'Открыть'}));
    await user.type(screen.getByPlaceholderText('Мой прогноз: я думаю, что...'), 'Прогноз теста');
    await user.click(screen.getByRole('button', {name: 'Я готов наблюдать'}));
    for (let step = 1; step < experiment.steps.length; step++) {
      expect(screen.getByText(`Шаг ${step} из ${experiment.steps.length}`)).toBeTruthy();
      await user.click(screen.getByRole('button', {name: 'Следующий шаг'}));
    }
    await user.type(screen.getByLabelText('Мои наблюдения'), 'Наблюдение теста');
    await user.click(screen.getByRole('button', {name: 'Я закончил'}));
    expect(screen.getByText(experiment.explanation)).toBeTruthy();
    await user.click(screen.getByRole('button', {name: 'Проверим понимание'}));
    for (const q of experiment.quiz) {
      expect(screen.getByRole('heading', {name: q.q})).toBeTruthy();
      await user.click(screen.getByRole('button', {name: new RegExp(q.options[q.correct!].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))}));
    }
    await user.click(screen.getByRole('button', {name: 'Проверить ответы'}));
    expect(api.submit).toHaveBeenCalledWith(experiment.id, experiment.quiz.map(q=>q.correct), 'Прогноз теста', 'Наблюдение теста', expect.any(String));
    await user.click(await screen.findByRole('button', {name: 'Завершить эксперимент'}));
    expect(screen.getByText('Ты сделал это!')).toBeTruthy();
    await user.click(screen.getByRole('button', {name: 'Вернуться к экспериментам'}));
    expect(screen.getByRole('heading', {name: 'Эксперименты'})).toBeTruthy();
  });
});

it('retries a lost submit response with the same id and does not resubmit after a progress failure', async () => {
  const onSaved = vi.fn().mockRejectedValueOnce(new Error('Прогресс недоступен')).mockResolvedValue(undefined);
  vi.mocked(api.submit).mockRejectedValueOnce(new Error('Нет связи')).mockResolvedValue({attempt_id:'saved',score:2,total:2,correct_answers:[1,0]});
  render(<Quiz e={volcano} answers={[1,0]} setAnswers={vi.fn()} prediction="" observation="" onFinish={vi.fn()} onSaved={onSaved}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Проверить ответы'}));
  await screen.findByText('Нет связи');
  fireEvent.click(screen.getByRole('button', {name: 'Повторить'}));
  await screen.findByText('Прогресс недоступен');
  expect(vi.mocked(api.submit).mock.calls[0][4]).toBe(vi.mocked(api.submit).mock.calls[1][4]);
  fireEvent.click(screen.getByRole('button', {name: 'Повторить'}));
  await waitFor(()=>expect(screen.getByRole('button', {name: 'Завершить эксперимент'})).toBeTruthy());
  expect(api.submit).toHaveBeenCalledTimes(2);
});
