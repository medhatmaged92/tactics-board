// Cinema style: a 3D broadcast-style view of the same goal data, with player figures,
// a stadium, a moving camera and a ball in real height. Loaded inside board.js (shares its scope).

// ---------- camera ----------
// goal.cinema keys: [t, targetX, targetY, distance, azimuthDeg, elevationDeg, fovDeg]
// azimuth 0 = main-stand camera (eye on the y < 0 side), +90 = behind the goal at x = 105, -90 = behind x = 0.
let C3;
function defaultCinemaKeys() {
  return G.camera.map(([t, cx, cy, z]) => [t, cx, cy, 1200 / z, 0, 27, 40]);
}
function camera3(t) {
  const keys = G.cinema || defaultCinemaKeys();
  const [tx, ty, dist, az, el, fov] = stepTrack(keys, t);
  const sway = { x: Math.sin(t * .63) * .25, y: Math.cos(t * .41) * .2 };
  const T3 = { x: tx + sway.x, y: ty + sway.y, z: .8 };
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  const E = { x: T3.x + dist * Math.sin(a) * Math.cos(e), y: T3.y - dist * Math.cos(a) * Math.cos(e), z: T3.z + dist * Math.sin(e) };
  const f = norm({ x: T3.x - E.x, y: T3.y - E.y, z: T3.z - E.z });
  const r = norm(cross(f, { x: 0, y: 0, z: 1 }));
  const u = cross(r, f);
  // landscape: fov is vertical. vertical (9:16): keep a usable horizontal field instead.
  const F = mode === 'vertical' ? (W / 2) / Math.tan(fov * 1.15 * Math.PI / 360) : (H / 2) / Math.tan(fov * Math.PI / 360);
  C3 = { E, f, r, u, F, cy: H * (mode === 'vertical' ? .45 : .5) };
}
function norm(v) { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; }
function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
const NEAR = .4;
function toCam(x, y, z) {
  const d = { x: x - C3.E.x, y: y - C3.E.y, z: z - C3.E.z };
  return { x: d.x * C3.r.x + d.y * C3.r.y + d.z * C3.r.z, y: d.x * C3.u.x + d.y * C3.u.y + d.z * C3.u.z, z: d.x * C3.f.x + d.y * C3.f.y + d.z * C3.f.z };
}
const camToScreen = c => ({ x: W / 2 + c.x / c.z * C3.F, y: C3.cy - c.y / c.z * C3.F, s: C3.F / c.z, z: c.z });
function proj(x, y, z = 0) { const c = toCam(x, y, z); return c.z < NEAR ? null : camToScreen(c); }

