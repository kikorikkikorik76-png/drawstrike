/* Поиск соперников, комнаты по коду, сами бои и таблица лидеров.
   Бой считает сервер (тот же web/js/sim.js): телефон присылает только джойстик и точки карандаша.
   Личность игрока: случайные id и ключ, которые телефон создаёт сам; сервер хранит только хэш ключа. */
import {Game, MODES, botRoster} from '../../web/js/sim.js';
import {CHAR} from '../../web/js/data.js';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FILL_AFTER = 10000;      // через столько пустые места занимают боты
const ROOM_LIFE = 30 * 60000;
const TICK = 1000 / 30;

const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const cleanName = s => String(s || '').replace(/[^A-Za-zА-Яа-яЁёІіЎў0-9_. -]/g, '').trim().slice(0, 16) || 'Игрок';
/* одинаковые на вид буквы считаются одной, чтобы чужой ник нельзя было подделать */
const LOOK = {'а':'a','в':'b','е':'e','ё':'e','к':'k','м':'m','н':'h','о':'o','р':'p','с':'c','т':'t','у':'y','х':'x','і':'i'};
const nickKey = s => [...String(s).toLowerCase()].map(c => LOOK[c] || c).join('').replace(/0/g, 'o');

export class Hub {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.players = new Map();   // id -> профиль
    this.socks = new Map();     // id -> сокет
    this.queues = {team: [], duel: []};
    this.timers = {};
    this.rooms = new Map();     // код -> {mode, ids, until}
    this.matches = new Map();   // id игрока -> бой
    this.live = new Set();
    this.loop = null;
    ctx.blockConcurrencyWhile(async () => {
      for (const [k, v] of await this.storage.list({prefix: 'p:'})) this.players.set(k.slice(2), v);
    });
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('{"app":"drawstrike","ready":true}', {headers: {'content-type': 'application/json'}});
    if (url.pathname !== '/ws' || req.headers.get('upgrade') !== 'websocket') return new Response('not found', {status: 404});
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.connect(server);
    return new Response(null, {status: 101, webSocket: client});
  }

  connect(ws) {
    let id = null, count = 0, from = Date.now(), chain = Promise.resolve();
    const handle = async data => {
      if (typeof data !== 'string' || data.length > 600) return ws.close(1009, 'big');
      if (Date.now() - from > 1000) { from = Date.now(); count = 0; }
      if (++count > 150) return ws.close(1008, 'flood');
      const m = JSON.parse(data);
      if (!id) {
        if (m.t !== 'auth') return;
        id = await this.auth(m);
        if (!id) return ws.close(1008, 'auth');
        const old = this.socks.get(id);
        this.socks.set(id, ws);
        if (old && old !== ws) { this.gone(id); try { old.close(4000, 'replaced'); } catch (e) {} }
        return this.send(ws, {t: 'hello', name: this.players.get(id).name});
      }
      if (this.socks.get(id) === ws) this.message(id, m);
    };
    ws.addEventListener('message', e => { chain = chain.then(() => handle(e.data)).catch(() => {}); });
    const close = () => { if (id && this.socks.get(id) === ws) { this.socks.delete(id); this.gone(id); } };
    ws.addEventListener('close', close);
    ws.addEventListener('error', close);
  }

  async auth(m) {
    const id = String(m.id || ''), key = String(m.key || '');
    if (!/^[a-z0-9]{12,32}$/.test(id) || !/^[a-z0-9]{20,64}$/.test(key)) return null;
    const hash = await sha(key);
    let p = this.players.get(id);
    if (p && p.hash !== hash) return null;
    if (!p) p = {hash, cups: 0, wins: 0, losses: 0};
    const name = cleanName(m.name);
    const taken = /^(bot|бот)/i.test(name) || [...this.players].some(([other, q]) => other !== id && nickKey(q.name) === nickKey(name));
    if (!taken) p.name = name;
    else p.name ||= 'Игрок_' + id.slice(0, 6);
    this.players.set(id, p);
    await this.storage.put('p:' + id, p);
    return id;
  }

  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch (e) {} }
  to(id, msg) { const ws = this.socks.get(id); if (ws) this.send(ws, msg); }

  /* уйти отовсюду: из очереди, комнаты и боя (вместо ушедшего играет бот) */
  gone(id) {
    for (const mode in this.queues) {
      const q = this.queues[mode], i = q.findIndex(e => e.id === id);
      if (i >= 0) { q.splice(i, 1); this.queueNews(mode); }
    }
    for (const [code, r] of this.rooms) {
      const i = r.ids.findIndex(e => e.id === id);
      if (i < 0) continue;
      r.ids.splice(i, 1);
      if (!r.ids.length) this.rooms.delete(code); else this.roomNews(code);
    }
    const m = this.matches.get(id);
    if (!m) return;
    this.matches.delete(id);
    m.humans.delete(id);
    const u = m.game.units.get(m.slots.get(id));
    if (u) { u.bot = true; u.draw = null; u.mx = u.my = 0; }
    const p = this.players.get(id);
    if (p && !m.game.over) { p.losses++; p.cups = Math.max(0, p.cups - 3); this.storage.put('p:' + id, p); }
    if (!m.humans.size) this.end(m);
  }

  message(id, m) {
    const char = CHAR[m.char] ? m.char : 'pulka';
    switch (m.t) {
      case 'in': {
        const match = this.matches.get(id);
        if (match && m.m && ['move', 'ds', 'dp', 'de'].includes(m.m.t)) match.game.input(match.slots.get(id), m.m);
        return;
      }
      case 'find': {
        const mode = MODES[m.mode] ? m.mode : 'team';
        this.gone(id);
        this.queues[mode].push({id, char});
        if (this.queues[mode].length >= MODES[mode].size * 2) return this.launch(mode);
        this.queueNews(mode);
        this.timers[mode] ??= setTimeout(() => this.launch(mode), FILL_AFTER);
        return;
      }
      case 'create': {
        this.gone(id);
        let code;
        do code = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => ABC[b % 32]).join(''); while (this.rooms.has(code));
        this.rooms.set(code, {mode: 'team', ids: [{id, char}], until: Date.now() + ROOM_LIFE});
        return this.roomNews(code);
      }
      case 'join': {
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), r = this.rooms.get(code);
        if (!r || r.until < Date.now()) return this.to(id, {t: 'err', m: 'Комната не найдена. Проверь код.'});
        this.gone(id);
        if (!this.rooms.has(code)) return this.to(id, {t: 'err', m: 'Комната закрылась.'});
        if (r.ids.length >= 6) return this.to(id, {t: 'err', m: 'В комнате уже 6 игроков.'});
        r.ids.push({id, char});
        return this.roomNews(code);
      }
      case 'go': {
        for (const [code, r] of this.rooms) if (r.ids[0]?.id === id) {
          this.rooms.delete(code);
          // вдвоём — дуэль друг против друга, больше — команды 3 на 3
          return this.start(r.ids.length === 2 ? 'duel' : 'team', r.ids);
        }
        return;
      }
      case 'leave': return this.gone(id);
      case 'top': {
        const list = [...this.players.values()].filter(p => p.wins + p.losses > 0)
          .sort((a, b) => b.cups - a.cups || b.wins - a.wins).slice(0, 50)
          .map(p => ({name: p.name, cups: p.cups, wins: p.wins}));
        return this.to(id, {t: 'top', list});
      }
    }
  }

  queueNews(mode) {
    const q = this.queues[mode];
    for (const e of q) this.to(e.id, {t: 'wait', count: q.length, need: MODES[mode].size * 2});
    if (!q.length) { clearTimeout(this.timers[mode]); delete this.timers[mode]; }
  }
  roomNews(code) {
    const r = this.rooms.get(code);
    r.ids.forEach((e, i) => this.to(e.id, {t: 'wait', code, owner: i === 0, names: r.ids.map(x => this.players.get(x.id).name)}));
  }
  launch(mode) {
    clearTimeout(this.timers[mode]); delete this.timers[mode];
    const list = this.queues[mode].splice(0, MODES[mode].size * 2);
    if (list.length) this.start(mode, list);
  }

  start(mode, list) {
    const slots = new Map();
    const humans = list.map((e, i) => {
      slots.set(e.id, 'h' + i);
      return {id: 'h' + i, name: this.players.get(e.id).name, char: e.char, team: i % 2};
    });
    const match = {mode, slots, humans: new Set(list.map(e => e.id)), game: new Game({mode, players: botRoster(MODES[mode].size, humans)}), n: 0};
    this.live.add(match);
    for (const [i, e] of list.entries()) {
      this.matches.set(e.id, match);
      this.to(e.id, {t: 'start', you: 'h' + i, team: i % 2, mode});
    }
    if (!this.loop) this.loop = setInterval(() => this.tick(), TICK);
  }

  tick() {
    for (const m of this.live) {
      m.game.step(TICK / 1000);
      // снимки шлём 15 раз в секунду: этого хватает и бережёт трафик
      if (++m.n % 2 && !m.game.over) continue;
      const snaps = [null, null];
      for (const id of m.humans) {
        const team = m.game.units.get(m.slots.get(id)).team;
        this.to(id, {t: 's', s: snaps[team] ??= m.game.snapshot(team)});
      }
      m.game.clearEvents();
      if (m.game.over) this.end(m);
    }
  }

  end(m) {
    this.live.delete(m);
    const winner = m.game.over?.winner;
    for (const id of m.humans) {
      const p = this.players.get(id), team = m.game.units.get(m.slots.get(id)).team;
      if (winner === 0 || winner === 1) {
        if (winner === team) { p.wins++; p.cups += 8; } else { p.losses++; p.cups = Math.max(0, p.cups - 3); }
        this.storage.put('p:' + id, p);
      }
      this.matches.delete(id);
      this.to(id, {t: 'over', winner: winner ?? -1, cups: p.cups});
    }
    m.humans.clear();
    if (!this.live.size) { clearInterval(this.loop); this.loop = null; }
  }
}
