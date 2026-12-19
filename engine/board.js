// Tactical board engine. Draws one goal, described as data, as a pure function of time.
// Usage: Board.load(goal); Board.setCanvas(canvas); Board.setMode('landscape'|'vertical'); Board.renderAt(t)
// Pitch coordinates are metres: x 0..105 (attacking team attacks towards x = 105), y 0..68.
(() => {
const PITCH = { L: 105, W: 68 };
const GOLD = '#ffd25a';
const FONT = 'Cairo, "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif';

// ---------- math ----------
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, u) => a + (b - a) * u;
const ease = u => u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
const easeOut = u => 1 - (1 - u) ** 3;
const easeOutBack = u => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };
const EASES = { linear: u => u, out: easeOut, inout: ease };
const prog = (t, a, b) => clamp((t - a) / (b - a));
const fadeWin = (t, a, b, f = .35) => Math.min(prog(t, a, a + f), 1 - prog(t, b - f, b));
const rand = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function track(keys, t) {
  if (t <= keys[0][0]) return { x: keys[0][1], y: keys[0][2] };
  const n = keys.length;
  if (t >= keys[n - 1][0]) return { x: keys[n - 1][1], y: keys[n - 1][2] };
  let i = 0; while (t > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(n - 1, i + 2)];
  const u = (t - p1[0]) / (p2[0] - p1[0]);
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  return { x: cr(p0[1], p1[1], p2[1], p3[1]), y: cr(p0[2], p1[2], p2[2], p3[2]) };
}
function stepTrack(keys, t) {
  if (t <= keys[0][0]) return keys[0].slice(1);
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0; while (t > keys[i + 1][0]) i++;
  const u = ease((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]));
  return keys[i].slice(1).map((v, k) => lerp(v, keys[i + 1][k + 1], u));
}

// ---------- goal data ----------
let G, P, DURATION = 24, GOAL_T = 1e9, GOAL_PT = { x: 105.4, y: 34 };
function load(goal) {
  G = goal;
  DURATION = goal.duration;
  P = Object.fromEntries(goal.players.map(p => [p.id, p]));
  GOAL_T = goal.goal ? goal.goal.t : 1e9;
  GOAL_PT = goal.goal ? goal.goal.target : GOAL_PT;
  style = goal.style || 'board';
}
const pos = (id, t) => track(P[id].keys, t);
const teamOf = p => G.teams[p.team];

// A point spec: {x,y} | {p:'id', t?, off?:[dx,dy]} | {ball:t}
function pt(spec, tNow) {
  if (spec.p) { const q = pos(spec.p, spec.t ?? tNow); const o = spec.off || [0, 0]; return { x: q.x + o[0], y: q.y + o[1], h: spec.h || 0 }; }
  if (spec.ball != null) return ball(spec.ball);
  return { x: spec.x, y: spec.y, h: spec.h || 0 };
}

// Ball segments, in time order:
//  {hold:'id', from, to, off:[dx,dy]}                    ball at a player's feet
//  {move:{from:spec,to:spec,via?:{x,y}}, from, to, h:[h0,peak,h1], ease}  ball in flight
function ball(t) {
  const segs = G.ball;
  let s = segs.find(s => t >= s.from && t < s.to);
  if (!s) s = t < segs[0].from ? segs[0] : segs[segs.length - 1];
  const tc = clamp(t, s.from, s.to);
  if (s.hold) { const o = s.off || [.6, 0]; const q = pos(s.hold, tc); return { x: q.x + o[0], y: q.y + o[1], h: 0 }; }
  const m = s.move, u = (EASES[s.ease] || (x => x))(prog(tc, s.from, s.to));
  const a = pt(m.from, s.from), b = pt(m.to, s.to);
  const h = s.h || [0, 0, 0];
  const height = lerp(h[0], h[2], u) + Math.sin(u * Math.PI) * h[1];
  if (m.via) {
    return { x: (1 - u) ** 2 * a.x + 2 * (1 - u) * u * m.via.x + u * u * b.x, y: (1 - u) ** 2 * a.y + 2 * (1 - u) * u * m.via.y + u * u * b.y, h: height };
  }
  return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), h: height };
}