function clipPoly(cs) {
  const out = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ain = a.z >= NEAR, bin = b.z >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) { const u = (NEAR - a.z) / (b.z - a.z); out.push({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: NEAR }); }
  }
  return out;
}
function fillPoly(pts3, style) {
  const cs = clipPoly(pts3.map(p => toCam(p[0], p[1], p[2] || 0)));
  if (cs.length < 3) return false;
  ctx.beginPath();
  cs.forEach((c, i) => { const s = camToScreen(c); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
  ctx.closePath(); ctx.fillStyle = style; ctx.fill();
  return true;
}
function strokeLine3(pts3, closed) {
  const cs = pts3.map(p => toCam(p[0], p[1], p[2] || 0));
  if (closed) cs.push(cs[0]);
  ctx.beginPath();
  for (let i = 1; i < cs.length; i++) {
    let a = cs[i - 1], b = cs[i];
    if (a.z < NEAR && b.z < NEAR) continue;
    if (a.z < NEAR) { const u = (NEAR - a.z) / (b.z - a.z); a = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: NEAR }; }
    if (b.z < NEAR) { const u = (NEAR - a.z) / (b.z - a.z); b = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: NEAR }; }
    const sa = camToScreen(a), sb = camToScreen(b);
    ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y);
  }
  ctx.stroke();
}
const arcPts = (cx, cy, r, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0]; });
const rectPts = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ---------- stadium ----------
const BND = { x0: -9, x1: 114, y0: -9, y1: 77 };
let crowd = null;
function buildCrowd() {
  crowd = [];
  const sides = [
    { a: [BND.x0, BND.y0], b: [BND.x1, BND.y0], out: [0, -1] },
    { a: [BND.x1, BND.y1], b: [BND.x0, BND.y1], out: [0, 1] },
    { a: [BND.x0, BND.y1], b: [BND.x0, BND.y0], out: [-1, 0] },
    { a: [BND.x1, BND.y0], b: [BND.x1, BND.y1], out: [1, 0] },
  ];
  const cols = ['#c9343c', '#e8e2d6', '#2b3445', '#9c2a30', '#d9c39a', '#4a5568', '#f0f0f0', '#7a1f25'];
  let k = 0;
  for (const sd of sides) {
    const len = Math.hypot(sd.b[0] - sd.a[0], sd.b[1] - sd.a[1]), n = Math.round(len * 9);
    for (let i = 0; i < n; i++) {
      const u = rand(k * 3 + 1), v = Math.pow(rand(k * 3 + 2), .8);
      const out = 3 + v * 26, z = 1.6 + v * 19;
      crowd.push({ x: lerp(sd.a[0], sd.b[0], u) + sd.out[0] * out, y: lerp(sd.a[1], sd.b[1], u) + sd.out[1] * out, z, c: cols[k % cols.length], ph: rand(k * 3 + 3) * 6.28 });
      k++;
    }
  }
}
function drawStadium(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#05080f'); sky.addColorStop(.5, '#0d1626'); sky.addColorStop(1, '#101b14');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // stands: four sloped slabs, far ones first
  const slabs = [
    [[BND.x0 - 2, BND.y0, 0], [BND.x1 + 2, BND.y0, 0], [BND.x1 + 26, BND.y0 - 30, 22], [BND.x0 - 26, BND.y0 - 30, 22]],
    [[BND.x0 - 2, BND.y1, 0], [BND.x1 + 2, BND.y1, 0], [BND.x1 + 26, BND.y1 + 30, 22], [BND.x0 - 26, BND.y1 + 30, 22]],
    [[BND.x0, BND.y0 - 2, 0], [BND.x0, BND.y1 + 2, 0], [BND.x0 - 30, BND.y1 + 26, 22], [BND.x0 - 30, BND.y0 - 26, 22]],
    [[BND.x1, BND.y0 - 2, 0], [BND.x1, BND.y1 + 2, 0], [BND.x1 + 30, BND.y1 + 26, 22], [BND.x1 + 30, BND.y0 - 26, 22]],
  ];
  const dist = s => { const c = s.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); return -Math.hypot(c[0] - C3.E.x, c[1] - C3.E.y); };
  slabs.sort((a, b) => dist(a) - dist(b)).forEach(s => {
    fillPoly(s, '#151c28');
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1.5 * S;
    for (let k = 1; k < 7; k++) { const v = k / 7; strokeLine3([[lerp(s[0][0], s[3][0], v), lerp(s[0][1], s[3][1], v), lerp(0, 22, v)], [lerp(s[1][0], s[2][0], v), lerp(s[1][1], s[2][1], v), lerp(0, 22, v)]]); }
  });
  // crowd
  if (!crowd) buildCrowd();
  const cheer = G.goal && t > GOAL_T ? Math.exp(-(t - GOAL_T) * .6) : 0;
  for (const p of crowd) {
    const z = p.z + (cheer ? Math.max(0, Math.sin(t * 9 + p.ph)) * .5 * cheer : 0);
    const s = proj(p.x, p.y, z); if (!s || s.x < -4 || s.x > W + 4 || s.y < -4 || s.y > H + 4) continue;
    const sz = Math.max(1, s.s * .28);
    ctx.fillStyle = p.c; ctx.globalAlpha = .38; ctx.beginPath(); ctx.arc(s.x, s.y - sz, sz * .55, 0, 7); ctx.fillRect(s.x - sz * .5, s.y - sz * .5, sz, sz * .9); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // floodlights
  for (const [x, y] of [[-20, -22], [125, -22], [-20, 90], [125, 90]]) {
    const s = proj(x, y, 38); if (!s) continue;
    const r = Math.max(30 * S, s.s * 22);
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
    g.addColorStop(0, 'rgba(255,255,240,.95)'); g.addColorStop(.15, 'rgba(255,250,220,.35)'); g.addColorStop(1, 'rgba(255,250,220,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  }
}
function drawBoards(t) {
  // LED boards around the pitch (no brands): moving light bands
  const runs = [[[-3, -4.5], [108, -4.5]], [[108, 72.5], [-3, 72.5]], [[-4, 70], [-4, -2]], [[109, -2], [109, 70]]];
  for (const [a, b] of runs) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / 6);
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n;
      const x0 = lerp(a[0], b[0], u0), y0 = lerp(a[1], b[1], u0), x1 = lerp(a[0], b[0], u1), y1 = lerp(a[1], b[1], u1);
      const hue = (i + Math.floor(t * 1.5)) % 3;
      const col = G.goal && t > GOAL_T && t < GOAL_T + 4 ? (i % 2 ? GOLD : '#fff') : ['#1c2b4a', '#a3141c', '#0f1a2e'][hue];
      fillPoly([[x0, y0, 0], [x1, y1, 0], [x1, y1, .9], [x0, y0, .9]], col);
    }
  }
}
function drawPitch3(t) {
  fillPoly([[-12, -12], [117, -12], [117, 80], [-12, 80]], '#173f24');
  const sw = 105 / 18;
  for (let i = 0; i < 18; i++) fillPoly(rectPts(i * sw, 0, (i + 1) * sw, 68), i % 2 ? '#2a7a44' : '#2f8549');
  // apron stripes outside the lines
  fillPoly(rectPts(-6, -4, 0, 72), '#286f3f'); fillPoly(rectPts(105, -4, 111, 72), '#286f3f');
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, 2.4 * S); ctx.lineCap = 'round';
  strokeLine3(rectPts(0, 0, 105, 68), true);
  strokeLine3([[52.5, 0], [52.5, 68]]);
  strokeLine3(arcPts(52.5, 34, 9.15, 0, Math.PI * 2, 60));
  strokeLine3(rectPts(88.5, 13.84, 105, 54.16), true); strokeLine3(rectPts(0, 13.84, 16.5, 54.16), true);
  strokeLine3(rectPts(99.5, 24.84, 105, 43.16), true); strokeLine3(rectPts(0, 24.84, 5.5, 43.16), true);
  strokeLine3(arcPts(94, 34, 9.15, Math.PI - .93, Math.PI + .93, 20)); strokeLine3(arcPts(11, 34, 9.15, -.93, .93, 20));
  for (const [x, y] of [[94, 34], [11, 34], [52.5, 34]]) { ctx.fillStyle = '#fff'; fillPoly(arcPts(x, y, .25, 0, 6.28, 10).map(p => [p[0], p[1]]), '#fff'); }
  // floodlight pools
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of [[30, 20], [75, 48], [95, 30], [10, 50]]) {
    const s = proj(x, y, 0); if (!s) continue;
    const r = s.s * 30, g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
    g.addColorStop(0, 'rgba(255,255,230,.06)'); g.addColorStop(1, 'rgba(255,255,230,0)');
    ctx.fillStyle = g; ctx.fillRect(s.x - r, s.y - r, 2 * r, 2 * r);
  }
  ctx.restore();
}
function drawGoal3(t, front) {
  const shake = t > GOAL_T ? Math.sin((t - GOAL_T) * 18) * Math.exp(-(t - GOAL_T) * 2.2) + .5 * Math.exp(-(t - GOAL_T) * 1.2) : 0;
  for (const side of [0, 1]) {
    const gx = side ? 105 : 0, d = side ? 1 : -1, y0 = 30.34, y1 = 37.66, h = 2.44, dep = 2;
    const bul = (y, z) => side && G.goal ? shake * Math.exp(-((y - GOAL_PT.y) ** 2) / 3 - ((z - (GOAL_PT.h ?? 2)) ** 2) / 2) * .9 : 0;
    if (!front) {
      ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = Math.max(.8, 1 * S);
      for (let y = y0; y <= y1 + .01; y += .5) strokeLine3([[gx, y, h], [gx + d * (dep + bul(y, h)), y, h], [gx + d * (dep + bul(y, 1)), y, 1], [gx + d * dep, y, 0]]);
      for (let z = 0; z <= h + .01; z += .45) strokeLine3(Array.from({ length: 16 }, (_, i) => { const y = lerp(y0, y1, i / 15); return [gx + d * (dep + bul(y, z)), y, z]; }));
      fillPoly([[gx, y0, h], [gx + d * dep, y0, h], [gx + d * dep, y1, h], [gx, y1, h]], 'rgba(255,255,255,.06)');
    } else {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, 4 * S);
      strokeLine3([[gx, y0, 0], [gx, y0, h], [gx, y1, h], [gx, y1, 0]]);
    }
  }
}

