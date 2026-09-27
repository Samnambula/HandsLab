import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import AccountView from '../src/pages/AccountView';
import { api } from '../src/api';
import { labApi, type EngineeringReport, type ProgrammingReport } from '../src/labApi';
import data from '../backend/app/data/catalog.json';
import type { Experiment } from '../src/types';
vi.mock('../src/api', () => ({api:{experiments:vi.fn(),materials:vi.fn(),session:vi.fn(),progress:vi.fn(),match:vi.fn(),submit:vi.fn()}}));
vi.mock('../src/labApi', () => ({labApi:{run:vi.fn()}}));
const experiments=data.experiments as Experiment[];
const robot:ProgrammingReport={kind:'programming',config:{kind:'programming',challenge:'delivery',code:'forward\nforward'},success:false,summary:'Робот столкнулся с препятствием.',metrics:[{label:'Команд выполнено',value:'2'}],grid:{size:6,start:{x:0,y:5,direction:'east'},goal:{x:5,y:0},obstacles:[{x:2,y:5}]},trace:[{x:0,y:5,direction:'east',command:'start',line:0},{x:1,y:5,direction:'east',command:'forward',line:1},{x:1,y:5,direction:'east',command:'forward',line:2}],steps:2,reason:'collision'};
const bridge:EngineeringReport={kind:'engineering',config:{kind:'engineering',span_cm:40,width_cm:10,layers:1,load_g:500,orientation:'flat'},success:false,summary:'Балку нужно усилить.',metrics:[{label:'Прогиб',value:'49.05 мм'}],deflection_mm:49.05,deflection_limit_mm:2.6667,stress_mpa:7.3575,strength_limit_mpa:12,max_load_g:27.2,material_cm3:80,goal_met:false};
beforeEach(()=>{
 vi.resetAllMocks();
 vi.mocked(api.experiments).mockResolvedValue(experiments);
 vi.mocked(api.materials).mockResolvedValue(data.materials);
 vi.mocked(api.session).mockResolvedValue(null);
 vi.mocked(api.progress).mockResolvedValue({completed:[],count:0,level:'Исследователь',badges:[]});
 vi.mocked(api.match).mockResolvedValue([]);
 vi.mocked(api.submit).mockResolvedValue({attempt_id:'saved-lab',score:3,total:3,correct_answers:[1,0,2]});
});
afterEach(cleanup);

it('opens both equipment-free labs from home and filters by discipline',async()=>{
 render(<App/>);
 fireEvent.click(await screen.findByRole('button',{name:'Открыть лаборатории'}));
 expect(screen.getAllByRole('article')).toHaveLength(2);
 expect(screen.getByRole('button',{name:'Без оборудования'}).getAttribute('aria-pressed')).toBe('true');
 fireEvent.click(screen.getByRole('button',{name:'Программирование',exact:true}));
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByRole('heading',{name:'Программируем робота'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Инженерия',exact:true}));
 expect(screen.getByRole('heading',{name:'Испытай виртуальный мост'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Все направления'}));
 expect(screen.getAllByRole('article')).toHaveLength(experiments.filter(e=>e.age[0]<=12&&e.age[1]>=12).length);
});

it.each([['robot-code',robot,'Выполнить программу'],['bridge-lab',bridge,'Испытать мост']] as const)('requires a run and saves even a failed %s with the quiz',async(id,report,runLabel)=>{
 vi.mocked(labApi.run).mockResolvedValue(report);
 const experiment=experiments.find(e=>e.id===id)!;
 render(<App/>);
 fireEvent.click(await screen.findByRole('button',{name:'Эксперименты',exact:true}));
 fireEvent.change(screen.getByPlaceholderText('Поиск эксперимента...'),{target:{value:experiment.title}});
 fireEvent.click(screen.getByRole('button',{name:'Открыть'}));
 expect(screen.getByText(/Только браузер и подключение/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Я готов наблюдать'}));
 for(let i=1;i<experiment.steps.length;i++) fireEvent.click(screen.getByRole('button',{name:'Следующий шаг'}));
 expect((screen.getByRole('button',{name:'Я закончил'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:runLabel}));
 await waitFor(()=>expect((screen.getByRole('button',{name:'Я закончил'}) as HTMLButtonElement).disabled).toBe(false));
 // Moving between instruction steps must keep the actual experiment and report.
 fireEvent.click(screen.getAllByRole('button',{name:'Назад',exact:true})[1]);
 fireEvent.click(screen.getByRole('button',{name:'Следующий шаг'}));
 expect(labApi.run).toHaveBeenCalledTimes(1);
 expect((screen.getByRole('button',{name:'Я закончил'}) as HTMLButtonElement).disabled).toBe(false);
 // Editing invalidates the finished result, so stale code/parameters cannot be submitted.
 if(id==='robot-code') fireEvent.change(screen.getByLabelText('Программа робота'),{target:{value:'forward'}});
 else fireEvent.change(screen.getByRole('spinbutton',{name:'Нагрузка, г'}),{target:{value:'600'}});
 expect((screen.getByRole('button',{name:'Я закончил'}) as HTMLButtonElement).disabled).toBe(true);
 const updated= id==='robot-code'? {...robot,config:{...robot.config,code:'forward'}} : {...bridge,config:{...bridge.config,load_g:600}};
 vi.mocked(labApi.run).mockResolvedValue(updated);
 fireEvent.click(screen.getByRole('button',{name:runLabel}));
 await waitFor(()=>expect((screen.getByRole('button',{name:'Я закончил'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.change(screen.getByLabelText('Мои наблюдения'),{target:{value:'Попытка помогла найти ошибку.'}});
 fireEvent.click(screen.getByRole('button',{name:'Я закончил'}));
 expect(screen.getByRole('region',{name:'Результат испытания'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Проверим понимание'}));
 for(const question of experiment.quiz) fireEvent.click(screen.getAllByRole('button').find(button=>button.textContent?.includes(question.options[question.correct!]))!);
 fireEvent.click(screen.getByRole('button',{name:'Проверить ответы'}));
 await screen.findByRole('button',{name:'Завершить эксперимент'});
 expect(api.submit).toHaveBeenCalledWith(id,experiment.quiz.map(q=>q.correct),'','Попытка помогла найти ошибку.',expect.any(String),undefined,updated.config);
 fireEvent.click(screen.getByRole('button',{name:'Завершить эксперимент'}));
 expect(within(screen.getByRole('region',{name:'Результат испытания'})).getByText(report.summary)).toBeTruthy();
});

it('shows saved source and construction parameters in account history',()=>{
 render(<AccountView user={{id:'u',role:'student',username:'learner',display_name:'Ученик'}} progress={{completed:['robot-code','bridge-lab'],count:2,level:'Исследователь',badges:[],attempts:[robot,bridge].map((report,i)=>({id:String(i),experiment_id:i?'bridge-lab':'robot-code',score:3,total:3,prediction:'',observation:'',created_at:'2026-09-27T08:00:00Z',lab_result:report}))}} experiments={experiments} loading={false} onLogout={vi.fn()} onCatalog={vi.fn()} onTeacher={vi.fn()} onSchool={vi.fn()}/>);
 expect(screen.getAllByRole('region',{name:'Результат испытания'})).toHaveLength(2);
 expect(screen.getByText('forward forward')).toBeTruthy();
 expect(screen.getByText(/Пролёт 40 см · ширина 10 см/)).toBeTruthy();
});
