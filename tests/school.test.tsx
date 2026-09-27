import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import StudentWorkspace from '../src/pages/StudentWorkspace';
import TeacherWorkspace from '../src/pages/TeacherWorkspace';
import { MaterialsContext } from '../src/MaterialsContext';
import App from '../src/App';
import { api, type Account } from '../src/api';
import { schoolApi, type Assignment, type AssignmentResult, type Classroom, type LessonPlan, type StudentAssignment, type StudentClass } from '../src/schoolApi';
import { mediaApi } from '../src/mediaApi';
import data from '../backend/app/data/catalog.json';
import type { Experiment } from '../src/types';

vi.mock('../src/api', () => ({ api: { experiments: vi.fn(), materials: vi.fn(), progress: vi.fn(), match: vi.fn(), submit: vi.fn(), session: vi.fn(), register: vi.fn(), login: vi.fn(), logout: vi.fn() } }));
vi.mock('../src/schoolApi', async importOriginal => {
  const original = await importOriginal<typeof import('../src/schoolApi')>();
  return { ...original, schoolApi: {
    teacher: vi.fn(), student: vi.fn(), createClass: vi.fn(), rotateCode: vi.fn(), createAssignment: vi.fn(),
    setAssignmentState: vi.fn(), feedback: vi.fn(), createPlan: vi.fn(), deletePlan: vi.fn(), join: vi.fn(),
  } };
});
vi.mock('../src/mediaApi', async importOriginal => {
  const original = await importOriginal<typeof import('../src/mediaApi')>();
  return { ...original, mediaApi: { list: vi.fn(), upload: vi.fn(), remove: vi.fn() } };
});

const experiments = data.experiments as Experiment[];
const volcano = experiments.find(experiment => experiment.id === 'volcano')!;
const classroom: Classroom = { id:'class-one',name:'Класс 7А',age:13,join_code:'ABC123',students:[],created_at:'2026-09-27T10:00:00Z' };
const joinedClass: StudentClass = { id:classroom.id,name:classroom.name,age:classroom.age,teacher_name:'Мария Учитель' };
const assignment: Assignment = {
  id:'assignment-one',classroom_id:classroom.id,classroom_name:classroom.name,experiment_id:volcano.id,
  title:'Исследуем вулкан',instructions:'Сравни количество пены',due_at:null,closed:false,created_at:'2026-09-27T10:00:00Z',
};
const studentAssignment: StudentAssignment = { ...assignment,attempt_id:null,score:null,total:null,submitted_at:null,feedback:'' };
const student: Account = {id:'student-one',username:'student_one',display_name:'Ученик класса',role:'student'};
const teacher: Account = {id:'teacher-one',username:'teacher_one',display_name:'Мария Учитель',role:'teacher'};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(schoolApi.student).mockResolvedValue({classes:[],assignments:[]});
  vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[],assignments:[],results:[],plans:[]});
  vi.mocked(schoolApi.join).mockResolvedValue(joinedClass);
  vi.mocked(api.experiments).mockResolvedValue(experiments);
  vi.mocked(api.materials).mockResolvedValue(data.materials);
  vi.mocked(api.progress).mockResolvedValue({completed:[],count:0,level:'Исследователь',badges:[],attempts:[]});
  vi.mocked(api.match).mockResolvedValue([]);
  vi.mocked(api.session).mockResolvedValue(null);
  vi.mocked(mediaApi.list).mockResolvedValue([]);
});

