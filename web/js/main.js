/* Меню, управление, бой с ботами и онлайн. */
import {CHARS, CHAR, MAP, W, H} from './data.js';
import {Game, MODES, botRoster} from './sim.js';
import {View, fighter} from './render.js';
import * as THREE from '../lib/three.module.min.js';

const SERVER = window.DS_SERVER || 'https://drawstrike.kikorikkikorik76.workers.dev';
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('ds_' + k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ds_' + k, JSON.stringify(v)); } catch (e) {} }
};
const rand = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
let pid = store.get('id'), key = store.get('key');
if (!pid || !key) { store.set('id', pid = rand(20)); store.set('key', key = rand(32)); }
let nick = store.get('nick', 'Игрок' + Math.floor(Math.random() * 9000 + 1000));
let char = CHAR[store.get('char')] ? store.get('char') : 'pulka';

const view = new View($('c'), $('labels'));
let battle = null;   // {local:Game|null, snap, me, team, mode}
let ws = null, pending = null;

const show = id => { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; $('hud').hidden = id !== null; };
const toast = m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(t.t); t.t = setTimeout(() => t.hidden = true, 3200); };

/* ---------- меню ---------- */
function icons() {
  // портреты рисуются одним временным рендером из тех же 3D-моделей
  const gl = new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true});
  gl.setSize(128, 128);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .1, 20);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x665577, 2.4));
  cam.position.set(3.4, 1.9, 1.5); cam.lookAt(0, .85, 0);
  const out = {};
  for (const c of CHARS) { const f = fighter(c.id); f.userData.body.scale.setScalar(1); scene.add(f); gl.render(scene, cam); out[c.id] = gl.domElement.toDataURL(); scene.remove(f); }
  gl.dispose(); gl.forceContextLoss();
  return out;
}
const ICON = icons();
function pick(id) {
  char = id; store.set('char', id);
  const c = CHAR[id];
  for (const b of $('chars').children) b.classList.toggle('on', b.dataset.id === id);
  $('cname').textContent = c.name;
  $('cdesc').textContent = c.desc;
  $('cstat').textContent = `❤ ${c.hp}  ⚔ ${c.dmg}  ✏️ длина ${c.len}, скорость ${c.pencil}`;
}
for (const c of CHARS) {
  const b = document.createElement('button');
  b.dataset.id = c.id; b.innerHTML = `<img src="${ICON[c.id]}" alt=""><b>${c.name}</b>`;
  b.onclick = () => pick(c.id); $('chars').append(b);
}
pick(char);
$('nick').value = nick;
$('nick').onchange = () => { nick = $('nick').value.trim().slice(0, 16) || nick; $('nick').value = nick; store.set('nick', nick); if (ws) { ws.close(); ws = null; } };
$('cups').textContent = store.get('cups', 0);

/* ---------- бой с ботами ---------- */
function startLocal(mode) {
  const players = botRoster(MODES[mode].size, [{id: 'me', name: nick, char, team: 0}]);
  begin({local: new Game({mode, players}), me: 'me', team: 0, mode});
}
function begin(b) {
  battle = b; b.acc = 0;
  view.reset(b.team, b.me); resetInput(); show(null);
  $('goal').textContent = 'до ' + MODES[b.mode].goal;
  if (!store.get('seen')) { toast('Слева — ходить. Веди пальцем по полю — рисуй выстрел. Отпустил — огонь!'); store.set('seen', 1); }
}
function send(m) {
  if (!battle) return;
  if (battle.local) battle.local.input(battle.me, m);
  else if (ws && ws.readyState === 1) ws.send(JSON.stringify({t: 'in', m}));
}
function events(list) {
  for (const e of list) {
    const foe = e.team !== battle.team;
    if (e.k === 'boom') view.boom(e.x, e.y, e.r, 0xffa62b);
    if (e.k === 'die') view.boom(e.x, e.y, 1.1, 0xffffff);
    if (e.k === 'hit') view.number(e.x, e.y, e.v, foe ? 'out' : 'in');
    if (e.k === 'kill') { const d = document.createElement('div'); d.textContent = `${e.a} ✏️ ${e.b}`; d.className = e.team === battle.team ? 'ally' : 'foe'; $('feed').append(d); setTimeout(() => d.remove(), 2800); }
  }
}
function finish(winner, snap, cups) {
  const win = winner === battle.team, me = snap?.units.find(u => u.id === battle.me);
  if (battle.local) {
    const c = Math.max(0, store.get('cups', 0) + (winner < 0 ? 0 : win ? 8 : -3)); store.set('cups', c); $('cups').textContent = c;
  }
  $('result').textContent = winner < 0 ? 'Ничья' : win ? 'Победа!' : 'Поражение';
  $('rstat').textContent = me ? `Счёт ${snap.score[battle.team]} : ${snap.score[1 - battle.team]} · убил ${me.kills}, погиб ${me.deaths}` : '';
  if (cups !== undefined) $('rstat').textContent += ` · рейтинг ${cups}`;
  const local = !!battle.local, mode = battle.mode;
  $('again').onclick = () => local ? startLocal(mode) : online(pending);
  battle = null; show('end');
}

