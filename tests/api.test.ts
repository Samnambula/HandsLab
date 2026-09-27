import { beforeEach, afterEach, expect, it, vi } from 'vitest';

beforeEach(() => { vi.resetModules(); localStorage.clear(); });
afterEach(() => vi.unstubAllGlobals());
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status});

it('shares one guest creation between simultaneous requests and reuses the token', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(response({token: 'guest'}))
    .mockImplementation(async () => response({completed: [], count: 0}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await Promise.all([api.progress(), api.progress()]);
  await api.progress();
  expect(fetchMock.mock.calls.filter(([url]) => url === '/api/guests')).toHaveLength(1);
  expect(localStorage.getItem('handslab_guest_token_v1')).toBe('guest');
  expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer guest');
});

it('sends the submission payload and existing guest token through /api', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'saved');
  const fetchMock = vi.fn().mockResolvedValue(response({attempt_id: 'a'}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await api.submit('lemon-battery', [1, 0], 'p', 'o', 'request-id');
  expect(fetchMock.mock.calls[0][0]).toBe('/api/experiments/lemon-battery/submit');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({answers:[1,0],prediction:'p',observation:'o',submission_id:'request-id'});
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer saved');
});

it('keeps the guest token on authorization errors', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'saved');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({}, 401)));
  const {api} = await import('../src/api');
  await expect(api.progress()).rejects.toThrow('Гостевой доступ недействителен');
  expect(localStorage.getItem('handslab_guest_token_v1')).toBe('saved');
});

it('reports network failures and allows another guest creation attempt', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(response({token:'new'})).mockResolvedValue(response({count:0}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await expect(api.progress()).rejects.toThrow('Нет связи с сервером');
  await expect(api.progress()).resolves.toEqual({count:0});
});

it('gives a readable error when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {throw new Error('SecurityError');});
  const {api} = await import('../src/api');
  await expect(api.progress()).rejects.toThrow('Разреши хранение данных');
});

it('reports malformed server responses', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>proxy error</html>')));
  const {api} = await import('../src/api');
  await expect(api.experiments()).rejects.toThrow('Сервер вернул некорректный ответ');
});

const student = {id:'student-id',username:'student_one',display_name:'Ученик',role:'student' as const};
const registration = {username:'student_one',display_name:'Ученик',password:'secure_password',role:'student' as const};

it('restores cookie authentication without creating or transmitting a guest identity', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'old-guest');
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student})).mockImplementation(async () => response({count:1}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await expect(api.session()).resolves.toEqual(student);
  await api.progress();
  await api.submit('volcano', [1,0], 'prediction', 'observation', 'submission');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me', '/api/progress', '/api/experiments/volcano/submit']);
  for (const [,options] of fetchMock.mock.calls) {
    expect(options.credentials).toBe('same-origin');
    expect(options.headers.Authorization).toBeUndefined();
  }
});

it('attaches the existing guest during registration and removes it only after success', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'migrated-guest');
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student})).mockResolvedValue(response({count:1}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await expect(api.register(registration)).resolves.toEqual(student);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/register');
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer migrated-guest');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(registration);
  expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
  expect(localStorage.getItem('handslab_guest_token_v1')).toBeNull();
  await api.progress();
  expect(fetchMock.mock.calls[1][0]).toBe('/api/progress');
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
});

it('preserves guest progress when registration fails', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'saved-guest');
  const fetchMock = vi.fn().mockResolvedValueOnce(response({detail:'Этот логин уже занят.'}, 409)).mockResolvedValue(response({count:1}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await expect(api.register(registration)).rejects.toThrow('Этот логин уже занят.');
  expect(localStorage.getItem('handslab_guest_token_v1')).toBe('saved-guest');
  await api.progress();
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer saved-guest');
});