// ---------- labels that avoid each other ----------
let placed = [];
function placePill(text, x, y, bg, fg, size) {
  ctx.font = `800 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + size * 1.1, h = size * 1.55;
  for (let k = 0; k < 6; k++) {
    const hit = placed.find(r => Math.abs(r.x - x) < (r.w + w) / 2 + 4 && Math.abs(r.y - y) < (r.h + h) / 2 + 2);
    if (!hit) break;
    y = hit.y - (hit.h + h) / 2 - 3;
  }
  placed.push({ x, y, w, h });
  pill(text, x, y, bg, fg, size);
}

// ---------- figures ----------
const SKIN = ['#e9c4a2', '#c99a73', '#8d5b3e', '#f1d1b5', '#b07a55', '#5e3b28'];
function hashId(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function runPhase(id, t) {
  // distance travelled up to t, sampled
  let d = 0, prev = pos(id, 0);
  for (let s = .1; s <= t + 1e-6; s += .1) { const q = pos(id, s); d += Math.hypot(q.x - prev.x, q.y - prev.y); prev = q; }
  const q = pos(id, t); d += Math.hypot(q.x - prev.x, q.y - prev.y);
  return d * 1.35;
}
function spinFor(id, t) {
  const a = (G.annotations || []).find(a => a.type === 'spin' && a.player === id);
  if (!a) return 0;
  return clamp((t - a.spin[0]) / (a.spin[1] + .5 - a.spin[0]));
}
function drawFigure(p, t, focusId) {
  const q = pos(p.id, t), F = proj(q.x, q.y, 0);
  if (!F) return;
  const team = teamOf(p), u = F.s * 1.3; // px per metre (figures drawn 30% larger for readability)
  if (u < .6) return;
  const prev = pos(p.id, t - .1), speed = Math.hypot(q.x - prev.x, q.y - prev.y) / .1;
  const ph = runPhase(p.id, t), amp = clamp(speed / 6, .15, 1) * .55;
  const swing = Math.sin(ph) * amp;
  const shirt = p.gk ? (team.gk || '#f2e35b') : team.color, dark = p.gk ? (team.gkDark || '#a79a1c') : team.dark;
  const shorts = p.gk ? dark : (team.shorts || '#f2f2f2'), socks = team.socks || dark;
  const skin = SKIN[hashId(p.id) % SKIN.length];
  // facing: screen direction of movement decides which way arms/legs lean
  const fwd = proj(q.x + (q.x - prev.x) * 3 + .001, q.y + (q.y - prev.y) * 3, 0);
  const face = fwd ? Math.sign(fwd.x - F.x) || 1 : 1;
  // shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.38)';
  ctx.beginPath(); ctx.ellipse(F.x + .25 * u, F.y, .55 * u, .2 * u, 0, 0, 7); ctx.fill();
  if (p.id === focusId) {
    const k = (t * 1.4) % 1;
    ctx.strokeStyle = `rgba(255,210,90,${.9 * (1 - k)})`; ctx.lineWidth = Math.max(2, .08 * u);
    ctx.beginPath(); ctx.ellipse(F.x, F.y, (.8 + k * .8) * u, (.3 + k * .3) * u, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(2.5, .1 * u);
    ctx.beginPath(); ctx.ellipse(F.x, F.y, .8 * u, .3 * u, 0, 0, 7); ctx.stroke();
  }
  // body (optionally spun for an overhead kick)
  const sp = spinFor(p.id, t);
  const liftM = Math.sin(sp * Math.PI) * 1.0, ang = Math.sin(sp * Math.PI) * 2.5 * face;
  ctx.translate(F.x, F.y - liftM * u - .95 * u); ctx.rotate(ang);
  const L = (x, y, x2, y2, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x * u, y * u); ctx.lineTo(x2 * u, y2 * u); ctx.stroke(); };
  const kick = sp > 0 ? Math.sin(sp * Math.PI) : 0;
  // legs (hip at 0,0; feet at y = .95)
  const l1 = swing + kick * 1.2 * face, l2 = -swing - kick * .4 * face;
  for (const [a, c] of [[l2, socks], [l1, socks]]) {
    const kx = Math.sin(a) * .45, ky = Math.cos(a) * .45, fx = kx + Math.sin(a * .6) * .48, fy = ky + .48;
    L(0, .05, kx, ky, .17 * u, skin); L(kx, ky, fx, fy, .15 * u, c);
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.ellipse(fx * u + face * .06 * u, fy * u, .11 * u, .06 * u, 0, 0, 7); ctx.fill();
  }
  // shorts
  ctx.fillStyle = shorts; ctx.beginPath(); ctx.roundRect(-.2 * u, -.12 * u, .4 * u, .3 * u, .06 * u); ctx.fill();
  // arms behind / torso / arms front
  const arm = (a, w) => { const ex = Math.sin(a) * .3, ey = -.5 + Math.cos(a) * .3; L(0, -.52, ex, ey, w * u, shirt); L(ex, ey, ex + Math.sin(a * 1.3) * .28, ey + .26, .09 * u, skin); };
  arm(swing * 1.1 + .15, .12);
  const g = ctx.createLinearGradient(-.25 * u, 0, .25 * u, 0);
  g.addColorStop(0, shirt); g.addColorStop(1, dark);
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-.24 * u, -.62 * u, .48 * u, .56 * u, .12 * u); ctx.fill();
  arm(-swing * 1.1 - .15, .12);
  // head
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, -.78 * u, .13 * u, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a1d14'; ctx.beginPath(); ctx.arc(0, -.81 * u, .13 * u, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  ctx.restore();
  if (p.name) {
    const hd = proj(q.x, q.y, 2.6 + liftM);
    if (hd) placePill(p.name, hd.x, hd.y - 10 * S, 'rgba(8,20,14,.8)', '#fff', clamp(u * .3, 15, 24) * S);
  }
  return F.z;
}
function drawBall3(t) {
  const b = ball(t), s = proj(b.x, b.y, b.h + .11), sh = proj(b.x, b.y, 0);
  if (!s) return;
  if (sh) { ctx.fillStyle = `rgba(0,0,0,${.45 - Math.min(.3, b.h * .05)})`; ctx.beginPath(); ctx.ellipse(sh.x, sh.y, .25 * sh.s, .1 * sh.s, 0, 0, 7); ctx.fill(); }
  // trail through the last 0.25 s
  const pts = [];
  for (let k = 8; k >= 0; k--) { const bb = ball(t - k * .03), ss = proj(bb.x, bb.y, bb.h + .11); if (ss) pts.push(ss); }
  const travel = pts.length > 1 ? Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y) : 0;
  if (travel > 12 * S) {
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = `rgba(255,240,200,${i / pts.length * .7})`; ctx.lineWidth = Math.max(2, .22 * s.s) * (i / pts.length);
      ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
    }
  }
  const r = Math.max(3.5 * S, .2 * s.s);
  const g = ctx.createRadialGradient(s.x - r * .35, s.y - r * .4, r * .1, s.x, s.y, r);
  g.addColorStop(0, '#fff'); g.addColorStop(1, '#b9c2ca');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = Math.max(1, r * .12); ctx.stroke();
}

// ---------- annotations on the 3D pitch ----------
function arrow3(points, color, p01, dashed, width) {
  if (p01 <= 0) return;
  const pts = points.map(p => proj(p.x, p.y, (p.h || 0) * .0 + .05)).filter(Boolean);
  if (pts.length < 2) return;
  const n = Math.max(2, Math.ceil(pts.length * p01));
  const seg = pts.slice(0, n);
  const last = seg[seg.length - 1], prev = seg[seg.length - 2];
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width * S; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([12 * S, 10 * S]);
  ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 6 * S;
  ctx.beginPath(); seg.forEach((s, i) => i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)); ctx.stroke(); ctx.setLineDash([]);
  const a = Math.atan2(last.y - prev.y, last.x - prev.x), hs = 16 * S;
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(last.x + Math.cos(a) * hs * .4, last.y + Math.sin(a) * hs * .4);
  ctx.lineTo(last.x - Math.cos(a - .5) * hs, last.y - Math.sin(a - .5) * hs);
  ctx.lineTo(last.x - Math.cos(a + .5) * hs, last.y - Math.sin(a + .5) * hs); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function densify(points, n = 30) {
  if (points.length > 2) return points;
  const [a, b] = points; return Array.from({ length: n + 1 }, (_, i) => ({ x: lerp(a.x, b.x, i / n), y: lerp(a.y, b.y, i / n) }));
}
function drawAnnotation3(a, t) {
  const al = fadeWin(t, a.show[0], a.show[1], a.fade ?? .35);
  if (al <= 0) return;
  ctx.save(); ctx.globalAlpha = al;
  if (a.type === 'arrow') {
    const st = STYLE[a.style || 'pass'];
    if (a.style === 'flight' || a.style === 'shot') { ctx.restore(); return; } // the ball trail shows these in 3D
    const color = a.color || st.color || (a.track ? G.teams[P[a.track].team].color : '#fff');
    const dr = a.draw || [a.show[0], a.show[0] + .8];
    arrow3(densify(annPoints(a)), color, ease(prog(t, dr[0], dr[1])), st.dashed, st.w * .9);
  } else if (a.type === 'zone') {
    const ps = a.between.map(id => pos(id, t)), o = a.off || [0, 0];
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length + o[0], cy = ps.reduce((s, p) => s + p.y, 0) / ps.length + o[1];
    const r = (a.radius || 3.2) * .7;
    fillPoly(arcPts(cx, cy, r, 0, 6.28, 36).map(p => [p[0], p[1], .02]), 'rgba(255,210,90,.22)');
    ctx.strokeStyle = 'rgba(255,210,90,.95)'; ctx.setLineDash([8 * S, 8 * S]); ctx.lineWidth = 2.5 * S;
    strokeLine3(arcPts(cx, cy, r, 0, 6.28, 36)); ctx.setLineDash([]);
    const s = proj(cx, cy, 0); if (s && a.label) pill(a.label, s.x, s.y + 26 * S, GOLD, '#1a1300', 19 * S);
  } else if (a.type === 'flash') {
    const s = proj(a.at.x, a.at.y, .5); const fa = prog(t, a.show[0], a.show[0] + .75);
    if (s && fa < 1) {
      ctx.save(); ctx.globalAlpha = al * (1 - fa); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * S;
      for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4, r0 = (14 + fa * 30) * S, r1 = (24 + fa * 48) * S; ctx.beginPath(); ctx.moveTo(s.x + Math.cos(an) * r0, s.y + Math.sin(an) * r0); ctx.lineTo(s.x + Math.cos(an) * r1, s.y + Math.sin(an) * r1); ctx.stroke(); }
      ctx.restore();
    }
    if (s && a.label) pill(a.label, s.x, s.y + 40 * S, '#fff', '#0d2a1a', 19 * S);
  } else if (a.type === 'spin' || a.type === 'tag') {
    const pid = a.player, q = pos(pid, t), s = proj(q.x, q.y, 2.15 + (a.type === 'spin' ? Math.sin(spinFor(pid, t) * Math.PI) : 0));
    if (s && a.label) placePill(a.label, s.x, s.y - 50 * S, a.type === 'spin' ? GOLD : (a.bg || 'rgba(255,255,255,.95)'), a.type === 'spin' ? '#1a1300' : (a.fg || '#0b1a12'), 20 * S);
  }
  ctx.restore();
}

function renderCinema(t) {
  placed = [];
  camera3(t);
  drawStadium(t);
  drawBoards(t);
  drawPitch3(t);
  drawGoal3(t, false);
  for (const a of G.annotations) if (a.type === 'arrow' || a.type === 'zone') drawAnnotation3(a, t);
  const st = G.steps.find(s => t >= s.a && t < s.b);
  const ord = G.players.map(p => { const q = pos(p.id, t); const c = toCam(q.x, q.y, 0); return { p, z: c.z }; }).sort((a, b) => b.z - a.z);
  const b = ball(t), bz = toCam(b.x, b.y, b.h).z;
  let ballDone = false;
  for (const o of ord) { if (!ballDone && bz > o.z) { drawBall3(t); ballDone = true; } drawFigure(o.p, t, st && st.focus); }
  if (!ballDone) drawBall3(t);
  drawGoal3(t, true);
  for (const a of G.annotations) if (a.type !== 'arrow' && a.type !== 'zone') drawAnnotation3(a, t);
}
