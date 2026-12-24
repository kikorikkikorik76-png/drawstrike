/* Бой целиком: карандаш, стрельба, мины, смерти, боты.
   Один и тот же код крутится на телефоне (бой с ботами) и на сервере (онлайн). */
import {CHAR, CHARS, W, H, tile, solid} from './data.js';

export const MODES = {team: {size: 3, goal: 15, time: 150}, duel: {size: 1, goal: 5, time: 120}};
const R = 0.42, AMMO = 3, RELOAD = 2.2, DRAW_TIME = 4, RESPAWN = 3;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 100) / 100;

/* ---------- геометрия ---------- */
function cross(ax, ay, bx, by, cx, cy) { return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); }
export function segHit(a, b, c, d) {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
      Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false;
  const d1 = cross(...c, ...d, ...a), d2 = cross(...c, ...d, ...b), d3 = cross(...a, ...b, ...c), d4 = cross(...a, ...b, ...d);
  return d1 * d2 <= 0 && d3 * d4 <= 0;
}
/* можно ли продлить линию точкой p: нельзя пересекать себя и идти назад по своему же следу */
export function crosses(pts, p) {
  const n = pts.length;
  if (n < 2) return false;
  const a = pts[n - 1], z = pts[n - 2];
  const ux = a[0] - z[0], uy = a[1] - z[1], vx = p[0] - a[0], vy = p[1] - a[1];
  const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (l > 0 && (ux * vx + uy * vy) / l < -0.8) return true;
  // соседние отрезки пропускаем по длине, иначе дрожь пальца считается пересечением
  let back = 0;
  for (let i = n - 1; i > 0; i--) {
    back += dist(...pts[i], ...pts[i - 1]);
    if (back > 0.45 && segHit(a, p, pts[i - 1], pts[i])) return true;
  }
  return false;
}
export const lengthOf = p => p.reduce((s, q, i) => i ? s + dist(...q, ...p[i - 1]) : 0, 0);
export function pointAt(p, s) {
  for (let i = 1; i < p.length; i++) {
    const d = dist(...p[i - 1], ...p[i]);
    if (s <= d) { const k = d ? s / d : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]; }
    s -= d;
  }
  return p[p.length - 1].slice();
}
function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const k = l ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l, 0, 1) : 0;
  return dist(px, py, a[0] + dx * k, a[1] + dy * k);
}
export const lineDist = (x, y, p) => p.length < 2 ? Infinity : Math.min(...p.slice(1).map((b, i) => segDist(x, y, p[i], b)));
function offsetPath(p, off) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 4)], b = p[Math.min(p.length - 1, i + 4)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const k = off * Math.min(1, i / 4);
    return [q[0] - dy / l * k, q[1] + dx / l * k];
  });
}

/* ---------- путь по клеткам (для ботов) ---------- */
export function route(sx, sy, tx, ty) {
  const s = Math.floor(sx) + Math.floor(sy) * W, t = clamp(Math.floor(tx), 0, W - 1) + clamp(Math.floor(ty), 0, H - 1) * W;
  const prev = new Int16Array(W * H).fill(-1), q = [s];
  prev[s] = s;
  for (let h = 0; h < q.length && prev[t] < 0; h++) {
    const c = q[h], x = c % W, y = c / W | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || prev[n] >= 0 || solid(nx, ny)) continue;
      prev[n] = c; q.push(n);
    }
  }
  if (prev[t] < 0) return [];
  const out = [];
  for (let c = t; c !== s; c = prev[c]) out.push([c % W + .5, (c / W | 0) + .5]);
  return out.reverse();
}
function clearLine(ax, ay, bx, by) {
  const n = Math.ceil(dist(ax, ay, bx, by) / 0.25);
  for (let i = 1; i <= n; i++) if (solid(ax + (bx - ax) * i / n, ay + (by - ay) * i / n)) return false;
  return true;
}

export class Game {
  /* players: [{id, name, char, team, bot}] */
  constructor({mode = 'team', players}) {
    this.mode = MODES[mode] ? mode : 'team';
    this.t = 0; this.over = null; this.score = [0, 0]; this.n = 0;
    this.shots = []; this.mines = []; this.events = [];
    this.units = new Map();
    const slot = [0, 0];
    for (const p of players) {
      const c = CHAR[p.char] || CHARS[0];
      const u = {id: p.id, name: p.name, char: c.id, team: p.team, bot: !!p.bot, slot: slot[p.team]++, kills: 0, deaths: 0, ai: {}};
      this.units.set(u.id, u);
      this.spawn(u);
    }
  }