it('waits for a pending guest before migrating registration', async () => {
  let guestReady!: (response: Response) => void;
  const fetchMock = vi.fn().mockImplementation((url:string) => {
    if (url === '/api/guests') return new Promise(resolve => {guestReady = resolve;});
    return Promise.resolve(response(url === '/api/auth/register' ? {user:student} : {count:0}));
  });
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  const progress = api.progress();
  const registrationRequest = api.register(registration);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/guests']);
  guestReady(response({token:'pending-guest'}));
  await Promise.all([progress, registrationRequest]);
  const registerCall = fetchMock.mock.calls.find(([url]) => url === '/api/auth/register')!;
  expect(registerCall[1].headers.Authorization).toBe('Bearer pending-guest');
  expect(localStorage.getItem('handslab_guest_token_v1')).toBeNull();
});

it('allows cookie account login when browser storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {throw new Error('SecurityError');});
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {throw new Error('SecurityError');});
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student})).mockResolvedValue(response({count:1}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await expect(api.login('student_one', 'secure_password')).resolves.toEqual(student);
  await expect(api.progress()).resolves.toEqual({count:1});
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/login', '/api/progress']);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({username:'student_one',password:'secure_password'});
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
});

it('handles an empty logout response and creates a fresh guest afterwards', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student}))
    .mockResolvedValueOnce(new Response(null,{status:204}))
    .mockResolvedValueOnce(response({token:'fresh-guest'})).mockResolvedValue(response({count:0}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await api.session();
  await expect(api.logout()).resolves.toBeUndefined();
  await api.progress();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me', '/api/auth/logout', '/api/guests', '/api/progress']);
  expect(fetchMock.mock.calls[1][1].method).toBe('POST');
  expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer fresh-guest');
});

it('retains cookie authentication after a failed logout request', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student}))
    .mockRejectedValueOnce(new Error('network')).mockResolvedValue(response({count:1}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await api.session();
  await expect(api.logout()).rejects.toThrow('Нет связи с сервером');
  await api.progress();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me', '/api/auth/logout', '/api/progress']);
  expect(fetchMock.mock.calls[2][1].headers.Authorization).toBeUndefined();
});

it('notifies the UI on an expired account session before reverting to guest access', async () => {
  const expired = vi.fn();
  window.addEventListener('handslab:session-expired', expired);
  try {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student}))
      .mockResolvedValueOnce(response({detail:'Недействительная сессия'},401))
      .mockResolvedValueOnce(response({token:'fresh-guest'})).mockResolvedValue(response({count:0}));
    vi.stubGlobal('fetch', fetchMock);
    const {api} = await import('../src/api');
    await api.session();
    await expect(api.progress()).rejects.toThrow('Сессия завершилась');
    expect(expired).toHaveBeenCalledTimes(1);
    await api.progress();
    expect(fetchMock.mock.calls[2][0]).toBe('/api/guests');
  } finally { window.removeEventListener('handslab:session-expired', expired); }
});

it('uses only cookie authentication for classroom dashboards even with an existing guest token', async () => {
  localStorage.setItem('handslab_guest_token_v1', 'unrelated-guest');
  const fetchMock = vi.fn().mockImplementation(async () => response({classes:[],assignments:[],results:[],plans:[]}));
  vi.stubGlobal('fetch', fetchMock);
  const {schoolApi} = await import('../src/schoolApi');
  await schoolApi.teacher();
  await schoolApi.student();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/school/teacher','/api/school/student']);
  for (const [, options] of fetchMock.mock.calls) {
    expect(options.credentials).toBe('same-origin');
    expect(options.headers.Authorization).toBeUndefined();
    expect(options.method).toBe('GET');
  }
});