// ---------- canvas / camera ----------
let canvas, ctx, W, H, mode = 'landscape', S = 1, camNow, style = 'board';
function setCanvas(c) { canvas = c; ctx = c.getContext('2d'); }
function setMode(m) {
  mode = m;
  if (m === 'vertical') { canvas.width = 1080; canvas.height = 1920; } else { canvas.width = 1920; canvas.height = 1080; }
  W = canvas.width; H = canvas.height; S = Math.min(W, H) / 1080;
}
function camera(t) {
  const [cx, cy, z] = stepTrack(G.camera, t);
  camNow = { cx, cy, z: z * S * (mode === 'vertical' ? (G.verticalZoom || 1.2) : 1) };
}
function worldMatrix() {
  const { cx, cy, z } = camNow;
  if (mode === 'vertical') return [0, -z, z, 0, W / 2 - z * cy, H * .44 + z * cx];
  return [z, 0, 0, z, W / 2 - z * cx, H * .41 - z * cy];
}
function toScreen(x, y) { const m = worldMatrix(); return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }; }
const lift = h => h * camNow.z * .55;
const zk = (base, lo, hi) => clamp(camNow.z / (base * S), lo, hi);

// ---------- pitch ----------
function drawPitch() {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0f3b22'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(...worldMatrix());
  const sw = 105 / 18;
  for (let i = -6; i < 24; i++) { ctx.fillStyle = i % 2 ? '#1f6b3a' : '#237541'; ctx.fillRect(i * sw, -20, sw + .02, PITCH.W + 40); }
  ctx.strokeStyle = 'rgba(255,255,255,.88)'; ctx.lineWidth = .16; ctx.lineJoin = 'round';
  ctx.strokeRect(0, 0, PITCH.L, PITCH.W);
  ctx.beginPath(); ctx.moveTo(52.5, 0); ctx.lineTo(52.5, 68); ctx.stroke();
  ctx.beginPath(); ctx.arc(52.5, 34, 9.15, 0, 7); ctx.stroke();
  ctx.fillStyle = '#fff';
  for (const side of [0, 1]) {
    const gx = side ? 105 : 0, d = side ? -1 : 1;
    ctx.strokeRect(Math.min(gx, gx + d * 16.5), 13.84, 16.5, 40.32);
    ctx.strokeRect(Math.min(gx, gx + d * 5.5), 24.84, 5.5, 18.32);
    ctx.beginPath(); ctx.arc(gx + d * 11, 34, .22, 0, 7); ctx.fill();
    ctx.beginPath();
    if (side) ctx.arc(94, 34, 9.15, Math.PI - .93, Math.PI + .93); else ctx.arc(11, 34, 9.15, -.93, .93);
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(52.5, 34, .25, 0, 7); ctx.fill();
  ctx.restore();
}
function drawGoalFrame(t) {
  const shake = t > GOAL_T ? Math.sin((t - GOAL_T) * 18) * Math.exp(-(t - GOAL_T) * 2.2) + .5 * Math.exp(-(t - GOAL_T) * 1.2) : 0;
  ctx.save(); ctx.setTransform(...worldMatrix());
  const x0 = 105, y0 = 30.34, y1 = 37.66, depth = 2;
  const bul = y => shake * Math.exp(-((y - GOAL_PT.y) ** 2) / 3) * .9;
  ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(x0, y0, depth, y1 - y0);
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = .05;
  for (let y = y0; y <= y1 + .01; y += .45) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + depth + bul(y), y); ctx.stroke(); }
  for (let x = x0; x <= x0 + depth + .01; x += .45) {
    ctx.beginPath(); ctx.moveTo(x, y0);
    for (let y = y0; y <= y1; y += .3) ctx.lineTo(x + bul(y) * ((x - x0) / depth), y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = .22;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + depth, y0); ctx.lineTo(x0 + depth, y1); ctx.lineTo(x0, y1); ctx.stroke();
  ctx.restore();
}