describe('role-specific navigation and assigned experiments', () => {
  it('returns from a teacher demonstration to the saved lesson plans', async () => {
    const plan: LessonPlan = {id:'saved-plan',title:'Готовый урок',objective:'',notes:'',duration_minutes:45,experiment_ids:[volcano.id],created_at:'2026-09-27T12:00:00Z'};
    vi.mocked(api.session).mockResolvedValue(teacher);
    vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[classroom],assignments:[],results:[],plans:[plan]});
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:'Мои классы',exact:true}));
    await screen.findByLabelText('Название класса');
    fireEvent.click(screen.getByRole('button', {name:'Планы уроков',exact:true}));
    fireEvent.click(screen.getByRole('button', {name:'Запустить демонстрацию'}));
    expect(screen.getByRole('heading', {name:volcano.title})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Назад',exact:true}));
    expect(await screen.findByRole('heading', {name:plan.title})).toBeTruthy();
    expect(screen.getByRole('button', {name:'Планы уроков',exact:true}).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', {name:'Мои планы уроков'})).toBeTruthy();
    expect(screen.queryByRole('heading', {name:'Эксперименты',exact:true})).toBeNull();
  });

  it('opens classes from the main navigation after selecting the results tab', async () => {
    vi.mocked(api.session).mockResolvedValue(teacher);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:'Мои классы',exact:true}));
    await screen.findByLabelText('Название класса');
    fireEvent.click(screen.getByRole('button', {name:'Результаты',exact:true}));
    expect(screen.getByRole('heading', {name:'Как продвигается класс'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Мои классы',exact:true}));
    expect(await screen.findByLabelText('Название класса')).toBeTruthy();
    expect(screen.getByRole('button', {name:'Классы',exact:true}).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('heading', {name:'Как продвигается класс'})).toBeNull();
  });

  it('offers teacher tools only to a teacher and student work to a student', async () => {
    vi.mocked(api.session).mockResolvedValue(teacher);
    const view = render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:/Мой кабинет/}));
    const teacherNavigation = within(screen.getByRole('navigation', {name:'Разделы обучения'}));
    for (const name of ['Классы','Задания','Результаты','Планы уроков']) {
      expect(teacherNavigation.getByRole('button', {name,exact:true})).toBeTruthy();
    }
    expect(teacherNavigation.queryByRole('button', {name:'Мои задания'})).toBeNull();
    view.unmount();
    vi.mocked(api.session).mockResolvedValue(student);
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:/Мой кабинет/}));
    const studentNavigation = within(screen.getByRole('navigation', {name:'Разделы обучения'}));
    expect(studentNavigation.getByRole('button', {name:'Мои задания'})).toBeTruthy();
    expect(studentNavigation.queryByRole('button', {name:'Классы',exact:true})).toBeNull();
    expect(studentNavigation.queryByRole('button', {name:'Результаты',exact:true})).toBeNull();
    expect(schoolApi.teacher).not.toHaveBeenCalled();
  });

  it('passes the assignment through all experiment phases and returns to refreshed student work', async () => {
    vi.mocked(api.session).mockResolvedValue(student);
    vi.mocked(schoolApi.student).mockResolvedValueOnce({classes:[joinedClass],assignments:[studentAssignment]})
      .mockResolvedValue({classes:[joinedClass],assignments:[{...studentAssignment,attempt_id:'saved',score:2,total:2,submitted_at:'2026-09-27T12:00:00Z'}]});
    vi.mocked(api.submit).mockResolvedValue({attempt_id:'saved',score:2,total:2,correct_answers:volcano.quiz.map(question => question.correct!)});
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:'Мои задания',exact:true}));
    fireEvent.click(await screen.findByRole('button', {name:'Начать задание'}));
    expect(screen.getByRole('heading', {name:assignment.title})).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Мой прогноз: я думаю, что...'), {target:{value:'Будет пена'}});
    fireEvent.click(screen.getByRole('button', {name:'Я готов наблюдать'}));
    for (let step = 1; step < volcano.steps.length; step++) {
      fireEvent.click(screen.getByRole('button', {name:'Следующий шаг'}));
    }
    fireEvent.change(screen.getByLabelText('Мои наблюдения'), {target:{value:'Пены стало больше'}});
    fireEvent.click(screen.getByRole('button', {name:'Я закончил'}));
    fireEvent.click(screen.getByRole('button', {name:'Проверим понимание'}));
    for (const question of volcano.quiz) {
      fireEvent.click(screen.getByRole('button', {name:new RegExp(question.options[question.correct!].replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}));
    }
    fireEvent.click(screen.getByRole('button', {name:'Проверить ответы'}));
    await waitFor(() => expect(api.submit).toHaveBeenCalledExactlyOnceWith(volcano.id,volcano.quiz.map(question => question.correct),'Будет пена','Пены стало больше',expect.any(String),assignment.id));
    expect(await screen.findByText(/Работа отправлена учителю и сохранена в твоём журнале/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', {name:'Завершить эксперимент'}));
    expect(await screen.findByLabelText('Добавить фото или видео')).toBeTruthy();
    expect(mediaApi.list).toHaveBeenCalledExactlyOnceWith('saved');
    expect(mediaApi.upload).not.toHaveBeenCalled();
    expect(screen.getByText(/Учитель этого класса увидит прикреплённые файлы/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Вернуться к заданиям'}));
    expect(await screen.findByText('Работа отправлена')).toBeTruthy();
    expect(schoolApi.student).toHaveBeenCalledTimes(2);
    expect(api.progress).toHaveBeenCalledTimes(2);
  });

  it('immediately removes private classroom work while restoring a different browser session', async () => {
    let finish!: (value: Account | null) => void;
    vi.mocked(api.session).mockResolvedValueOnce(student).mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
    vi.mocked(schoolApi.student).mockResolvedValue({classes:[joinedClass],assignments:[studentAssignment]});
    render(<App/>);
    fireEvent.click(await screen.findByRole('button', {name:'Мои задания',exact:true}));
    await screen.findByRole('heading', {name:assignment.title});
    act(() => window.dispatchEvent(new StorageEvent('storage', {key:'handslab_session_revision',newValue:'different-session'})));
    expect(screen.queryByRole('heading', {name:assignment.title})).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Проверяем аккаунт');
    await act(async () => finish(null));
    expect(screen.getByRole('heading', {name:'Создать аккаунт'})).toBeTruthy();
    expect(screen.queryByText(joinedClass.teacher_name)).toBeNull();
    expect(schoolApi.student).toHaveBeenCalledTimes(1);
  });
});
afterEach(cleanup);

describe('student classroom work', () => {
  it('shows loading and empty states, then joins with a normalized invitation code', async () => {
    let finish!: (value: {classes:StudentClass[];assignments:StudentAssignment[]}) => void;
    vi.mocked(schoolApi.student).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue({classes:[joinedClass],assignments:[studentAssignment]});
    render(<StudentWorkspace experiments={experiments} onStart={vi.fn()}/>);
    expect(screen.getByRole('status').textContent).toContain('Загружаем классы и задания');
    await act(async () => finish({classes:[],assignments:[]}));
    expect(screen.getByText('Ты пока не состоишь в классе. Введи код приглашения выше.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Код класса'), {target:{value:'  abc123  '}});
    fireEvent.click(screen.getByRole('button', {name:'Присоединиться',exact:true}));
    expect(await screen.findByRole('heading', {name:assignment.title})).toBeTruthy();
    expect(schoolApi.join).toHaveBeenCalledExactlyOnceWith('ABC123');
    expect(schoolApi.student).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText('Код класса') as HTMLInputElement).value).toBe('');
    expect(screen.getByText(`Учитель: ${joinedClass.teacher_name} · Возраст: 13 лет`)).toBeTruthy();
  });

  it('keeps a rejected join code editable and allows retrying', async () => {
    vi.mocked(schoolApi.join).mockRejectedValueOnce(new Error('Класс с таким кодом не найден.')).mockResolvedValue(joinedClass);
    render(<StudentWorkspace experiments={experiments} onStart={vi.fn()}/>);
    await screen.findByText('Ты пока не состоишь в классе. Введи код приглашения выше.');
    fireEvent.change(screen.getByLabelText('Код класса'), {target:{value:'badcode'}});
    fireEvent.click(screen.getByRole('button', {name:'Присоединиться',exact:true}));
    expect((await screen.findByRole('alert')).textContent).toBe('Класс с таким кодом не найден.');
    fireEvent.change(screen.getByLabelText('Код класса'), {target:{value:'abc123'}});
    fireEvent.click(screen.getByRole('button', {name:'Присоединиться',exact:true}));
    await screen.findByText(`Ты в классе «${classroom.name}». Здесь появятся задания учителя.`);
    expect(schoolApi.join).toHaveBeenCalledTimes(2);
    expect(vi.mocked(schoolApi.join).mock.calls[1]).toEqual(['ABC123']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('prevents duplicate membership requests while a join is pending', async () => {
    let finish!: (value: StudentClass) => void;
    vi.mocked(schoolApi.join).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<StudentWorkspace experiments={experiments} onStart={vi.fn()}/>);
    fireEvent.change(screen.getByLabelText('Код класса'), {target:{value:'ABC123'}});
    const form = screen.getByRole('button', {name:'Присоединиться',exact:true}).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(schoolApi.join).toHaveBeenCalledTimes(1);
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', {name:'Присоединяемся…'}) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(joinedClass));
    expect(form.getAttribute('aria-busy')).toBe('false');
  });

  it('retries a failed dashboard and starts the exact assigned experiment', async () => {
    vi.mocked(schoolApi.student).mockRejectedValueOnce(new Error('Нет связи с заданиями.'))
      .mockResolvedValue({classes:[joinedClass],assignments:[studentAssignment]});
    const start = vi.fn();
    render(<StudentWorkspace experiments={experiments} onStart={start}/>);
    expect((await screen.findByRole('alert')).textContent).toContain('Нет связи с заданиями.');
    fireEvent.click(screen.getByRole('button', {name:'Повторить загрузку заданий'}));
    fireEvent.click(await screen.findByRole('button', {name:'Начать задание'}));
    expect(start).toHaveBeenCalledExactlyOnceWith(volcano,studentAssignment);
    expect(schoolApi.student).toHaveBeenCalledTimes(2);
  });

  it('shows submitted results and teacher feedback while blocking closed work', async () => {
    const submitted: StudentAssignment = {...studentAssignment,attempt_id:'attempt-one',score:1,total:2,submitted_at:'2026-09-27T12:00:00Z',feedback:'Опиши, что произошло с пеной.'};
    const closed: StudentAssignment = {...studentAssignment,id:'closed-one',title:'Закрытый опыт',closed:true};
    vi.mocked(schoolApi.student).mockResolvedValue({classes:[joinedClass],assignments:[submitted,closed]});
    const start = vi.fn();
    render(<StudentWorkspace experiments={experiments} onStart={start}/>);
    expect(await screen.findByText(submitted.feedback)).toBeTruthy();
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByText('Работа отправлена')).toBeTruthy();
    const closedButton = screen.getByRole('button', {name:'Задание закрыто'}) as HTMLButtonElement;
    expect(closedButton.disabled).toBe(true);
    fireEvent.click(closedButton);
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name:'Выполнить ещё раз'}));
    expect(start).toHaveBeenCalledExactlyOnceWith(volcano,submitted);
  });

  it('filters assignments by class without mixing task contexts', async () => {
    const secondClass = {...joinedClass,id:'class-two',name:'Класс 8Б'};
    const secondAssignment = {...studentAssignment,id:'assignment-two',classroom_id:secondClass.id,classroom_name:secondClass.name,title:'Опыт второго класса'};
    vi.mocked(schoolApi.student).mockResolvedValue({classes:[joinedClass,secondClass],assignments:[studentAssignment,secondAssignment]});
    render(<StudentWorkspace experiments={experiments} onStart={vi.fn()}/>);
    fireEvent.change(await screen.findByLabelText('Показать класс'), {target:{value:secondClass.id}});
    expect(screen.queryByRole('heading', {name:assignment.title})).toBeNull();
    expect(screen.getByRole('heading', {name:secondAssignment.title})).toBeTruthy();
  });
});