it('preserves school form data and encodes identifiers in authenticated mutations', async () => {
  const fetchMock = vi.fn().mockImplementation(async () => response({ok:true}));
  vi.stubGlobal('fetch', fetchMock);
  const {schoolApi} = await import('../src/schoolApi');
  const assignment = {classroom_id:'class-one',experiment_id:'volcano',title:'Наш вулкан',instructions:'Запиши наблюдение',due_at:'2026-10-01T10:30:00.000Z'};
  const plan = {title:'Кислоты и основания',objective:'Изучить реакцию',notes:'Подготовить поднос',duration_minutes:45,experiment_ids:['volcano']};
  await schoolApi.createClass('Класс 7А', 13);
  await schoolApi.rotateCode('class / one');
  await schoolApi.createAssignment(assignment);
  await schoolApi.setAssignmentState('assignment / one', true);
  await schoolApi.feedback('attempt-one', 'Хорошее наблюдение');
  await schoolApi.createPlan(plan);
  await schoolApi.deletePlan('plan / one');
  await schoolApi.join('ABC123');
  expect(fetchMock.mock.calls.map(([url, options]) => [url, JSON.parse(options.body)])).toEqual([
    ['/api/school/classes',{name:'Класс 7А',age:13}],
    ['/api/school/classes/class%20%2F%20one/rotate-code',{}],
    ['/api/school/assignments',assignment],
    ['/api/school/assignments/assignment%20%2F%20one/state',{closed:true}],
    ['/api/school/feedback',{attempt_id:'attempt-one',feedback:'Хорошее наблюдение'}],
    ['/api/school/plans',plan],
    ['/api/school/plans/plan%20%2F%20one/delete',{}],
    ['/api/school/join',{code:'ABC123'}],
  ]);
  for (const [, options] of fetchMock.mock.calls) {
    expect(options.method).toBe('POST');
    expect(options.credentials).toBe('same-origin');
    expect(options.headers.Authorization).toBeUndefined();
  }
});

it('reports school access errors without creating a guest and announces expired sessions', async () => {
  const expired = vi.fn();
  window.addEventListener('handslab:session-expired', expired);
  try {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student}))
      .mockResolvedValueOnce(response({detail:'Только учитель может открыть этот раздел.'},403))
      .mockResolvedValueOnce(response({detail:'Войди в аккаунт.'},401));
    vi.stubGlobal('fetch', fetchMock);
    const {api} = await import('../src/api');
    const {schoolApi} = await import('../src/schoolApi');
    await api.session();
    await expect(schoolApi.teacher()).rejects.toThrow('Только учитель');
    expect(expired).not.toHaveBeenCalled();
    await expect(schoolApi.student()).rejects.toThrow('Сессия завершилась');
    expect(expired).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me','/api/school/teacher','/api/school/student']);
  } finally { window.removeEventListener('handslab:session-expired', expired); }
});

it('associates an assigned experiment submission with its classroom task using the account cookie', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(response({user:student})).mockResolvedValue(response({attempt_id:'attempt-one'}));
  vi.stubGlobal('fetch', fetchMock);
  const {api} = await import('../src/api');
  await api.session();
  await api.submit('volcano', [1,0], 'Прогноз', 'Наблюдение', 'submission-one', 'assignment-one');
  const [url,options] = fetchMock.mock.calls[1];
  expect(url).toBe('/api/experiments/volcano/submit');
  expect(JSON.parse(options.body)).toEqual({answers:[1,0],prediction:'Прогноз',observation:'Наблюдение',submission_id:'submission-one',assignment_id:'assignment-one'});
  expect(options.credentials).toBe('same-origin');
  expect(options.headers.Authorization).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('sends the lab config for server verification along with an assigned quiz', async () => {
  localStorage.setItem('handslab_guest_token_v1','saved');
  const fetchMock=vi.fn().mockResolvedValue(response({attempt_id:'lab'}));
  vi.stubGlobal('fetch',fetchMock);
  const {api}=await import('../src/api');
  const lab={kind:'programming' as const,challenge:'delivery' as const,code:'forward'};
  await api.submit('robot-code',[1,0,2],'p','o','submission','assignment',lab);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({answers:[1,0,2],prediction:'p',observation:'o',submission_id:'submission',assignment_id:'assignment',lab});
});

it('runs public labs without creating a guest and preserves line-number errors', async () => {
  const fetchMock=vi.fn().mockResolvedValue(response({detail:'Строка 2: неизвестная команда'},422));
  vi.stubGlobal('fetch',fetchMock);
  const {labApi}=await import('../src/labApi');
  await expect(labApi.run({kind:'programming',challenge:'delivery',code:'forward\nunknown'})).rejects.toThrow('Строка 2');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/labs/run');
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
});