// ---------- primitives ----------
function arrow(points, color, p01, dashed, width = 5) {
  if (p01 <= 0) return;
  const pts = points.map(p => toScreen(p.x, p.y));
  let total = 0; const segs = [];
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); segs.push(l); total += l; }
  if (!total) return;
  const target = total * p01;
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width * S; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([14 * S, 12 * S]);
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 8 * S;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  let acc = 0, end = pts[0], dir = { x: 1, y: 0 };
  for (let i = 1; i < pts.length; i++) {
    const l = segs[i - 1];
    dir = { x: pts[i].x - pts[i - 1].x, y: pts[i].y - pts[i - 1].y };
    if (acc + l >= target) { const u = (target - acc) / l; end = { x: lerp(pts[i - 1].x, pts[i].x, u), y: lerp(pts[i - 1].y, pts[i].y, u) }; ctx.lineTo(end.x, end.y); break; }
    ctx.lineTo(pts[i].x, pts[i].y); acc += l; end = pts[i];
  }
  ctx.stroke(); ctx.setLineDash([]);
  const a = Math.atan2(dir.y, dir.x), hs = 18 * S;
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(end.x + Math.cos(a) * hs * .4, end.y + Math.sin(a) * hs * .4);
  ctx.lineTo(end.x - Math.cos(a - .5) * hs, end.y - Math.sin(a - .5) * hs);
  ctx.lineTo(end.x - Math.cos(a + .5) * hs, end.y - Math.sin(a + .5) * hs);
  ctx.closePath(); ctx.fill(); ctx.restore();
}
const sample = (fn, a, b, n = 24) => Array.from({ length: n + 1 }, (_, i) => fn(lerp(a, b, i / n)));
function pill(text, x, y, bg, fg, size, weight = 800) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.direction = 'rtl';
  const w = ctx.measureText(text).width + size * 1.1, h = size * 1.55;
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + size * .06);
}