describe('teacher classroom management', () => {
  it('retries a failed dashboard and creates a class with its invitation and roster', async () => {
    vi.mocked(schoolApi.teacher).mockRejectedValueOnce(new Error('Не удалось связаться с классами.'))
      .mockResolvedValue({classes:[],assignments:[],results:[],plans:[]});
    const populated = {...classroom,students:[{id:student.id,display_name:student.display_name,username:student.username}]};
    vi.mocked(schoolApi.createClass).mockResolvedValue(populated);
    vi.mocked(schoolApi.rotateCode).mockResolvedValue({...populated,join_code:'NEW456'});
    render(<TeacherWorkspace experiments={experiments} onStart={vi.fn()}/>);
    expect((await screen.findByRole('alert')).textContent).toContain('Не удалось связаться с классами.');
    fireEvent.click(screen.getByRole('button', {name:'Повторить загрузку'}));
    await screen.findByRole('heading', {name:'Первый класс начинается здесь'});
    fireEvent.change(screen.getByLabelText('Название класса'), {target:{value:'  Класс 7А  '}});
    fireEvent.change(screen.getByLabelText('Возраст учеников'), {target:{value:'13'}});
    fireEvent.click(screen.getByRole('button', {name:'Создать класс',exact:true}));
    expect(await screen.findByRole('heading', {name:classroom.name})).toBeTruthy();
    expect(schoolApi.createClass).toHaveBeenCalledExactlyOnceWith(classroom.name,13);
    expect(screen.getByText('ABC123')).toBeTruthy();
    fireEvent.click(screen.getByText('Состав класса (1)'));
    expect(screen.getByText(student.display_name)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Обновить код'}));
    expect(await screen.findByText('NEW456')).toBeTruthy();
    expect(screen.queryByText('ABC123')).toBeNull();
    expect(screen.getByText(student.display_name)).toBeTruthy();
    expect(schoolApi.rotateCode).toHaveBeenCalledExactlyOnceWith(classroom.id);
  });

  it('keeps a failed class draft and blocks duplicate creates during retry', async () => {
    let finish!: (value: Classroom) => void;
    vi.mocked(schoolApi.createClass).mockRejectedValueOnce(new Error('Нет связи с сервером.'))
      .mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
    render(<TeacherWorkspace experiments={experiments} onStart={vi.fn()}/>);
    fireEvent.change(await screen.findByLabelText('Название класса'), {target:{value:classroom.name}});
    const form = screen.getByRole('button', {name:'Создать класс',exact:true}).closest('form')!;
    fireEvent.submit(form);
    expect((await screen.findByRole('alert')).textContent).toContain('Нет связи с сервером.');
    expect((screen.getByLabelText('Название класса') as HTMLInputElement).value).toBe(classroom.name);
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(schoolApi.createClass).toHaveBeenCalledTimes(2);
    expect((screen.getByRole('button', {name:'Создаём класс...'}) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(classroom));
    expect(screen.getByRole('heading', {name:classroom.name})).toBeTruthy();
    expect((screen.getByLabelText('Название класса') as HTMLInputElement).value).toBe('');
  });

  it('guides an empty account to create its first class before assigning work', async () => {
    render(<TeacherWorkspace experiments={experiments} initialTab="assignments" onStart={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button', {name:'Создать первый класс'}));
    expect(screen.getByLabelText('Название класса')).toBeTruthy();
    expect(schoolApi.createAssignment).not.toHaveBeenCalled();
  });

  it('publishes the selected experiment with a local deadline converted to an absolute instant', async () => {
    vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[{...classroom,students:[{id:student.id,display_name:student.display_name,username:student.username}]}],assignments:[],results:[],plans:[]});
    const deadline = '2026-10-01T14:30';
    vi.mocked(schoolApi.createAssignment).mockResolvedValue({...assignment,due_at:new Date(deadline).toISOString()});
    render(<TeacherWorkspace experiments={experiments} initialTab="assignments" onStart={vi.fn()}/>);
    fireEvent.change(await screen.findByLabelText('Эксперимент'), {target:{value:volcano.id}});
    fireEvent.change(screen.getByLabelText('Название задания'), {target:{value:`  ${assignment.title}  `}});
    fireEvent.change(screen.getByLabelText(/Указания ученикам/), {target:{value:`  ${assignment.instructions}  `}});
    fireEvent.change(screen.getByLabelText(/Срок сдачи/), {target:{value:deadline}});
    fireEvent.click(screen.getByRole('button', {name:'Выдать задание',exact:true}));
    expect(await screen.findByRole('heading', {name:assignment.title})).toBeTruthy();
    expect(schoolApi.createAssignment).toHaveBeenCalledExactlyOnceWith({classroom_id:classroom.id,experiment_id:volcano.id,title:assignment.title,instructions:assignment.instructions,due_at:new Date(deadline).toISOString()});
    fireEvent.click(screen.getByRole('button', {name:'Посмотреть результаты'}));
    expect(screen.getByRole('heading', {name:student.display_name})).toBeTruthy();
    expect(screen.getByText('Ожидается работа')).toBeTruthy();
    expect(screen.queryByLabelText('Комментарий ученику')).toBeNull();
  });

  it('preserves open status on an error and supports closing and reopening intake', async () => {
    vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[classroom],assignments:[assignment],results:[],plans:[]});
    vi.mocked(schoolApi.setAssignmentState).mockRejectedValueOnce(new Error('Не удалось закрыть задание.'))
      .mockResolvedValueOnce({...assignment,closed:true}).mockResolvedValueOnce(assignment);
    render(<TeacherWorkspace experiments={experiments} initialTab="assignments" onStart={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button', {name:'Закрыть приём'}));
    await screen.findByRole('alert');
    expect(screen.getByText('Приём открыт')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Закрыть приём'}));
    expect(await screen.findByText('Закрыто', {exact:true})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Открыть снова'}));
    expect(await screen.findByText('Приём открыт')).toBeTruthy();
    expect(vi.mocked(schoolApi.setAssignmentState).mock.calls).toEqual([[assignment.id,true],[assignment.id,true],[assignment.id,false]]);
  });

  it('reviews submitted observations, retries feedback and filters classroom results', async () => {
    const result: AssignmentResult = {assignment_id:assignment.id,student_id:student.id,display_name:student.display_name,username:student.username,attempt_id:'attempt-one',score:1,total:2,submitted_at:'2026-09-27T12:00:00Z',prediction:'Будет пена',observation:'Пена поднялась',feedback:'',reviewed_at:null};
    const otherClass = {...classroom,id:'class-two',name:'Класс 8Б'};
    const otherAssignment = {...assignment,id:'assignment-two',classroom_id:otherClass.id,classroom_name:otherClass.name};
    const pending = {...result,assignment_id:otherAssignment.id,student_id:'other-student',display_name:'Другой ученик',attempt_id:null,score:null,total:null,submitted_at:null,prediction:'',observation:''};
    vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[classroom,otherClass],assignments:[assignment,otherAssignment],results:[result,pending],plans:[]});
    vi.mocked(schoolApi.feedback).mockRejectedValueOnce(new Error('Комментарий не сохранён.')).mockResolvedValue({ok:true});
    render(<TeacherWorkspace experiments={experiments} initialTab="results" onStart={vi.fn()}/>);
    await screen.findByRole('heading', {name:student.display_name});
    fireEvent.click(screen.getByText('Посмотреть работу и оставить комментарий'));
    expect(screen.getByText(result.prediction)).toBeTruthy();
    expect(screen.getByText(result.observation)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Комментарий ученику'), {target:{value:'  Добавь объяснение реакции.  '}});
    fireEvent.click(screen.getByRole('button', {name:'Сохранить комментарий'}));
    await screen.findByRole('alert');
    expect((screen.getByLabelText('Комментарий ученику') as HTMLTextAreaElement).value).toBe('  Добавь объяснение реакции.  ');
    fireEvent.click(screen.getByRole('button', {name:'Сохранить комментарий'}));
    await screen.findByText('Комментарий сохранён. Ученик увидит его рядом со своей работой.');
    expect(schoolApi.feedback).toHaveBeenLastCalledWith(result.attempt_id,'Добавь объяснение реакции.');
    expect((screen.getByRole('button', {name:'Сохранить комментарий'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Класс для просмотра'), {target:{value:otherClass.id}});
    expect(screen.queryByRole('heading', {name:student.display_name})).toBeNull();
    expect(screen.getByRole('heading', {name:'Другой ученик'})).toBeTruthy();
  });

  it('shows attached student evidence to the teacher as a read-only part of an assigned result', async () => {
    const mediaId = '1fbfc095-b46e-47a0-a120-a19f9d00dfe1';
    const result: AssignmentResult = {
      assignment_id:assignment.id,student_id:student.id,display_name:student.display_name,username:student.username,
      attempt_id:'attempt-one',score:2,total:2,submitted_at:'2026-09-27T12:00:00Z',prediction:'Будет пена',observation:'Пена поднялась',feedback:'',reviewed_at:null,
      media:[{id:mediaId,attempt_id:'attempt-one',filename:'Фото результата.png',mime_type:'image/png',size_bytes:123,kind:'image',created_at:'2026-09-27T12:00:00Z',url:`/api/media/${mediaId}`}],
    };
    vi.mocked(schoolApi.teacher).mockResolvedValue({classes:[classroom],assignments:[assignment],results:[result],plans:[]});
    render(<TeacherWorkspace experiments={experiments} initialTab="results" onStart={vi.fn()}/>);
    await screen.findByRole('heading', {name:student.display_name});
    fireEvent.click(screen.getByText('Посмотреть работу и оставить комментарий'));
    expect(screen.getByRole('img', {name:'Результат опыта: Фото результата.png'}).getAttribute('src')).toBe(`/api/media/${mediaId}`);
    expect(screen.getByRole('link', {name:'Скачать Фото результата.png'}).getAttribute('href')).toBe(`/api/media/${mediaId}`);
    expect(screen.queryByLabelText('Добавить фото или видео')).toBeNull();
    expect(screen.queryByRole('button', {name:'Удалить Фото результата.png'})).toBeNull();
    expect(mediaApi.list).not.toHaveBeenCalled();
    expect(mediaApi.upload).not.toHaveBeenCalled();
    expect(mediaApi.remove).not.toHaveBeenCalled();
  });

  it('requires an experiment in a lesson plan and saves its chosen order, materials and demonstration', async () => {
    const second = experiments.find(experiment => experiment.id !== volcano.id)!;
    const plan: LessonPlan = {id:'plan-one',title:'Урок открытий',objective:'Объяснить реакцию',notes:'Обсудить наблюдения',duration_minutes:50,experiment_ids:[second.id,volcano.id],created_at:'2026-09-27T12:00:00Z'};
    vi.mocked(schoolApi.createPlan).mockResolvedValue(plan);
    vi.mocked(schoolApi.deletePlan).mockResolvedValue(undefined);
    const start = vi.fn();
    render(<MaterialsContext.Provider value={data.materials}><TeacherWorkspace experiments={experiments} initialTab="plans" onStart={start}/></MaterialsContext.Provider>);
    fireEvent.change(await screen.findByLabelText('Название урока'), {target:{value:` ${plan.title} `}});
    fireEvent.click(screen.getByRole('button', {name:'Сохранить план урока'}));
    expect((await screen.findByRole('alert')).textContent).toContain('Добавьте хотя бы один эксперимент');
    expect(schoolApi.createPlan).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Цель урока/), {target:{value:` ${plan.objective} `}});
    fireEvent.change(screen.getByLabelText(/Заметки к проведению/), {target:{value:` ${plan.notes} `}});
    fireEvent.change(screen.getByLabelText('Продолжительность, минут'), {target:{value:'50'}});
    fireEvent.change(screen.getByLabelText('Добавить эксперимент'), {target:{value:volcano.id}});
    fireEvent.change(screen.getByLabelText('Добавить эксперимент'), {target:{value:second.id}});
    fireEvent.click(screen.getByRole('button', {name:`Поднять «${second.title}»`}));
    fireEvent.click(screen.getByRole('button', {name:'Сохранить план урока'}));
    await screen.findByRole('heading', {name:plan.title});
    expect(schoolApi.createPlan).toHaveBeenCalledExactlyOnceWith({title:plan.title,objective:plan.objective,notes:plan.notes,duration_minutes:50,experiment_ids:[second.id,volcano.id]});
    const savedPlan = screen.getByRole('heading', {name:plan.title}).closest('article')!;
    const saved = within(savedPlan);
    fireEvent.click(saved.getByText(/Материалы и безопасность/));
    for (const materialId of new Set([...second.materials,...volcano.materials])) {
      const label = data.materials.find(material => material.id === materialId)!.label;
      expect(saved.getAllByText(label)).toHaveLength(1);
    }
    fireEvent.click(saved.getAllByRole('button', {name:'Запустить демонстрацию'})[0]);
    expect(start).toHaveBeenCalledExactlyOnceWith(second);
    fireEvent.click(saved.getByRole('button', {name:'Удалить план'}));
    fireEvent.click(saved.getByRole('button', {name:'Оставить план'}));
    expect(schoolApi.deletePlan).not.toHaveBeenCalled();
    fireEvent.click(saved.getByRole('button', {name:'Удалить план'}));
    fireEvent.click(saved.getByRole('button', {name:'Удалить окончательно'}));
    await waitFor(() => expect(screen.queryByRole('heading', {name:plan.title})).toBeNull());
    expect(schoolApi.deletePlan).toHaveBeenCalledExactlyOnceWith(plan.id);
    expect(screen.getByRole('heading', {name:'Подготовьте следующий урок'})).toBeTruthy();
  });
});