  spawn(u) {
    const xs = this.mode === 'duel' ? [10.5] : [10.5, 6.5, 14.5];
    Object.assign(u, {x: xs[u.slot % xs.length], y: u.team ? 1 : H - 1, dir: u.team ? Math.PI / 2 : -Math.PI / 2,
      hp: CHAR[u.char].hp, ammo: AMMO, mx: 0, my: 0, draw: null, dash: null, port: null,
      dead: 0, shield: 1.5, slow: 0, calm: 0, reveal: 0});
  }

  /* ---------- команды игрока ---------- */
  input(id, m) {
    const u = this.units.get(id);
    if (!u || this.over) return;
    if (m.t === 'move') {
      const x = +m.x || 0, y = +m.y || 0, l = Math.max(1, Math.hypot(x, y));
      u.mx = x / l; u.my = y / l;
    } else if (m.t === 'ds') {
      if (u.dead || u.draw || u.dash || u.port || u.ammo < 1) return;
      u.draw = {pts: [[u.x, u.y]], q: [], len: 0, end: false, rel: false, t: 0};
    } else if (m.t === 'dp') {
      const d = u.draw, x = +m.x, y = +m.y;
      if (!d || d.rel || d.end || d.q.length > 80 || !isFinite(x) || !isFinite(y)) return;
      d.q.push([clamp(x, 0.05, W - 0.05), clamp(y, 0.05, H - 0.05)]);
    } else if (m.t === 'de') { if (u.draw) u.draw.rel = true; }
  }

  /* карандаш ползёт к пальцу с ограниченной скоростью — противник успевает это увидеть */
  pencil(u, dt) {
    const d = u.draw, c = CHAR[u.char];
    d.t += dt;
    let budget = c.pencil * dt, guard = 40;
    while (budget > 0.001 && d.q.length && !d.end && guard--) {
      const a = d.pts[d.pts.length - 1], g = d.q[0], far = dist(...a, ...g);
      if (far < 0.12) { d.q.shift(); continue; }
      const step = Math.min(budget, far, 0.3, c.len - d.len);
      const p = [a[0] + (g[0] - a[0]) / far * step, a[1] + (g[1] - a[1]) / far * step];
      if (!c.over && solid(...p)) { d.q.shift(); continue; }
      if (crosses(d.pts, p)) { d.end = true; d.crossed = true; break; }
      d.pts.push(p); d.len += step; budget -= step;
      if (d.len >= c.len - 0.01) d.end = true;
    }
    if (d.end) d.q.length = 0;
    u.dir = Math.atan2(d.pts[d.pts.length - 1][1] - u.y, d.pts[d.pts.length - 1][0] - u.x) || u.dir;
    if (d.t > DRAW_TIME || (d.rel && !d.q.length)) { u.draw = null; if (d.len >= 0.7) this.fire(u, d.pts, d.len); }
  }

  fire(u, pts, len) {
    const c = CHAR[u.char];
    u.ammo -= 1; u.reveal = 1.2; u.shield = 0; u.calm = 0;
    const shot = (type, path, extra) => this.shots.push({id: ++this.n, type, team: u.team, owner: u.id, char: u.char,
      pts: path, len: lengthOf(path), s: 0, v: c.v, t: 0, hit: new Set(), x: u.x, y: u.y, ...extra});
    switch (c.type) {
      case 'triple': for (const o of [-0.75, 0, 0.75]) shot('bullet', offsetPath(pts, o)); break;
      case 'boomer': shot('boomer', pts.concat(pts.slice(0, -1).reverse()), {turn: len}); break;
      case 'dash': case 'tank': u.dash = {pts, len: lengthOf(pts), s: 0, hit: new Set()}; break;
      case 'teleport': u.port = {to: pts[pts.length - 1], t: 0.6}; shot('portal', pts, {life: 0.6}); break;
      case 'laser': shot('laser', pts, {life: 0.95}); break;
      case 'fire': shot('fire', pts, {life: 3.5, next: new Map()}); break;
      default: shot(c.type, pts);
    }
  }