// ---------- players & ball ----------
function drawPlayer(p, t, focusId) {
  const q = pos(p.id, t), s = toScreen(q.x, q.y), team = teamOf(p);
  const named = !!p.name;
  const r = (named ? 17 : 14) * S * zk(26, .85, 1.35);
  const c1 = p.gk ? (team.gk || '#f2e35b') : team.color, c2 = p.gk ? (team.gkDark || '#a79a1c') : team.dark;
  ctx.save(); ctx.globalAlpha = named ? 1 : .78;
  const back = pos(p.id, t - .45), bs = toScreen(back.x, back.y);
  if (Math.hypot(s.x - bs.x, s.y - bs.y) > 6 * S) {
    const g = ctx.createLinearGradient(bs.x, bs.y, s.x, s.y);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, team.trail || 'rgba(255,255,255,.4)');
    ctx.strokeStyle = g; ctx.lineWidth = r * 1.1; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bs.x, bs.y); ctx.lineTo(s.x, s.y); ctx.stroke();
  }
  if (p.id === focusId) {
    const ph = (t * 1.4) % 1;
    ctx.strokeStyle = `rgba(255,210,90,${.9 * (1 - ph)})`; ctx.lineWidth = 3 * S;
    ctx.beginPath(); ctx.arc(s.x, s.y, r * (1.3 + ph * 1.1), 0, 7); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3.5 * S; ctx.beginPath(); ctx.arc(s.x, s.y, r * 1.28, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(s.x + r * .18, s.y + r * .3, r * 1.02, r * .92, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(s.x - r * .35, s.y - r * .4, r * .1, s.x, s.y, r);
  g.addColorStop(0, '#fff'); g.addColorStop(.18, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2.6 * S; ctx.stroke();
  ctx.restore();
  // labels: attackers above, defenders below, unless "lab" says otherwise (-1 above, 1 below)
  if (named) pill(p.name, s.x, s.y + (p.lab || (p.team === G.attacking ? -1 : 1)) * (r + 20 * S), 'rgba(8,20,14,.78)', '#fff', 20 * S);
}
function drawBall(t) {
  const b = ball(t), s = toScreen(b.x, b.y), L = lift(b.h);
  const r = 7.5 * S * (1 + b.h * .09) * zk(26, .9, 1.4);
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${.4 - Math.min(.25, b.h * .04)})`;
  ctx.beginPath(); ctx.ellipse(s.x + L * .25, s.y + 2 * S, r * (1 + b.h * .05), r * .6, 0, 0, 7); ctx.fill();
  const prev = ball(t - .12), ps = toScreen(prev.x, prev.y), pL = lift(prev.h);
  if (Math.hypot(ps.x - s.x, ps.y - pL - (s.y - L)) > 8 * S) {
    const g = ctx.createLinearGradient(ps.x, ps.y - pL, s.x, s.y - L);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.75)');
    ctx.strokeStyle = g; ctx.lineWidth = r * 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ps.x, ps.y - pL); ctx.lineTo(s.x, s.y - L); ctx.stroke();
  }
  const g = ctx.createRadialGradient(s.x - r * .3, s.y - L - r * .35, r * .1, s.x, s.y - L, r);
  g.addColorStop(0, '#fff'); g.addColorStop(1, '#cfd6dc');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y - L, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = 1.6 * S; ctx.stroke();
  ctx.restore();
}

// ---------- annotations ----------
const STYLE = {
  pass: { color: 'rgba(255,255,255,.95)', dashed: true, w: 4.5 },
  run: { color: null, dashed: true, w: 5 },          // team colour
  carry: { color: 'rgba(255,150,150,.95)', dashed: true, w: 4 },
  cross: { color: GOLD, dashed: false, w: 4 },
  flight: { color: 'rgba(255,210,90,.9)', dashed: true, w: 4 },
  shot: { color: GOLD, dashed: false, w: 6, glow: true },
};
function annPoints(a) {
  if (a.track) return sample(u => pos(a.track, u), a.span[0], a.span[1]);
  if (a.ballPath) return sample(u => ball(u), a.ballPath[0], a.ballPath[1], 30);
  return a.points.map(s => pt(s, a.show[0]));
}
function drawAnnotation(a, t) {
  const al = fadeWin(t, a.show[0], a.show[1], a.fade ?? .35);
  if (al <= 0) return;
  ctx.save(); ctx.globalAlpha = al;
  if (a.type === 'arrow') {
    const st = STYLE[a.style || 'pass'];
    const color = a.color || st.color || (a.track ? G.teams[P[a.track].team].color : '#fff');
    if (st.glow) { ctx.shadowColor = GOLD; ctx.shadowBlur = 20 * S; }
    const dr = a.draw || [a.show[0], a.show[0] + .8];
    arrow(annPoints(a), color, (a.style === 'shot' ? easeOut : ease)(prog(t, dr[0], dr[1])), st.dashed, st.w);
  } else if (a.type === 'zone') {
    const ps = a.between.map(id => pos(id, t)), o = a.off || [0, 0];
    const c = toScreen(ps.reduce((s, p) => s + p.x, 0) / ps.length + o[0], ps.reduce((s, p) => s + p.y, 0) / ps.length + o[1]);
    const rr = camNow.z * (a.radius || 3.2);
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, rr);
    g.addColorStop(0, 'rgba(255,210,90,.38)'); g.addColorStop(1, 'rgba(255,210,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, rr, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,90,.85)'; ctx.setLineDash([8 * S, 8 * S]); ctx.lineWidth = 2.5 * S;
    ctx.beginPath(); ctx.arc(c.x, c.y, rr * .62, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    if (a.label) pill(a.label, c.x, c.y + rr * .62 + 18 * S, GOLD, '#1a1300', 19 * S);
  } else if (a.type === 'flash') {
    const s = toScreen(a.at.x, a.at.y), fa = prog(t, a.show[0], a.show[0] + .75);
    if (fa < 1) {
      ctx.save(); ctx.globalAlpha = al * (1 - fa); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * S;
      for (let i = 0; i < 8; i++) {
        const an = i * Math.PI / 4, r0 = (14 + fa * 30) * S, r1 = (24 + fa * 48) * S;
        ctx.beginPath(); ctx.moveTo(s.x + Math.cos(an) * r0, s.y + Math.sin(an) * r0); ctx.lineTo(s.x + Math.cos(an) * r1, s.y + Math.sin(an) * r1); ctx.stroke();
      }
      ctx.restore();
    }
    const lo = a.labelOff || [120, 10];
    if (a.label) pill(a.label, s.x + lo[0] * S, s.y + lo[1] * S, '#fff', '#0d2a1a', 19 * S);
  } else if (a.type === 'spin') {
    const q = pos(a.player, t), s = toScreen(q.x, q.y);
    const spin = ease(prog(t, a.spin[0], a.spin[1])) * Math.PI * 1.6;
    const rad = 40 * S * zk(30, .9, 1.5);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 5 * S; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(s.x, s.y, rad, -Math.PI / 2, -Math.PI / 2 + spin); ctx.stroke();
    const ea = -Math.PI / 2 + spin, ex = s.x + Math.cos(ea) * rad, ey = s.y + Math.sin(ea) * rad, ta = ea + Math.PI / 2;
    ctx.fillStyle = GOLD; ctx.beginPath();
    ctx.moveTo(ex + Math.cos(ta) * 12 * S, ey + Math.sin(ta) * 12 * S);
    ctx.lineTo(ex + Math.cos(ea) * 9 * S, ey + Math.sin(ea) * 9 * S);
    ctx.lineTo(ex - Math.cos(ea) * 9 * S, ey - Math.sin(ea) * 9 * S); ctx.fill();
    if (a.label) pill(a.label, s.x, s.y - rad - 58 * S, GOLD, '#1a1300', 22 * S);
  } else if (a.type === 'tag') {
    // default: opposite side to the player's name label, so the two never overlap
    const pl = P[a.player], side = pl.name ? -(pl.lab || (pl.team === G.attacking ? -1 : 1)) : -1;
    const q = pos(a.player, t), s = toScreen(q.x, q.y), o = a.off || [0, side * 55];
    pill(a.label, s.x + o[0] * S, s.y + o[1] * S, a.bg || 'rgba(255,255,255,.95)', a.fg || '#0b1a12', 18 * S);
  }
  ctx.restore();
}

// ---------- overlays ----------
function vignette(k) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.max(W, H) * .75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${k})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
}
function wrapLines(text, maxW) {
  const words = text.split(' '), lines = []; let cur = '';
  for (const w of words) { const test = cur ? cur + ' ' + w : w; if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test; }
  if (cur) lines.push(cur); return lines;
}
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const stepNum = i => String(i + 1).replace(/\d/g, d => AR_DIGITS[d]);
function drawCaption(t) {
  const i = G.steps.findIndex(s => t >= s.a - .01 && t < s.b);
  if (i < 0) return;
  const st = G.steps[i];
  const a = fadeWin(t, st.a, st.b, .3), slide = (1 - easeOut(prog(t, st.a, st.a + .45))) * 26 * S;
  const fs = (mode === 'vertical' ? 46 : 44) * S;
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = `800 ${fs}px ${FONT}`; ctx.direction = 'rtl';
  const lines = wrapLines(st.text, mode === 'vertical' ? W - 220 * S : W * .62);
  const lh = fs * 1.45, tw = Math.max(...lines.map(l => ctx.measureText(l).width));
  const badge = fs * 1.5, padX = fs * .8, padY = fs * .55;
  const boxW = tw + badge + padX * 3, boxH = lines.length * lh + padY * 2;
  const bx = W / 2 - boxW / 2, by = (mode === 'vertical' ? H - 330 * S : H - 70 * S) - boxH + slide;
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 30 * S; ctx.shadowOffsetY = 8 * S;
  ctx.fillStyle = 'rgba(8,18,13,.86)'; ctx.beginPath(); ctx.roundRect(bx, by, boxW, boxH, 22 * S); ctx.fill();
  ctx.shadowColor = 'transparent';
  const bcx = bx + boxW - padX - badge / 2, bcy = by + boxH / 2;
  ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(bcx, bcy, badge / 2, 0, 7); ctx.fill();
  ctx.fillStyle = '#1a1300'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${fs * .8}px ${FONT}`; ctx.fillText(stepNum(i), bcx, bcy + fs * .06);
  ctx.font = `800 ${fs}px ${FONT}`; ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
  const tx = bcx - badge / 2 - padX * .8;
  lines.forEach((l, k) => ctx.fillText(l, tx, by + padY + lh * (k + .5) + fs * .05));
  ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(bx + 22 * S, by + boxH - 5 * S, boxW - 44 * S, 3 * S);
  const pw = (boxW - 44 * S) * prog(t, st.a, st.b);
  ctx.fillStyle = GOLD; ctx.fillRect(bx + boxW - 22 * S - pw, by + boxH - 5 * S, pw, 3 * S);
  ctx.restore();
}
function drawScoreboard(t) {
  const sb = G.scoreboard; if (!sb) return;
  const a = Math.min(prog(t, G.intro.end - .6, G.intro.end), 1 - prog(t, G.outro.start - .4, G.outro.start + .1));
  if (a <= 0) return;
  const scored = t >= GOAL_T + .1, fs = 26 * S;
  ctx.save(); ctx.globalAlpha = a; ctx.font = `800 ${fs}px ${FONT}`; ctx.direction = 'rtl';
  const home = G.teams[sb.home], away = G.teams[sb.away];
  const parts = [
    { txt: home.short || home.name, bg: home.color, fg: home.ink || '#fff' },
    { txt: scored ? sb.after : sb.before, bg: '#fff', fg: '#0b1a12', pop: scored },
    { txt: away.short || away.name, bg: away.color, fg: away.ink || '#fff' },
    { txt: sb.minute, bg: 'rgba(8,18,13,.85)', fg: GOLD },
  ];
  const ws = parts.map(p => ctx.measureText(p.txt).width + fs * 1.1), total = ws.reduce((s, w) => s + w, 0), hgt = fs * 1.7;
  const y = mode === 'vertical' ? 110 * S : 64 * S;
  let cx = mode === 'vertical' ? W / 2 + total / 2 : W - 60 * S;
  ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 16 * S;
  parts.forEach((p, i) => {
    const w = ws[i], left = cx - w;
    const sc = p.pop ? 1 + .25 * Math.max(0, 1 - prog(t, GOAL_T + .1, GOAL_T + .7)) : 1;
    ctx.save(); ctx.translate(left + w / 2, y); ctx.scale(sc, sc);
    ctx.fillStyle = p.bg; ctx.beginPath();
    const rl = i === parts.length - 1 ? hgt / 2 : 0, rr = i === 0 ? hgt / 2 : 0;
    ctx.roundRect(-w / 2, -hgt / 2, w, hgt, [rl, rr, rr, rl]); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.fillStyle = p.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(p.txt, 0, fs * .06); ctx.restore();
    cx = left;
  });
  ctx.restore();
}
function drawSlowMo(t) {
  const sm = G.slowmo; if (!sm) return;
  const a = fadeWin(t, sm[0], sm[1], .3); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  pill(G.slowmoLabel || 'إبطاء الحركة', mode === 'vertical' ? W / 2 : 170 * S, mode === 'vertical' ? 180 * S : 64 * S, 'rgba(255,255,255,.92)', '#0b1a12', 22 * S);
  ctx.restore();
}
function drawCelebration(t) {
  if (!G.goal) return;
  const t0 = GOAL_T + .05, u = prog(t, t0, t0 + 3.4);
  if (u <= 0 || u >= 1) return;
  const g = (style === 'cinema' ? proj(GOAL_PT.x, GOAL_PT.y, GOAL_PT.h ?? 2) : null) || toScreen(GOAL_PT.x, GOAL_PT.y), att = G.teams[G.attacking];
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const fl = Math.max(0, 1 - u * 6);
  if (fl > 0) { ctx.fillStyle = `rgba(255,255,255,${fl * .55})`; ctx.fillRect(0, 0, W, H); }
  for (let k = 0; k < 3; k++) {
    const v = clamp(u * 2.2 - k * .18); if (v <= 0 || v >= 1) continue;
    ctx.strokeStyle = `rgba(255,210,90,${(1 - v) * .9})`; ctx.lineWidth = 6 * S * (1 - v);
    ctx.beginPath(); ctx.arc(g.x, g.y, v * 420 * S, 0, 7); ctx.stroke();
  }
  const tt = u * 3.4;
  for (let i = 0; i < 90; i++) {
    const ang = rand(i) * Math.PI * 2, spd = (300 + rand(i + 9) * 700) * S;
    const px = g.x + Math.cos(ang) * spd * tt * .55, py = g.y + Math.sin(ang) * spd * tt * .55 + 260 * S * tt * tt * .5;
    ctx.globalAlpha = clamp(1.2 - u * 1.3);
    ctx.fillStyle = [GOLD, '#fff', att.color, att.trail || '#fff'][i % 4];
    ctx.save(); ctx.translate(px, py); ctx.rotate(tt * (4 + rand(i + 3) * 6)); ctx.fillRect(-5 * S, -2.5 * S, 10 * S, 5 * S); ctx.restore();
  }
  ctx.globalAlpha = 1;
  const tw = prog(t, t0 + .1, t0 + .6), out = prog(t, t0 + 2.6, t0 + 3.3);
  if (tw > 0 && out < 1) {
    const sc = easeOutBack(tw) * (1 - out * .2), word = G.goal.word || 'هدف!';
    ctx.globalAlpha = 1 - out;
    ctx.translate(W / 2, mode === 'vertical' ? H * .62 : H * .2); ctx.scale(sc, sc);
    ctx.font = `900 ${190 * S}px ${FONT}`; ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 14 * S; ctx.strokeStyle = 'rgba(8,18,13,.9)'; ctx.lineJoin = 'round'; ctx.strokeText(word, 0, 0);
    const grd = ctx.createLinearGradient(0, -90 * S, 0, 90 * S); grd.addColorStop(0, '#fff6d0'); grd.addColorStop(1, GOLD);
    ctx.fillStyle = grd; ctx.fillText(word, 0, 0);
  }
  ctx.restore();
}
function card(t, a, b, build) {
  const al = fadeWin(t, a, b, .5); if (al <= 0) return;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = al;
  ctx.fillStyle = 'rgba(5,14,9,.84)'; ctx.fillRect(0, 0, W, H);
  ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  build(); ctx.restore();
}
function drawIntro(t) {
  const it = G.intro;
  card(t, -1, it.end, () => {
    const u = easeOut(prog(t, 0, .9)), v = mode === 'vertical', cy = H * (v ? .42 : .45), d = (1 - u) * 30 * S;
    ctx.fillStyle = GOLD; ctx.font = `800 ${30 * S}px ${FONT}`; ctx.fillText(it.kicker, W / 2, cy - 150 * S - d * .7);
    ctx.fillStyle = '#fff'; ctx.font = `900 ${(v ? 96 : 104) * S}px ${FONT}`; ctx.fillText(it.title, W / 2, cy - 50 * S + d);
    ctx.font = `700 ${40 * S}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(it.line1, W / 2, cy + 50 * S + d);
    ctx.font = `700 ${30 * S}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillText(it.line2, W / 2, cy + 115 * S + d);
    const lw = 220 * S * easeOut(prog(t, .3, 1.2)); ctx.fillStyle = GOLD; ctx.fillRect(W / 2 - lw / 2, cy + 165 * S, lw, 5 * S);
  });
}
function drawOutro(t) {
  const o = G.outro, t0 = o.start;
  card(t, t0, DURATION + 1, () => {
    const u = easeOut(prog(t, t0, t0 + 1)), v = mode === 'vertical', cy = H * (v ? .4 : .42);
    ctx.fillStyle = GOLD; ctx.font = `800 ${32 * S}px ${FONT}`; ctx.fillText(o.kicker, W / 2, cy - 170 * S);
    ctx.fillStyle = '#fff'; ctx.font = `900 ${(v ? 64 : 72) * S}px ${FONT}`; ctx.fillText(o.headline, W / 2, cy - 80 * S + (1 - u) * 20 * S);
    const chain = o.chain || [], fsz = (v ? 38 : 40) * S, gap = (v ? 70 : 90) * S;
    ctx.font = `800 ${fsz}px ${FONT}`;
    const ws = chain.map(c => ctx.measureText(c).width + 56 * S), total = ws.reduce((s, w) => s + w, 0) + gap * Math.max(0, chain.length - 1);
    let x = W / 2 + total / 2;
    const att = G.teams[G.attacking];
    chain.forEach((c, i) => {
      const k = easeOut(prog(t, t0 + .4 + i * .35, t0 + .9 + i * .35)), w = ws[i], last = i === chain.length - 1;
      ctx.globalAlpha = k;
      ctx.fillStyle = last ? GOLD : att.color;
      ctx.beginPath(); ctx.roundRect(x - w, cy - 24 * S + (1 - k) * 20 * S, w, 68 * S, 34 * S); ctx.fill();
      ctx.fillStyle = last ? '#1a1300' : (att.ink || '#fff'); ctx.fillText(c, x - w / 2, cy + 12 * S + (1 - k) * 20 * S);
      if (!last) {
        const ax = x - w - gap / 2, ay = cy + 10 * S, as = 14 * S;
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath();
        ctx.moveTo(ax - as, ay); ctx.lineTo(ax + as * .6, ay - as); ctx.lineTo(ax + as * .6, ay + as); ctx.closePath(); ctx.fill();
      }
      x -= w + gap;
    });
    ctx.globalAlpha = easeOut(prog(t, t0 + 1.6, t0 + 2.4));
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `700 ${(v ? 32 : 34) * S}px ${FONT}`;
    (o.note ? wrapLines(o.note, v ? W - 140 * S : W * .8) : []).forEach((l, i) => ctx.fillText(l, W / 2, cy + 120 * S + i * 50 * S));
    ctx.globalAlpha = easeOut(prog(t, t0 + 2.2, t0 + 3));
    ctx.fillStyle = '#fff'; ctx.font = `900 ${40 * S}px ${FONT}`; ctx.fillText(o.brand || '', W / 2, H - (v ? 260 : 120) * S);
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `600 ${22 * S}px ${FONT}`; ctx.fillText(o.disclaimer || '', W / 2, H - (v ? 205 : 70) * S);
  });
}

/*CINEMA*/

function renderAt(t) {
  t = clamp(t, 0, DURATION);
  camera(t);
  if (style === 'cinema') {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    renderCinema(t);
    vignette(.45 + (G.slowmo ? .2 * fadeWin(t, G.slowmo[0], G.slowmo[1], .3) : 0));
    drawScoreboard(t); drawSlowMo(t); drawCaption(t); drawCelebration(t); drawIntro(t); drawOutro(t);
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawPitch();
  drawGoalFrame(t);
  for (const a of G.annotations) if (a.type === 'zone') drawAnnotation(a, t);
  for (const a of G.annotations) if (a.type !== 'zone') drawAnnotation(a, t);
  const st = G.steps.find(s => t >= s.a && t < s.b);
  [...G.players].sort((a, b) => (!!a.name) - (!!b.name)).forEach(p => drawPlayer(p, t, st && st.focus));
  drawBall(t);
  vignette(.35 + (G.slowmo ? .25 * fadeWin(t, G.slowmo[0], G.slowmo[1], .3) : 0));
  drawScoreboard(t); drawSlowMo(t); drawCaption(t); drawCelebration(t); drawIntro(t); drawOutro(t);
}

window.Board = {
  load, setCanvas, setMode, renderAt, stepNum, setStyle(s) { style = s; }, get style() { return style; },
  get DURATION() { return DURATION; }, get steps() { return G.steps; }, get goal() { return G; }, get mode() { return mode; },
};
})();
