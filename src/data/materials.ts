import type { Material } from "../types";

export const materials: Material[] = [
  {id:"soda",label:"Сода"},{id:"vinegar",label:"Уксус"},
  {id:"water",label:"Вода"},{id:"oil",label:"Растительное масло"},
  {id:"tablet",label:"Шипучая таблетка"},{id:"food_coloring",label:"Краситель"},
  {id:"bottle",label:"Бутылка"},{id:"coin",label:"Монета"},
  {id:"hot_water",label:"Горячая вода"},{id:"paper",label:"Бумага"},
  {id:"lemon",label:"Лимонный сок"},{id:"sugar",label:"Сахар"},
  {id:"glass",label:"Стакан"},{id:"lemons",label:"Лимоны"},
  {id:"copper",label:"Медная монета"},{id:"zinc",label:"Цинк / гвоздь"},
  {id:"wire",label:"Провода"},{id:"needle",label:"Игла"},
  {id:"magnet",label:"Магнит"},{id:"cork",label:"Пробка"},
  {id:"egg",label:"Яйцо"},{id:"seeds",label:"Семена"},
  {id:"cotton",label:"Вата"},{id:"bag",label:"Пакет"},
  {id:"balloon",label:"Шарик"},{id:"wool",label:"Шерстяная ткань"}
];

export const findMaterial = (id: string) => materials.find(m => m.id === id)!;