  damage(v, dmg, by) {
    if (v.dead || v.shield > 0) return false;
    v.hp -= dmg; v.calm = 0; v.reveal = 0.8;
    this.events.push({k: 'hit', x: r2(v.x), y: r2(v.y), v: dmg, team: v.team});
    if (v.hp <= 0) {
      const a = this.units.get(by);
      v.dead = RESPAWN; v.hp = 0; v.draw = v.dash = v.port = null; v.deaths++;
      if (a && a.team !== v.team) { a.kills++; this.score[a.team]++; this.events.push({k: 'kill', a: a.name, b: v.name, team: a.team}); }
      this.events.push({k: 'die', x: r2(v.x), y: r2(v.y), team: v.team});
    }
    return true;
  }
  foes(team) { return [...this.units.values()].filter(v => v.team !== team && !v.dead); }
  blast(x, y, r, dmg, team, by) {
    this.events.push({k: 'boom', x: r2(x), y: r2(y), r, team});
    for (const v of this.foes(team)) if (dist(x, y, v.x, v.y) < r + R) this.damage(v, dmg, by);
  }

  move(u, dx, dy) {
    const free = (x, y) => !solid(x - R, y - R) && !solid(x + R, y - R) && !solid(x - R, y + R) && !solid(x + R, y + R);
    if (free(u.x + dx, u.y)) u.x += dx;
    if (free(u.x, u.y + dy)) u.y += dy;
  }
  /* вытолкнуть из стены после рывка или телепорта */
  unstick(u) {
    for (let k = 0; k < 3; k++) for (let y = Math.floor(u.y - R); y <= Math.floor(u.y + R); y++) for (let x = Math.floor(u.x - R); x <= Math.floor(u.x + R); x++) {
      if (!solid(x, y)) continue;
      const cx = clamp(u.x, x, x + 1), cy = clamp(u.y, y, y + 1), d = dist(u.x, u.y, cx, cy);
      if (d > 0 && d < R) { u.x += (u.x - cx) / d * (R - d + 0.01); u.y += (u.y - cy) / d * (R - d + 0.01); }
    }
    u.x = clamp(u.x, R, W - R); u.y = clamp(u.y, R, H - R);
  }

  unit(u, dt) {
    if (u.dead) { u.dead -= dt; if (u.dead <= 0) this.spawn(u); return; }
    const c = CHAR[u.char];
    u.shield = Math.max(0, u.shield - dt); u.slow = Math.max(0, u.slow - dt); u.reveal = Math.max(0, u.reveal - dt);
    u.calm += dt;
    u.ammo = Math.min(AMMO, u.ammo + dt / RELOAD);
    if (u.calm > 3) u.hp = Math.min(c.hp, u.hp + c.hp * 0.13 * dt);
    if (u.dash) {
      const d = u.dash, tank = c.type === 'tank';
      d.s = Math.min(d.len, d.s + c.v * dt);
      const [x, y] = pointAt(d.pts, d.s);
      u.dir = Math.atan2(y - u.y, x - u.x); u.x = x; u.y = y;
      for (const v of this.foes(u.team)) if (!d.hit.has(v.id) && dist(x, y, v.x, v.y) < (tank ? 1.15 : 0.95)) {
        d.hit.add(v.id);
        if (this.damage(v, c.dmg, u.id) && tank && !v.dead) { const a = Math.atan2(v.y - y, v.x - x); v.draw = null; for (let i = 0; i < 8; i++) this.move(v, Math.cos(a) * 0.2, Math.sin(a) * 0.2); }
      }
      if (d.s >= d.len) { u.dash = null; this.unstick(u); }
    } else if (u.port) {
      u.port.t -= dt;
      if (u.port.t <= 0) { [u.x, u.y] = u.port.to; u.port = null; this.unstick(u); this.blast(u.x, u.y, 1.6, c.dmg, u.team, u.id); }
    } else if (u.draw) {
      this.pencil(u, dt);            // пока рисуешь — стоишь
    } else if (u.mx || u.my) {
      const s = c.speed * (u.slow > 0 ? 0.55 : 1) * dt;
      this.move(u, u.mx * s, u.my * s);
      u.dir = Math.atan2(u.my, u.mx);
    }
  }

