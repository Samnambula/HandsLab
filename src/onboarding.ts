import type { Account } from "./api";

export type GuideScreen = "home" | "materials" | "catalog" | "experiment" | "teacher" | "account" | "school";
export type GuideAction = "materials" | "labs" | "account" | "catalog" | "classes" | "assignments" | "results" | "plans" | "history";
export type GuideContent = { id:string; target:string; title:string; description:string; actionLabel?:string; action?:GuideAction };
export const VISITOR_GUIDE_KEY = "handslab_onboarding_v1:visitor";
export const accountGuideKey = (account: Account) => `handslab_onboarding_v1:${account.role}:${account.id}`;
const target = (name:string) => `[data-guide="${name}"]`;
const theme: GuideContent = {id:"theme",target:target("theme"),title:"Выбери удобную тему",description:"Светлая и тёмная темы доступны в любой момент. Выбор сохраняется в этом браузере."};

export function guideSteps(screen:GuideScreen, role:Account["role"]|null):GuideContent[] {
  if(screen === "home") return [
    {id:"start",target:target("home-start"),title:"Начни с того, что под рукой",description:"Отметь доступные материалы и возраст. HandsLab подберёт опыты с пошаговыми инструкциями.",actionLabel:"Подобрать опыт",action:"materials"},
    {id:"labs",target:target("home-labs"),title:"Исследуй без оборудования",description:"Программируй робота или испытывай виртуальный мост прямо в браузере. Меняй условия и наблюдай результат.",actionLabel:"К лабораториям",action:"labs"},
    {id:"account",target:target("account"),title:role?"Твоя работа в одном месте":"Сохрани свои открытия",description:role?"В личном кабинете находятся журнал, задания и результаты твоих опытов.":"Зарегистрируйся как ученик или учитель, чтобы сохранять работы и заниматься вместе с классом. Первый опыт можно пройти гостем.",actionLabel:role?"Открыть кабинет":"К регистрации",action:"account"},
    theme,
  ];
  if(screen === "account" && role === "teacher") return [
    {id:"classes",target:target("account-classes"),title:"Начни с класса",description:"Создай класс и передай ученикам код приглашения. Здесь появится список присоединившихся участников.",actionLabel:"К созданию класса",action:"classes"},
    {id:"assignments",target:target("account-assignments"),title:"Назначай эксперименты",description:"Выбери класс и опыт, добавь свои указания и срок. Ученики увидят задание в своих кабинетах.",actionLabel:"К заданиям",action:"assignments"},
    {id:"results",target:target("account-results"),title:"Обсуждай результаты",description:"Смотри прогнозы, наблюдения, программы и вложения учеников. Оставляй комментарии к их работам.",actionLabel:"К работам класса",action:"results"},
    {id:"plans",target:target("account-plans"),title:"Подготовь следующий урок",description:"Собери опыты в план с целью, заметками и списком материалов. Подсказки всегда можно открыть кнопкой «?».",actionLabel:"К планам уроков",action:"plans"},
  ];
  if(screen === "account" && role === "student") return [
    {id:"join",target:target("account-join"),title:"Присоединись к своему классу",description:"Открой задания и введи код, который дал учитель. Здесь будут его поручения и комментарии.",actionLabel:"Ввести код класса",action:"classes"},
    {id:"explore",target:target("account-explore"),title:"Выбирай свои эксперименты",description:"Можно исследовать самостоятельно. Сделай прогноз, проведи опыт, запиши наблюдение и пройди короткий квиз.",actionLabel:"К выбору эксперимента",action:"catalog"},
    {id:"history",target:target("account-history"),title:"Собирай журнал открытий",description:"Завершённые работы сохраняются в журнале. К ним можно добавить фото или видео. Кнопка «?» повторно открывает подсказки.",actionLabel:"Посмотреть журнал",action:"history"},
  ];
  if(screen === "account") return [
    {id:"register",target:target("auth-form"),title:"Выбери свою роль",description:"В регистрации выбери ученика или учителя. Для начала нужны имя или псевдоним, логин и пароль. Если аккаунт уже есть, переключись на «Вход»."},
    theme,
  ];
  if(screen === "catalog") return [
    {id:"directions",target:target("directions"),title:"Найди своё направление",description:"Выбирай естественные науки, программирование или инженерию. Фильтр «Без оборудования» покажет цифровые лаборатории."},
    {id:"search",target:target("catalog-search"),title:"Найди опыт по названию",description:"Начни вводить название или тему. Кнопка «Открыть» в выбранном опыте приведёт к прогнозу и инструкции."},
    theme,
  ];
  if(screen === "materials") return [
    {id:"age",target:target("age"),title:"Укажи возраст",description:"Возраст помогает подобрать подходящий уровень сложности. Его можно изменить в любой момент."},
    {id:"materials",target:target("materials"),title:"Отметь доступные материалы",description:"Нажми на предметы, которые есть дома. Ниже появятся подходящие опыты и список того, что ещё понадобится."},
    {id:"digital",target:target("catalog-nav"),title:"Можно обойтись без материалов",description:"Открой библиотеку и выбери «Без оборудования», чтобы запустить робота или виртуальный мост.",actionLabel:"К лабораториям",action:"labs"},
  ];
  if(screen === "school" && role === "teacher") return [
    {id:"workspace",target:target("school-tabs"),title:"Четыре раздела для уроков",description:"Классы, задания, результаты и планы уроков доступны здесь. Переключайся между ними, когда это нужно."},
    {id:"refresh",target:target("school-refresh"),title:"Проверяй новые работы",description:"Обновляй данные, чтобы увидеть присоединившихся учеников и отправленные результаты. Подсказку можно закрыть и продолжить работу."},
  ];
  if(screen === "school") return [
    {id:"join",target:target("student-join"),title:"Введи код учителя",description:"Код приглашения связывает тебя с классом. После вступления здесь появятся назначенные эксперименты."},
    {id:"tasks",target:target("student-assignments"),title:"Выполняй задания и получай ответ",description:"Начни опыт из задания, чтобы учитель увидел твою работу. После завершения можно прикрепить фото или видео."},
  ];
  if(screen === "experiment") return [
    {id:"progress",target:target("experiment-progress"),title:"Двигайся от прогноза к выводу",description:"Сначала предположи результат, затем проведи опыт и запиши наблюдение. Квиз поможет проверить понимание."},
    {id:"experiment",target:target("experiment-title"),title:"Пробуй и меняй условия",description:"В цифровой лаборатории запусти испытание перед завершением. Неудачная попытка тоже помогает учиться. Сохрани результат, чтобы добавить его в журнал."},
    theme,
  ];
  return [{id:"demo",target:target("teacher-demo"),title:"Проведи опыт вместе с классом",description:"Открой библиотеку, выбери эксперимент и показывай шаги ученикам. Аккаунт учителя добавит классы, задания и проверку работ.",actionLabel:"К библиотеке",action:"catalog"}];
}