/* ---------- онлайн ---------- */
function online(req) {
  pending = req;
  const sendReq = () => ws.send(JSON.stringify({...req, char}));
  $('waitText').textContent = 'Подключаюсь к серверу…'; $('code').textContent = ''; show('wait');
  if (ws && ws.readyState === 1 && ws.authed) return sendReq();
  if (ws) ws.close();
  const sock = ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/ws');
  const fail = setTimeout(() => sock.close(), 8000);
  sock.onopen = () => sock.send(JSON.stringify({t: 'auth', id: pid, key, name: nick}));
  sock.onclose = () => {
    clearTimeout(fail);
    if (ws !== sock) return;
    ws = null;
    if (!$('menu').hidden || (battle && battle.local)) return;
    battle = null; show('menu'); toast('Нет связи с сервером. Бой с ботами работает и без него.');
  };
  sock.onmessage = e => {
    if (ws !== sock) return;
    const m = JSON.parse(e.data);
    if (m.t === 'hello') { clearTimeout(fail); sock.authed = true; if (m.name !== nick) toast('Ник занят, в онлайне ты ' + m.name); sendReq(); }
    else if (m.t === 'wait') { $('waitText').textContent = m.code ? 'Отправь код другу. Бой начнётся, когда нажмёшь «Старт».' : `Ищу игроков… (${m.count}/${m.need})`; $('code').textContent = m.code || ''; $('roomGo').hidden = !m.owner; $('roomInfo').textContent = m.code ? 'В комнате: ' + m.names.join(', ') : ''; }
    else if (m.t === 'start') begin({local: null, me: m.you, team: m.team, mode: m.mode});
    else if (m.t === 's' && battle && !battle.local) { battle.snap = m.s; events(m.s.ev); }
    else if (m.t === 'over' && battle && !battle.local) finish(m.winner, battle.snap, m.cups);
    else if (m.t === 'top') { $('topList').textContent = ''; for (const [i, p] of m.list.entries()) { const li = document.createElement('div'); li.textContent = `${i + 1}. ${p.name} — ${p.cups} 🏆 (побед ${p.wins})`; $('topList').append(li); } if (!m.list.length) $('topList').textContent = 'Пока никого. Сыграй онлайн первым.'; show('board'); }
    else if (m.t === 'err') { show('menu'); toast(m.m); }
  };
}
$('bots3').onclick = () => startLocal('team');
$('bots1').onclick = () => startLocal('duel');
$('on3').onclick = () => online({t: 'find', mode: 'team'});
$('on1').onclick = () => online({t: 'find', mode: 'duel'});
$('mkroom').onclick = () => online({t: 'create', mode: 'team'});
$('joinroom').onclick = () => { const code = $('joincode').value.trim(); if (code) online({t: 'join', code}); else toast('Впиши код комнаты'); };
$('roomGo').onclick = () => ws?.send(JSON.stringify({t: 'go'}));
$('topBtn').onclick = () => online({t: 'top'});
for (const b of document.querySelectorAll('.back')) b.onclick = () => { if (ws?.readyState === 1) ws.send(JSON.stringify({t: 'leave'})); battle = null; show('menu'); };
$('quit').onclick = () => { if (battle && !battle.local) ws?.send(JSON.stringify({t: 'leave'})); battle = null; resetInput(); show('menu'); };