  shot(p, dt) {
    const c = CHAR[p.char];
    p.t += dt;
    if (p.type === 'portal') return p.t < p.life;
    if (p.type === 'laser') {
      if (!p.shot && p.t >= 0.7) { p.shot = true; for (const v of this.foes(p.team)) if (lineDist(v.x, v.y, p.pts) < 0.35 + R) this.damage(v, c.dmg, p.owner); }
      return p.t < p.life;
    }
    if (p.type === 'fire') {
      if (p.t > 0.3) for (const v of this.foes(p.team)) if ((p.next.get(v.id) || 0) <= p.t && lineDist(v.x, v.y, p.pts) < 0.3 + R) { p.next.set(v.id, p.t + 0.5); this.damage(v, c.dmg, p.owner); }
      return p.t < p.life;
    }
    const before = p.s;
    p.s = Math.min(p.len, p.s + p.v * dt);
    // мелкими шагами, чтобы быстрый снаряд не перепрыгнул цель
    const n = Math.max(1, Math.ceil((p.s - before) / 0.2));
    for (let i = 1; i <= n; i++) {
      const s = before + (p.s - before) * i / n;
      [p.x, p.y] = pointAt(p.pts, s);
      if (p.type === 'bomb') continue;
      if (p.type === 'mines') {
        if (s >= (p.drop ?? 2)) { p.drop = (p.drop ?? 2) + 2; this.mines.push({id: ++this.n, x: p.x, y: p.y, team: p.team, owner: p.owner, age: 0}); }
        continue;
      }
      if (solid(p.x, p.y)) return false;
      if (p.turn && s >= p.turn && !p.back) { p.back = true; p.hit.clear(); }
      for (const v of this.foes(p.team)) {
        if (p.hit.has(v.id) || dist(p.x, p.y, v.x, v.y) > R + 0.28) continue;
        p.hit.add(v.id);
        const dmg = p.type === 'rocket' ? Math.round(c.dmg + 90 * s) : c.dmg;
        if (this.damage(v, dmg, p.owner)) {
          if (p.type === 'ice') v.slow = 2;
          if (p.type === 'vamp') { const o = this.units.get(p.owner); if (o && !o.dead) o.hp = Math.min(CHAR[o.char].hp, o.hp + 700); }
        }
        if (p.type !== 'boomer') return false;
      }
    }
    if (p.s < p.len) return true;
    if (p.type === 'bomb') this.blast(p.x, p.y, 1.8, c.dmg, p.team, p.owner);
    return false;
  }

  step(dt) {
    if (this.over) return;
    this.t += dt;
    for (const u of this.units.values()) { if (u.bot && !u.dead) this.think(u, dt); this.unit(u, dt); }
    this.shots = this.shots.filter(p => this.shot(p, dt));
    this.mines = this.mines.filter(m => {
      m.age += dt;
      if (m.age > 0.6 && this.foes(m.team).some(v => dist(m.x, m.y, v.x, v.y) < 0.9)) { this.blast(m.x, m.y, 1.1, CHAR.miner.dmg, m.team, m.owner); return false; }
      return m.age < 12;
    });
    const M = MODES[this.mode], [a, b] = this.score;
    if (a >= M.goal || b >= M.goal || this.t >= M.time) this.over = {winner: a === b ? -1 : a > b ? 0 : 1};
  }

