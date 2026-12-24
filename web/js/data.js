/* Персонажи и карты. Этот файл общий для телефона и сервера: баланс меняется здесь. */
/* len — сколько клеток карандаша на выстрел, pencil — скорость карандаша (клеток/с),
   over — линия и снаряд проходят над стенами */
export const CHARS = [
  {id:'pulka',  name:'Пулька',   type:'bullet',   color:0x3b9cff, hat:'cap',    hp:3600, speed:4.2, len:13, pencil:11, dmg:1100, v:12, desc:'Пуля летит точно по твоей линии'},
  {id:'ninja',  name:'Ниндзя',   type:'dash',     color:0x6b4cff, hat:'band',   hp:3800, speed:4.6, len:9,  pencil:10, dmg:1200, v:14, desc:'Сам летит по линии и режет всех на пути'},
  {id:'boom',   name:'Бомбер',   type:'bomb',     color:0xff8a1f, hat:'helmet', hp:3200, speed:4.0, len:11, pencil:9,  dmg:1250, v:9,  over:true, desc:'Бомба летит над стенами и взрывается в конце'},
  {id:'miner',  name:'Минёр',    type:'mines',    color:0x8a9a3a, hat:'helmet', hp:4000, speed:4.0, len:12, pencil:12, dmg:750,  v:13, desc:'Расставляет мины вдоль линии'},
  {id:'fire',   name:'Огонёк',   type:'fire',     color:0xff3b2f, hat:'horns',  hp:3500, speed:4.2, len:10, pencil:9,  dmg:420,  v:0,  desc:'Линия превращается в огненную стену'},
  {id:'sniper', name:'Снайпер',  type:'laser',    color:0x20c997, hat:'hood',   hp:2600, speed:3.9, len:20, pencil:8,  dmg:1600, v:0,  desc:'Длинная линия: через миг бьёт лучом вся сразу'},
  {id:'triple', name:'Тройняшка',type:'triple',   color:0xffc21f, hat:'cap',    hp:3900, speed:4.2, len:9,  pencil:11, dmg:620,  v:11, desc:'Три пули рядом по одной линии'},
  {id:'bumer',  name:'Бумеранг', type:'boomer',   color:0xd9772e, hat:'band',   hp:3600, speed:4.3, len:10, pencil:10, dmg:750,  v:11, desc:'Летит по линии и возвращается, пробивает всех'},
  {id:'magic',  name:'Фокусник', type:'teleport', color:0xc64cff, hat:'tophat', hp:3000, speed:4.3, len:11, pencil:10, dmg:1100, v:0,  desc:'Телепорт в конец линии со взрывом'},
  {id:'frost',  name:'Мороз',    type:'ice',      color:0x8fe3ff, hat:'hood',   hp:3500, speed:4.1, len:12, pencil:10, dmg:950,  v:10, desc:'Ледяной снаряд замедляет на 2 секунды'},
  {id:'bull',   name:'Бычара',   type:'tank',     color:0x9b5a3c, hat:'horns',  hp:5800, speed:3.8, len:8,  pencil:9,  dmg:1000, v:9,  desc:'Таранит по линии и отбрасывает врагов'},
  {id:'vamp',   name:'Вампирша', type:'vamp',     color:0xe8356d, hat:'tophat', hp:3300, speed:4.3, len:11, pencil:10, dmg:1000,  v:11, desc:'Попадание лечит тебя'},
  {id:'rocket', name:'Ракетчик', type:'rocket',   color:0x7d8fa9, hat:'helmet', hp:3200, speed:4.0, len:18, pencil:9,  dmg:650,  v:8,  desc:'Чем длиннее пролетела ракета, тем больнее'}
];
export const CHAR = Object.fromEntries(CHARS.map(c => [c.id, c]));

/* # стена, " куст. Карта задана половиной, вторая половина зеркальная — команды равны. */
const HALF = [
  '.....................',
  '.....................',
  '...##...........##...',
  '...#.............#...',
  '""......."""......."',
  '""....##.....##....""',
  '.....................',
  '..###....."""....###.',
  '.........""".........',
  '"".....#.....#.....""',
  '"".....#.....#.....""',
  '....##.........##....',
  '.....................',
  '......."""##"""......',
  '.....................'
].map(r => r.padEnd(21, '"').slice(0, 21));
export const MAP = [...HALF, ...HALF.slice(0, -1).reverse()];
export const W = MAP[0].length, H = MAP.length;
export const tile = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? '#' : MAP[Math.floor(y)][Math.floor(x)];
export const solid = (x, y) => tile(x, y) === '#';