/* ---------- управление ---------- */
let stick = null, pen = null, lastMove = '';
const keys = new Set();
function move(x, y) {
  // камера второй команды смотрит с другой стороны, поэтому «вверх» для неё обратное
  const f = view.flip, k = x.toFixed(1) + y.toFixed(1);
  if (k !== lastMove) { lastMove = k; send({t: 'move', x: x * f, y: y * f}); }
}
function resetInput() { stick = pen = null; lastMove = ''; keys.clear(); knob(0, 0); $('stick').classList.remove('on'); }
function knob(x, y) { $('knob').style.transform = `translate(${x}px,${y}px)`; }
const canvas = $('c');
const inStick = e => e.clientX < innerWidth * .34 && e.clientY > innerHeight * .45;
canvas.addEventListener('pointerdown', e => {
  if (!battle) return;
  canvas.setPointerCapture(e.pointerId);
  if (inStick(e) && !stick) {
    stick = {id: e.pointerId, x: e.clientX, y: e.clientY};
    Object.assign($('stick').style, {left: e.clientX + 'px', top: e.clientY + 'px'}); $('stick').classList.add('on');
  } else if (!pen) {
    pen = {id: e.pointerId, x: -99, y: -99};
    send({t: 'ds'}); point(e);
  }
});
function point(e) {
  if (Math.hypot(e.clientX - pen.x, e.clientY - pen.y) < 9) return;
  pen.x = e.clientX; pen.y = e.clientY;
  const p = view.ground(e.clientX, e.clientY);
  if (p) send({t: 'dp', x: +p.x.toFixed(2), y: +p.y.toFixed(2)});
}
canvas.addEventListener('pointermove', e => {
  if (stick && e.pointerId === stick.id) {
    let x = e.clientX - stick.x, y = e.clientY - stick.y;
    const l = Math.hypot(x, y), k = l > 46 ? 46 / l : 1;
    knob(x * k, y * k);
    if (l < 9) move(0, 0); else move(x / l, y / l);
  } else if (pen && e.pointerId === pen.id) point(e);
});
const up = e => {
  if (stick && e.pointerId === stick.id) { stick = null; knob(0, 0); $('stick').classList.remove('on'); move(0, 0); }
  else if (pen && e.pointerId === pen.id) { pen = null; send({t: 'de'}); }
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
function keyMove() {
  const x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const y = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  move(x, y);
}
addEventListener('keydown', e => { if (battle) { keys.add(e.code); keyMove(); } });
addEventListener('keyup', e => { if (battle) { keys.delete(e.code); keyMove(); } });

/* ---------- мини-карта: вся арена и все линии сразу ---------- */
function minimap(s) {
  const c = $('map').getContext('2d'), k = 5;
  c.save(); c.clearRect(0, 0, W * k, H * k);
  if (view.flip < 0) { c.translate(W * k, H * k); c.rotate(Math.PI); }
  MAP.forEach((row, y) => [...row].forEach((t, x) => { if (t !== '.') { c.fillStyle = t === '#' ? '#b784d9' : '#3fa34d88'; c.fillRect(x * k, y * k, k, k); } }));
  const color = team => team === battle.team ? '#35d0ff' : '#ff3b4a';
  const path = (pts, team, width) => { c.strokeStyle = color(team); c.lineWidth = width; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0] * k, p[1] * k)); c.stroke(); };
  for (const p of s.shots) path(p.pts, p.team, 1);
  for (const u of s.units) {
    if (u.draw) path(u.draw.pts, u.team, 2.5);
    if (u.hid || u.dead) continue;
    c.fillStyle = u.id === battle.me ? '#fff' : color(u.team); c.beginPath(); c.arc(u.x * k, u.y * k, 3.5, 0, 7); c.fill();
  }
  c.restore();
}

/* ---------- цикл ---------- */
let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  if (battle) {
    const g = battle.local;
    if (g) {
      battle.acc += dt;
      while (battle.acc >= 1 / 30) { g.step(1 / 30); battle.acc -= 1 / 30; }
      battle.snap = g.snapshot(battle.team); events(battle.snap.ev); g.clearEvents();
    }
    const s = battle.snap;
    if (s) {
      view.sync(s, dt, now / 1000);
      minimap(s);
      $('my').textContent = s.score[battle.team]; $('their').textContent = s.score[1 - battle.team];
      $('time').textContent = Math.floor(s.time / 60) + ':' + String(s.time % 60).padStart(2, '0');
      const me = s.units.find(u => u.id === battle.me);
      $('dead').hidden = !me?.dead; if (me?.dead) $('dead').textContent = 'Возрождение через ' + Math.ceil(me.dead);
      $('ink').hidden = !me?.draw;
      if (me?.draw) { $('ink').querySelector('div').style.width = me.draw.left / CHAR[me.char].len * 100 + '%'; $('inkText').textContent = me.draw.crossed ? 'Линия пересеклась!' : me.draw.end ? 'Карандаш кончился' : 'Рисуй'; }
      if (g?.over) finish(g.over.winner, s);
    }
  }
  view.frame(dt);
  requestAnimationFrame(loop);
}
show('menu');
requestAnimationFrame(loop);
window.ds = {get battle() { return battle; }, view};