  /* ---------- бот ---------- */
  think(u, dt) {
    const ai = u.ai, c = CHAR[u.char];
    ai.cd = (ai.cd ?? 1) - dt; ai.plan = (ai.plan ?? 0) - dt;
    const foes = this.foes(u.team).filter(v => this.seen(v, u.team));
    let tgt = null, best = 1e9;
    for (const v of foes) { const d = dist(u.x, u.y, v.x, v.y); if (d < best) { best = d; tgt = v; } }

    // увернуться от чужой линии: с задержкой, чтобы бот не был сверхчеловеком
    const lines = [];
    for (const v of this.foes(u.team)) if (v.draw) lines.push(v.draw.pts);
    for (const p of this.shots) if (p.team !== u.team) lines.push(p.pts);
    const danger = lines.find(l => lineDist(u.x, u.y, l) < 1);
    ai.fear = danger ? (ai.fear || 0) + dt : 0;

    if (u.draw) {
      if (ai.path && ai.path.length) this.input(u.id, {t: 'dp', ...ai.path.shift()});
      else if (!u.draw.q.length || u.draw.end) this.input(u.id, {t: 'de'});
      return;
    }
    let gx = 0, gy = 0;
    if (ai.fear > 0.3) {
      let far = -1;
      for (let i = 0; i < 8; i++) {
        const x = u.x + Math.cos(i * Math.PI / 4) * 1.5, y = u.y + Math.sin(i * Math.PI / 4) * 1.5;
        const d = lineDist(x, y, danger) + (clearLine(u.x, u.y, x, y) ? 0 : -9);
        if (d > far) { far = d; gx = x - u.x; gy = y - u.y; }
      }
    } else {
      if (ai.plan <= 0) {
        ai.plan = 0.5 + Math.random() * 0.4;
        const want = c.len * 0.6, see = tgt && clearLine(u.x, u.y, tgt.x, tgt.y);
        if (!tgt) ai.go = [10.5 + (u.slot - 1) * 5, H / 2];
        else if (u.hp < c.hp * 0.3) ai.go = [u.x, u.team ? 1.5 : H - 1.5];
        else if (best > want || !see) ai.go = [tgt.x, tgt.y];
        else ai.go = [u.x + (Math.random() - .5) * 5, u.y + (best < want * .6 ? (u.team ? -2 : 2) : (Math.random() - .5) * 2)];
        ai.way = route(u.x, u.y, ...ai.go);
      }
      while (ai.way && ai.way.length && dist(u.x, u.y, ...ai.way[0]) < 0.3) ai.way.shift();
      if (ai.way && ai.way.length) { gx = ai.way[0][0] - u.x; gy = ai.way[0][1] - u.y; }
    }
    this.input(u.id, {t: 'move', x: gx, y: gy});

    if (!tgt || ai.cd > 0 || u.ammo < 1 || u.dash || u.port || ai.fear > 0.3 || best > c.len * 0.95) return;
    const err = () => (Math.random() - .5) * 1.1;
    const ex = tgt.x + tgt.mx * best * 0.12 + err(), ey = tgt.y + tgt.my * best * 0.12 + err();
    const way = (c.over || clearLine(u.x, u.y, ex, ey)) ? [[ex, ey]] : route(u.x, u.y, ex, ey);
    if (!way.length || lengthOf([[u.x, u.y], ...way]) > c.len * 1.15) return;
    this.input(u.id, {t: 'ds'});
    ai.path = way.map(([x, y]) => ({x, y}));
    ai.cd = 1.3 + Math.random() * 1.4;
  }

  /* враг в кустах не виден, пока не подойдёшь или он не выстрелит */
  seen(v, team) {
    if (v.team === team || tile(v.x, v.y) !== '"' || v.reveal > 0) return true;
    return [...this.units.values()].some(a => a.team === team && !a.dead && dist(a.x, a.y, v.x, v.y) < 2.5);
  }

  /* то, что видит команда. Линии карандаша видны всегда — в этом вся игра. */
  snapshot(team) {
    const line = p => p.map(q => [r2(q[0]), r2(q[1])]);
    return {
      time: Math.max(0, Math.ceil(MODES[this.mode].time - this.t)), score: this.score,
      units: [...this.units.values()].map(u => {
        const vis = this.seen(u, team);
        return {id: u.id, name: u.name, char: u.char, team: u.team, x: vis ? r2(u.x) : 0, y: vis ? r2(u.y) : 0, dir: vis ? r2(u.dir) : 0,
          hid: !vis, hp: Math.round(u.hp), ammo: r2(u.ammo), dead: r2(u.dead), shield: u.shield > 0, slow: u.slow > 0,
          bush: vis && tile(u.x, u.y) === '"', kills: u.kills, deaths: u.deaths,
          draw: u.draw ? {pts: line(u.draw.pts), left: r2(CHAR[u.char].len - u.draw.len), end: u.draw.end, crossed: !!u.draw.crossed} : null};
      }),
      shots: this.shots.map(p => ({id: p.id, type: p.type, team: p.team, char: p.char, x: r2(p.x), y: r2(p.y), t: r2(p.t), pts: line(p.pts), k: p.len ? r2(p.s / p.len) : 0})),
      mines: this.mines.map(m => ({id: m.id, team: m.team, x: r2(m.x), y: r2(m.y)})),
      ev: this.events
    };
  }
  clearEvents() { this.events = []; }
}

export function botRoster(size, humans) {
  const names = ['Бот Кеша', 'Бот Зина', 'Бот Жора', 'Бот Люся', 'Бот Толик', 'Бот Варя'];
  const players = [...humans];
  let k = 0;
  for (const team of [0, 1]) while (players.filter(p => p.team === team).length < size)
    players.push({id: 'bot' + k, name: names[k++ % 6], team, bot: true, char: CHARS[Math.floor(Math.random() * CHARS.length)].id});
  return players;
}
