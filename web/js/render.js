/* Всё трёхмерное: арена, бойцы, линии карандаша, снаряды и эффекты. Модели собраны из простых фигур. */
import * as THREE from '../lib/three.module.min.js';
import {CHAR, MAP, W, H} from './data.js';

const std = (color, extra) => new THREE.MeshLambertMaterial({color, ...extra});
const box = (w, h, d, c, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(c)); m.position.set(x, y, z); return m; };
const ball = (r, c, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), std(c)); m.position.set(x, y, z); return m; };
const cyl = (a, b, h, c, x = 0, y = 0, z = 0, n = 14) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(a, b, h, n), std(c)); m.position.set(x, y, z); return m; };
const INK = {mine: 0x1668ff, ally: 0x35d0ff, foe: 0xff2d3d};

export function pencilModel(color) {
  const g = new THREE.Group(), body = new THREE.Group();
  body.add(cyl(.14, .14, .9, color, 0, .75, 0, 6), cyl(.14, .03, .26, 0xf1c98a, 0, .17, 0, 6), cyl(.035, .001, .08, 0x222222, 0, .03, 0, 6), cyl(.15, .15, .16, 0xff8fab, 0, 1.28, 0, 6));
  body.rotation.z = -0.5; g.add(body); return g;
}

/* боец: лицом в сторону +X */
export function fighter(charId) {
  const c = CHAR[charId], g = new THREE.Group(), body = new THREE.Group(), s = c.type === 'tank' ? 1.3 : 1, dark = 0x2b2440, skin = 0xffd2a8;
  body.add(box(.2, .28, .22, dark, 0, .14, .16), box(.2, .28, .22, dark, 0, .14, -.16));
  body.add(box(.46, .46, .6, c.color, 0, .5, 0), ball(.36, skin, 0, 1.02, 0));
  for (const z of [-.13, .13]) body.add(ball(.075, 0xffffff, .31, 1.06, z), ball(.04, 0x111111, .37, 1.06, z));
  body.add(ball(.13, skin, .15, .5, .4), ball(.13, skin, .15, .5, -.4));
  if (c.hat === 'cap') body.add(cyl(.33, .37, .2, c.color, 0, 1.32, 0), box(.3, .05, .34, c.color, .36, 1.25, 0));
  if (c.hat === 'band') body.add(cyl(.37, .37, .14, c.color, 0, 1.17, 0), box(.34, .08, .08, c.color, -.45, 1.15, .1));
  if (c.hat === 'helmet') { body.add(new THREE.Mesh(new THREE.SphereGeometry(.41, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(c.color))); body.children.at(-1).position.y = 1.1; }
  if (c.hat === 'horns') for (const z of [-.24, .24]) { const h = cyl(0, .1, .34, 0xfff3d6, 0, 1.38, z); h.rotation.x = z; body.add(h); }
  if (c.hat === 'hood') { const h = cyl(0, .4, .5, c.color, -.06, 1.42, 0); h.rotation.z = .25; body.add(h); }
  if (c.hat === 'tophat') body.add(cyl(.44, .44, .06, dark, 0, 1.31, 0), cyl(.27, .27, .42, dark, 0, 1.52, 0), cyl(.28, .28, .1, c.color, 0, 1.38, 0));
  const tool = pencilModel(c.color); tool.scale.setScalar(.6); tool.position.set(.3, .35, .45); tool.children[0].rotation.z = -1.9; body.add(tool);
  body.scale.setScalar(s); g.add(body); g.userData.body = body;
  return g;
}

function ribbon(pts, width, y) {
  const v = [], idx = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    v.push(p[0] - dz / l * width, y, p[1] + dx / l * width, p[0] + dz / l * width, y, p[1] - dx / l * width);
    if (i) { const n = i * 2; idx.push(n - 2, n - 1, n, n - 1, n + 1, n); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
  return g;
}
const flat = (color, opacity) => new THREE.MeshBasicMaterial({color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false});

export class View {
  constructor(canvas, labels) {
    this.canvas = canvas; this.labels = labels;
    this.gl = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2a2450);
    this.cam = new THREE.PerspectiveCamera(42, 1, 1, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6a5540, 1.9));
    const sun = new THREE.DirectionalLight(0xfff0d0, 1.4); sun.position.set(-6, 14, 8); this.scene.add(sun);
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.ray = new THREE.Raycaster(); this.floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.arena(); this.reset(0);
    addEventListener('resize', () => this.resize()); this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.gl.setSize(w, h, false); this.cam.aspect = w / h;
    // в горизонтальном и вертикальном экране видно примерно одинаковый кусок поля
    this.zoom = w > h ? 1 : Math.min(1.9, h / w * 0.95);
    this.cam.updateProjectionMatrix();
  }
  arena() {
    const cv = document.createElement('canvas'); cv.width = W * 32; cv.height = H * 32;
    const c = cv.getContext('2d');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { c.fillStyle = (x + y) % 2 ? '#e8b96f' : '#e2ae62'; c.fillRect(x * 32, y * 32, 32, 32); }
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 4; c.beginPath(); c.arc(W * 16, H * 16, 80, 0, 7); c.moveTo(0, H * 16); c.lineTo(W * 32, H * 16); c.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), std(0xffffff, {map: tex}));
    ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, H / 2); this.scene.add(ground);
    const walls = [], bushes = [];
    for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) {
      const t = (x < 0 || y < 0 || x >= W || y >= H) ? '#' : MAP[y][x];
      if (t === '#') walls.push([x + .5, y + .5, x < 0 || y < 0 || x >= W || y >= H]);
      if (t === '"') bushes.push([x + .5, y + .5]);
    }
    const inst = (geo, color, list, place) => {
      const m = new THREE.InstancedMesh(geo, std(color), list.length), o = new THREE.Object3D();
      list.forEach((p, i) => { place(o, p, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); this.scene.add(m);
    };
    inst(new THREE.BoxGeometry(.98, 1, .98), 0x8d5bb5, walls, (o, p) => { o.position.set(p[0], p[2] ? .2 : .45, p[1]); o.scale.set(1, p[2] ? .4 : .9, 1); });
    inst(new THREE.BoxGeometry(.9, .14, .9), 0xb784d9, walls, (o, p) => { o.position.set(p[0], p[2] ? .45 : .96, p[1]); o.scale.set(1, 1, 1); });
    const blades = bushes.flatMap(p => [[-.25, -.22], [.24, -.2], [0, .02], [-.22, .26], [.26, .23]].map(d => [p[0] + d[0], p[1] + d[1]]));
    inst(new THREE.ConeGeometry(.27, .75, 5), 0x3fa34d, blades, (o, p, i) => { o.position.set(p[0], .34, p[1]); o.rotation.set(0, i, 0); o.scale.set(1, .8 + (i % 3) * .18, 1); });
  }

  reset(team, me) {
    this.world.clear(); this.labels.textContent = '';
    this.team = team; this.me = me; this.flip = team ? -1 : 1;
    this.units = new Map(); this.shots = new Map(); this.mines = new Map(); this.lines = new Map(); this.fx = [];
    this.focus = null;
  }
  ink(team, owner) { return owner === this.me ? INK.mine : team === this.team ? INK.ally : INK.foe; }
  drop(o) { this.world.remove(o); o.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); }

  /* точка на полу под пальцем */
  ground(px, py) {
    this.ray.setFromCamera({x: px / innerWidth * 2 - 1, y: 1 - py / innerHeight * 2}, this.cam);
    const p = this.ray.ray.intersectPlane(this.floor, new THREE.Vector3());
    return p && {x: p.x, y: p.z};
  }

  line(key, pts, color, width, opacity, y = .06) {
    let l = this.lines.get(key);
    if (!l) { l = new THREE.Mesh(new THREE.BufferGeometry(), flat(color, opacity)); l.renderOrder = 2; this.world.add(l); this.lines.set(key, l); }
    const sig = pts.length + ':' + pts[pts.length - 1];
    if (l.userData.sig !== sig) { l.geometry.dispose(); l.geometry = ribbon(pts, width, y); l.userData.sig = sig; }
    l.material.opacity = opacity; l.userData.used = true;
  }

  sync(s, dt, now) {
    for (const l of this.lines.values()) l.userData.used = false;
    const k = 1 - Math.pow(0.0001, dt * 1.6);
    for (const u of s.units) {
      let v = this.units.get(u.id);
      if (!v) {
        v = {obj: fighter(u.char), label: document.createElement('div'), pen: pencilModel(this.ink(u.team, u.id))};
        const ring = new THREE.Mesh(new THREE.RingGeometry(.5, .66, 28), flat(this.ink(u.team, u.id), .9));
        ring.rotation.x = -Math.PI / 2; ring.position.y = .04; v.obj.add(ring);
        v.label.className = 'tag ' + (u.id === this.me ? 'me' : u.team === this.team ? 'ally' : 'foe');
        v.label.innerHTML = '<span></span><div class="hp"><i></i></div><div class="am"></div>';
        v.label.firstChild.textContent = u.name; this.labels.append(v.label);
        this.world.add(v.obj, v.pen); this.units.set(u.id, v); v.obj.position.set(u.x, 0, u.y);
      }
      const show = !u.hid && !u.dead;
      v.obj.visible = show; v.label.style.display = show ? '' : 'none';
      if (show) {
        const o = v.obj, far = Math.hypot(o.position.x - u.x, o.position.z - u.y), moving = far > .03;
        if (far > 3) o.position.set(u.x, 0, u.y); else { o.position.x += (u.x - o.position.x) * k; o.position.z += (u.y - o.position.z) * k; }
        o.rotation.y = -u.dir;
        o.userData.body.position.y = moving ? Math.abs(Math.sin(now * 12)) * .12 : 0;
        o.userData.body.visible = !(u.shield && Math.sin(now * 25) > 0.3);
        const p = new THREE.Vector3(o.position.x, 1.95, o.position.z).project(this.cam);
        v.label.style.transform = `translate(${(p.x + 1) / 2 * innerWidth}px,${(1 - p.y) / 2 * innerHeight}px) translate(-50%,-100%)`;
        v.label.style.opacity = u.bush ? .7 : 1;
        v.label.children[1].firstChild.style.width = Math.max(0, u.hp / CHAR[u.char].hp * 100) + '%';
        v.label.children[2].textContent = u.id === this.me ? '✏️'.repeat(Math.floor(u.ammo)) : u.slow ? '❄️' : '';
      }
      v.pen.visible = !!u.draw;
      if (u.draw) {
        const pts = u.draw.pts, end = pts[pts.length - 1];
        v.pen.position.set(end[0], .06, end[1]);
        if (pts.length > 1) this.line('d' + u.id, pts, this.ink(u.team, u.id), .13, u.draw.end ? .6 : .95, .08);
      }
      if (u.id === this.me) this.focus = u.dead && this.focus ? this.focus : {x: u.x, y: u.y};
    }

    const seen = new Set();
    for (const p of s.shots) {
      seen.add(p.id);
      const color = this.ink(p.team), end = p.pts[p.pts.length - 1];
      if (p.type === 'fire') {
        if (p.pts.length > 1) this.line('s' + p.id, p.pts, 0xff7a00, .42, .55 + Math.sin(now * 20) * .2);
      } else if (p.type === 'laser') {
        const hot = p.t >= .7;
        if (p.pts.length > 1) this.line('s' + p.id, p.pts, hot ? 0xffffff : color, hot ? .34 : .08, hot ? 1 : .8, hot ? .7 : .09);
      } else if (p.pts.length > 1) this.line('s' + p.id, p.pts, color, .07, .5);
      if (p.type === 'fire' || p.type === 'laser') continue;
      let m = this.shots.get(p.id);
      if (!m) {
        m = new THREE.Group();
        const c = CHAR[p.char].color;
        if (p.type === 'portal') { const t = new THREE.Mesh(new THREE.TorusGeometry(.7, .09, 8, 24), flat(0xc64cff, .9)); t.rotation.x = Math.PI / 2; m.add(t); }
        else if (p.type === 'bomb') m.add(ball(.32, 0x222233), cyl(.05, .05, .2, 0xffb02e, 0, .36, 0));
        else if (p.type === 'boomer') m.add(box(.8, .1, .2, 0xd9772e), box(.2, .1, .8, 0xd9772e, -.3, 0, .3));
        else if (p.type === 'ice') m.add(new THREE.Mesh(new THREE.OctahedronGeometry(.34), std(0xbff0ff, {emissive: 0x3377aa})));
        else if (p.type === 'rocket') { const r = cyl(0, .2, .7, 0xd5dde8); r.rotation.z = -Math.PI / 2; m.add(r, ball(.14, 0xff8a1f, -.45, 0, 0)); }
        else m.add(new THREE.Mesh(new THREE.SphereGeometry(p.type === 'mines' ? .14 : .22, 12, 8), new THREE.MeshBasicMaterial({color: p.type === 'vamp' ? 0xff3b7a : c})), ball(.1, 0xffffff));
        this.world.add(m); this.shots.set(p.id, m);
        m.position.set(p.x, .6, p.y);
      }
      if (p.type === 'portal') { m.position.set(end[0], .15, end[1]); m.scale.setScalar(.6 + p.t); continue; }
      const dx = p.x - m.position.x, dz = p.y - m.position.z;
      if (p.type === 'boomer' || p.type === 'bomb') m.rotation.y += dt * 14; else if (dx || dz) m.rotation.y = -Math.atan2(dz, dx);
      m.position.set(p.x, p.type === 'bomb' ? .5 + Math.sin(Math.PI * p.k) * 3 : .6, p.y);
    }
    for (const [id, m] of this.shots) if (!seen.has(id)) { this.drop(m); this.shots.delete(id); }

    const live = new Set();
    for (const m of s.mines) {
      live.add(m.id);
      if (!this.mines.has(m.id)) { const g = new THREE.Group(); g.add(cyl(.26, .32, .16, 0x33332c, 0, .08, 0), ball(.09, this.ink(m.team), 0, .2, 0)); g.position.set(m.x, 0, m.y); this.world.add(g); this.mines.set(m.id, g); }
    }
    for (const [id, g] of this.mines) if (!live.has(id)) { this.drop(g); this.mines.delete(id); }
    for (const [key, l] of this.lines) if (!l.userData.used) { this.drop(l); this.lines.delete(key); }
  }

  boom(x, y, r, color) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), flat(color, .7));
    m.position.set(x, .4, y); this.world.add(m); this.fx.push({m, t: 0, life: .35, r});
  }
  number(x, y, text, cls) {
    const d = document.createElement('div'); d.className = 'num ' + cls; d.textContent = text;
    const p = new THREE.Vector3(x, 1.4, y).project(this.cam);
    d.style.left = (p.x + 1) / 2 * innerWidth + 'px'; d.style.top = (1 - p.y) / 2 * innerHeight + 'px';
    this.labels.append(d); setTimeout(() => d.remove(), 700);
  }

  frame(dt) {
    const f = this.focus || {x: W / 2, y: H / 2};
    const x = Math.max(5.5, Math.min(W - 5.5, f.x)), z = this.flip > 0 ? Math.max(6, Math.min(H - 4, f.y - 1)) : Math.max(4, Math.min(H - 6, f.y + 1));
    this.cam.position.set(x, 14 * this.zoom, z + 10 * this.zoom * this.flip);
    this.cam.lookAt(x, 0, z);
    this.fx = this.fx.filter(e => {
      e.t += dt; const k = e.t / e.life;
      e.m.scale.setScalar(e.r * Math.min(1, .3 + k)); e.m.material.opacity = .7 * (1 - k);
      if (k >= 1) this.drop(e.m);
      return k < 1;
    });
    this.gl.render(this.scene, this.cam);
  }
}
