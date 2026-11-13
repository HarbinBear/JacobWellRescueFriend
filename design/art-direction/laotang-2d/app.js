import { ACTIONS, createMotion, updateMotion, getPose, resetMotion } from './motion.js';
import { drawCharacter } from './character.js';
import { createTowels, resetTowels, updateTowels, drawTowels } from './towel.js';

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
const motion = createMotion();
const towels = createTowels();
const ui = { mode: 'tour', action: ACTIONS[0].id, view: 'close', paused: matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 1, current: true, skeleton: false, actionTime: 0, time: 0, width: 1, height: 1, scale: 1, pointer: null, position: { x: 0, y: 0 }, frame: 0 };
const keys = new Set();
const bubbles = [];
let bubbleClock = 0;
let previousTime = 0;
let lastCaption = '';
let lastPose = null;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const actionFor = id => ACTIONS.find(action => action.id === id) || ACTIONS[0];
const fract = x => x - Math.floor(x);
const seed = n => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);

for (const [index, action] of ACTIONS.entries()) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'action-button';
  button.dataset.action = action.id;
  button.setAttribute('aria-pressed', action.id === ui.action ? 'true' : 'false');
  button.setAttribute('aria-label', `观察${action.label}动作`);
  const number = document.createElement('span'); number.className = 'action-number'; number.textContent = String(index + 1).padStart(2, '0'); number.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span'); name.className = 'action-name'; name.textContent = action.label;
  button.append(number, name);
  button.addEventListener('click', () => selectAction(action.id));
  $('actions').append(button);
}

function announce(text) { $('announcement').textContent = text; }
function clearInput() { keys.clear(); ui.pointer = null; canvas.classList.toggle('free', ui.mode === 'free'); }
function setPaused(value) {
  ui.paused = !!value;
  $('pause-label').textContent = ui.paused ? '播放' : '暂停';
  $('pause-symbol').textContent = ui.paused ? '▷' : 'Ⅱ';
  $('pause-button').setAttribute('aria-label', ui.paused ? '播放动画' : '暂停动画');
  $('pause-button').setAttribute('aria-pressed', String(ui.paused));
  return ui.paused;
}
function setSpeed(value) {
  ui.speed = clamp(Number(value) || 1, .1, 2);
  $('speed-button').setAttribute('aria-pressed', String(ui.speed !== 1));
  return ui.speed;
}
function setView(value) {
  if (value === 'near') value = 'close';
  if (!['close', 'game', 'studio'].includes(value)) return ui.view;
  ui.view = value;
  resetTowels(towels);
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === value)));
  bubbles.length = 0;
  return ui.view;
}
function selectAction(id) {
  if (!ACTIONS.some(action => action.id === id)) return false;
  ui.mode = 'single'; ui.action = id; ui.actionTime = 0;
  motion.actionTime = 0;
  clearInput(); setPaused(false); refreshControls();
  announce(`观察${actionFor(id).label}动作`);
  return true;
}
function setMode(mode) {
  if (mode === 'auto') mode = 'tour';
  if (!['tour', 'single', 'free'].includes(mode)) return ui.mode;
  ui.mode = mode; ui.actionTime = 0; motion.actionTime = 0; clearInput();
  if (mode === 'free') { motion.x = 0; motion.y = 0; ui.position.x = 0; ui.position.y = 0; $('touch-hint').hidden = false; }
  else $('touch-hint').hidden = true;
  setPaused(false); refreshControls();
  return ui.mode;
}
function reset() {
  resetMotion(motion); ui.actionTime = 0; ui.time = 0; bubbles.length = 0; bubbleClock = 0;
  resetTowels(towels);
  ui.position.x = 0; ui.position.y = 0; clearInput();
  if (ui.mode === 'tour') ui.action = ACTIONS[0].id;
  refreshControls();
}
function refreshControls() {
  $('tour-button').setAttribute('aria-pressed', String(ui.mode === 'tour'));
  $('free-button').setAttribute('aria-pressed', String(ui.mode === 'free'));
  document.querySelectorAll('[data-action]').forEach(button => button.setAttribute('aria-pressed', String(ui.mode !== 'free' && button.dataset.action === ui.action)));
  canvas.classList.toggle('free', ui.mode === 'free');
  $('touch-hint').hidden = ui.mode !== 'free' || !!ui.pointer;
  updateCaption();
}
function updateCaption() {
  const active = ui.mode === 'free' ? actionFor(lastPose?.action) : actionFor(ui.action);
  const captionKey = ui.mode + ':' + active.id;
  if (captionKey === lastCaption) return;
  lastCaption = captionKey;
  $('action-title').textContent = ui.mode === 'free' ? '自由游动' : active.label;
  $('action-description').textContent = ui.mode === 'free' ? '松手后，让惯性带着他滑行。' : active.description;
  $('action-index').textContent = ui.mode === 'free' ? '↗' : String(ACTIONS.indexOf(active) + 1).padStart(2, '0');
  $('scene-hint').textContent = ui.mode === 'tour' ? '动作巡演中 · 可随时选一个动作' : ui.mode === 'free' ? 'WASD / 方向键 · 按住画面拖动' : '原地观察 · 身体与衣物的动作';
}

$('tour-button').addEventListener('click', () => setMode('tour'));
$('free-button').addEventListener('click', () => { setMode('free'); canvas.focus({ preventScroll: true }); });
$('pause-button').addEventListener('click', () => setPaused(!ui.paused));
$('speed-button').addEventListener('click', () => setSpeed(ui.speed === 1 ? .5 : 1));
$('reset-button').addEventListener('click', reset);
$('settings-button').addEventListener('click', () => { const expanded = $('settings').hidden; $('settings').hidden = !expanded; $('settings-button').setAttribute('aria-expanded', String(expanded)); });
$('current-toggle').addEventListener('change', event => { ui.current = event.target.checked; });
$('skeleton-toggle').addEventListener('change', event => { ui.skeleton = event.target.checked; });
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));

const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', event => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
  if (event.code === 'Space' && event.target.tagName !== 'BUTTON') { event.preventDefault(); if (!event.repeat) setPaused(!ui.paused); return; }
  if (!movementKeys.has(event.code)) return;
  event.preventDefault();
  if (ui.mode !== 'free') setMode('free');
  keys.add(event.code);
  $('touch-hint').hidden = true;
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { previousTime = 0; if (document.hidden) clearInput(); });
function pointerPosition(event) { const bounds = canvas.getBoundingClientRect(); return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }; }
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  if (ui.mode !== 'free') setMode('free');
  ui.pointer = { ...pointerPosition(event), id: event.pointerId };
  canvas.setPointerCapture(event.pointerId); canvas.focus({ preventScroll: true }); $('touch-hint').hidden = true;
});
canvas.addEventListener('pointermove', event => { if (ui.pointer?.id === event.pointerId) Object.assign(ui.pointer, pointerPosition(event)); });
function releasePointer(event) { if (ui.pointer?.id === event.pointerId) ui.pointer = null; }
canvas.addEventListener('pointerup', releasePointer); canvas.addEventListener('pointercancel', releasePointer); canvas.addEventListener('lostpointercapture', releasePointer);

function resize() {
  const bounds = canvas.getBoundingClientRect();
  ui.width = Math.max(1, bounds.width); ui.height = Math.max(1, bounds.height);
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(ui.width * ratio); canvas.height = Math.round(ui.height * ratio);
  resetTowels(towels);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  $('keyboard-help').textContent = ui.width < 650 ? '自由游动：按住画面拖动 · 松手滑行' : '自由游动：WASD / 方向键 · Shift 发力 · 空格暂停';
}
new ResizeObserver(resize).observe(canvas);

function path(points, fill) {
  ctx.beginPath(); points.forEach((p, index) => index ? ctx.lineTo(p[0] * ui.width, p[1] * ui.height) : ctx.moveTo(p[0] * ui.width, p[1] * ui.height)); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function drawEnvironment(time) {
  const w = ui.width, h = ui.height;
  if (ui.view === 'studio') {
    ctx.fillStyle = '#29464a'; ctx.fillRect(0, 0, w, h);
    const light = ctx.createRadialGradient(w * .55, h * .48, 15, w * .55, h * .48, Math.max(w, h) * .7);
    light.addColorStop(0, '#5a747028'); light.addColorStop(1, '#102c3928'); ctx.fillStyle = light; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d5e6d410'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(w * .5, h * .27); ctx.lineTo(w * .5, h * .76); ctx.moveTo(w * .12, h * .53); ctx.lineTo(w * .88, h * .53); ctx.stroke();
    return;
  }
  const water = ctx.createLinearGradient(0, 0, w * .75, h);
  water.addColorStop(0, '#173d42'); water.addColorStop(.5, '#16383e'); water.addColorStop(1, '#081f2b'); ctx.fillStyle = water; ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w * .53, h * .41, 0, w * .53, h * .41, w * .65);
  glow.addColorStop(0, '#3d777350'); glow.addColorStop(.47, '#2c5b5c20'); glow.addColorStop(1, '#01121999'); ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  // Separate flat silhouettes create depth without changing the game's cave renderer.
  path([[.19,0],[.25,.07],[.29,.12],[.32,.34],[.34,.31],[.35,.13],[.42,.09],[.47,.11],[.49,.29],[.51,.32],[.53,.16],[.6,.13],[.63,.17],[.65,.43],[.67,.35],[.68,.12],[.76,.07],[.86,0]], '#1d4247');
  path([[.2,1],[.22,.83],[.25,.81],[.28,.67],[.31,.76],[.35,.83],[.4,.79],[.46,.9],[.55,.91],[.62,.77],[.67,.75],[.7,.62],[.74,.77],[.8,.82],[.82,1]], '#16383e');
  path([[0,0],[.16,0],[.21,.11],[.18,.17],[.16,.19],[.14,.31],[.125,.32],[.115,.44],[.1,.4],[.08,.13],[.05,.27],[.04,.51],[0,.66]], '#0d292f');
  path([[1,0],[.85,0],[.8,.11],[.82,.2],[.85,.22],[.84,.4],[.86,.44],[.885,.29],[.9,.24],[.91,.55],[.94,.6],[.95,.36],[1,.47]], '#0c262e');
  path([[0,.73],[.09,.77],[.12,.71],[.15,.79],[.18,.86],[.26,.88],[.3,.96],[.36,1],[0,1]], '#09242b');
  path([[1,.61],[.96,.65],[.93,.76],[.89,.83],[.83,.88],[.77,.94],[.73,1],[1,1]], '#081f29');
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 4; i++) {
    const shift = Math.sin(time * .1 + i) * .018;
    const ray = ctx.createLinearGradient(0, 0, w * .55, h);
    ray.addColorStop(0, 'rgba(125,174,152,.045)'); ray.addColorStop(1, 'rgba(125,174,152,0)');
    path([[.26 + i * .065,0],[.28 + i * .065,0],[.61 + i * .055 + shift,.95],[.51 + i * .06 + shift,.95]], ray);
  }
  ctx.restore();
  const vignette = ctx.createRadialGradient(w * .5, h * .48, h * .12, w * .5, h * .48, Math.max(w * .65, h * .85));
  vignette.addColorStop(0, '#00121b00'); vignette.addColorStop(1, '#00131bc0'); ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
}
function drawParticles(time, foreground = false) {
  if (ui.view === 'studio') return;
  const n = foreground ? 22 : 63;
  for (let i = 0; i < n; i++) {
    const k = i + (foreground ? 170 : 0), drift = ui.current ? -time * .004 : 0;
    const x = fract(seed(k + 1) + drift * (.4 + seed(k + 80))) * ui.width;
    const y = fract(seed(k + 201) - time * .002 * (.3 + seed(k + 340))) * ui.height;
    const alpha = (.1 + seed(k + 12) * .16) * (foreground ? .8 : 1);
    ctx.fillStyle = `rgba(155,194,180,${alpha})`; ctx.beginPath(); ctx.arc(x, y, (foreground ? 1.2 : .35) + seed(k + 69) * (foreground ? .8 : .65), 0, Math.PI * 2); ctx.fill();
  }
}
function localToScreen(point, pose, position, scale) {
  // 固定髋部附近的视觉中心，左右顺切时整个人不会额外横跳半个身位。
  const x = (point.x + 24) * (pose.flip ?? 1), y = point.y, a = pose.bodyAngle || 0;
  return { x: position.x + (x * Math.cos(a) - y * Math.sin(a)) * scale, y: position.y + (x * Math.sin(a) + y * Math.cos(a)) * scale };
}
function drawBeam(pose, position, scale) {
  if (ui.view === 'studio' || pose.action === 'reach' || pose.action === 'rescue') return;
  const hand = localToScreen(pose.nearHand || pose.head, pose, position, scale);
  const direction = (pose.bodyAngle || 0) + ((pose.flip ?? 1) < 0 ? Math.PI : 0);
  ctx.save(); ctx.translate(hand.x, hand.y); ctx.rotate(direction);
  const reach = Math.min(ui.width * .38, 360), beam = ctx.createLinearGradient(0, 0, reach, 0);
  beam.addColorStop(0, '#d5dfb220'); beam.addColorStop(.3, '#b4d2ab0c'); beam.addColorStop(1, '#a1ceab00'); ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(2, -2); ctx.lineTo(reach, -reach * .23); ctx.quadraticCurveTo(reach * 1.1, 0, reach, reach * .23); ctx.lineTo(2, 2); ctx.closePath(); ctx.fill(); ctx.restore();
}
function drawInteractionTarget(pose, position, scale) {
  if (pose.action !== 'rescue') return;
  // 拉环只解释双手的接触与回拉时序，不模拟正式玩法中的救援对象。
  const center = localToScreen({ x: 74 - (pose.grip || 0) * 10, y: -4 }, pose, position, scale);
  ctx.save(); ctx.translate(center.x, center.y); ctx.rotate(pose.bodyAngle || 0);
  ctx.globalAlpha = .2 + (pose.reach || 0) * .6;
  ctx.strokeStyle = '#c5b67a'; ctx.lineWidth = Math.max(1, scale * 1.4);
  ctx.beginPath(); ctx.ellipse(0, 0, scale * 8, scale * 24, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
function updateBubbles(dt, pose, position, scale) {
  bubbleClock += dt;
  if (bubbleClock > .58 && pose.head) {
    bubbleClock %= .58;
    const mouth = localToScreen({ x: pose.head.x + 9, y: pose.head.y + 4 }, pose, position, scale);
    const i = ui.frame;
    bubbles.push({ x: mouth.x, y: mouth.y, age: 0, r: Math.max(.65, Math.min(1.7, scale * .8)), phase: seed(i) * Math.PI * 2, life: 3.1 + seed(i + 11) });
    if (bubbles.length > 32) bubbles.shift();
  }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const bubble = bubbles[i]; bubble.age += dt; bubble.y -= dt * (16 + bubble.r * 6); bubble.x += dt * ((ui.current ? -4 : 0) + Math.sin(bubble.age * 3 + bubble.phase) * 4);
    if (bubble.age > bubble.life) bubbles.splice(i, 1);
  }
}
function drawBubbles() {
  for (const bubble of bubbles) {
    ctx.strokeStyle = `rgba(190,217,208,${.35 * Math.min(1, bubble.age * 5) * (1 - bubble.age / bubble.life)})`;
    ctx.lineWidth = .65; ctx.beginPath(); ctx.arc(bubble.x, bubble.y, bubble.r * (1 + bubble.age * .1), 0, Math.PI * 2); ctx.stroke();
  }
}
function drawPointer() {
  if (!ui.pointer || ui.mode !== 'free') return;
  ctx.save(); ctx.strokeStyle = '#d8d0a16b'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(ui.pointer.x, ui.pointer.y, 12, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(ui.pointer.x, ui.pointer.y, 3, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
}

function frame(timestamp) {
  const elapsed = previousTime ? Math.min((timestamp - previousTime) / 1000, .05) : 0;
  previousTime = timestamp;
  const dt = ui.paused || document.hidden ? 0 : elapsed * ui.speed;
  ui.time += dt; ui.frame++;
  if (ui.mode === 'tour' && dt > 0) {
    ui.actionTime += dt;
    const active = actionFor(ui.action);
    if (ui.actionTime > (active.duration || 4)) { ui.action = ACTIONS[(ACTIONS.indexOf(active) + 1) % ACTIONS.length].id; ui.actionTime = 0; refreshControls(); }
  } else if (dt > 0) ui.actionTime += dt;
  let ix = 0, iy = 0;
  if (ui.mode === 'free') {
    ix = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    iy = Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp'));
    if (ui.pointer) {
      const dx = ui.pointer.x - (ui.width * .52 + ui.position.x), dy = ui.pointer.y - (ui.height * .53 + ui.position.y);
      const length = Math.hypot(dx, dy), speed = clamp((length - 12) / 85, 0, 1);
      if (length > 1) { ix = dx / length * speed; iy = dy / length * speed; }
    }
    const mag = Math.hypot(ix, iy); if (mag > 1) { ix /= mag; iy /= mag; }
  }
  if (dt > 0) updateMotion(motion, dt, { x: ix, y: iy, boost: keys.has('ShiftLeft') || keys.has('ShiftRight'), action: ui.mode === 'free' ? 'free' : ui.action });
  const pose = getPose(motion); lastPose = pose;
  ui.scale = ui.view === 'game' ? 90 / 175 : Math.min(ui.width * (ui.width < 650 ? .56 : .29) / 175, ui.height * .65 / 175, 2.8);
  const marginX = Math.min(ui.width * .3, 110 * ui.scale), marginY = Math.min(ui.height * .25, 80 * ui.scale);
  if (ui.mode === 'free') {
    const minX = marginX - ui.width * .52, maxX = ui.width - marginX - ui.width * .52;
    const minY = Math.max(75, marginY) - ui.height * .53, maxY = ui.height - Math.max(96, marginY) - ui.height * .53;
    motion.x = clamp(Number(motion.x) || 0, minX, maxX); motion.y = clamp(Number(motion.y) || 0, minY, maxY);
    if ((motion.x === minX && motion.vx < 0) || (motion.x === maxX && motion.vx > 0)) motion.vx = 0;
    if ((motion.y === minY && motion.vy < 0) || (motion.y === maxY && motion.vy > 0)) motion.vy = 0;
    ui.position.x = motion.x; ui.position.y = motion.y;
  } else { ui.position.x = 0; ui.position.y = 0; }
  const position = { x: ui.width * .52 + ui.position.x, y: ui.height * .53 + ui.position.y + (ui.current ? Math.sin(ui.time * .64) * 3 : 0) };
  updateTowels(towels, dt, {
    anchors: [localToScreen({ x: pose.neck.x - 5, y: pose.neck.y - 4 }, pose, position, ui.scale),
      localToScreen({ x: pose.neck.x - 3, y: pose.neck.y - 6 }, pose, position, ui.scale)],
    velocity: { x: motion.vx * ui.scale, y: motion.vy * ui.scale }, scale: ui.scale, current: ui.current,
  });
  drawEnvironment(ui.time); drawParticles(ui.time);
  drawBeam(pose, position, ui.scale);
  drawInteractionTarget(pose, position, ui.scale);
  drawTowels(ctx, towels);
  ctx.save(); ctx.translate(position.x, position.y); ctx.rotate(pose.bodyAngle || 0); ctx.scale(ui.scale * (pose.flip ?? 1), ui.scale);
  ctx.translate(24, 0);
  drawCharacter(ctx, pose, { time: motion.time, light: 1, debug: ui.skeleton, current: ui.current }); ctx.restore();
  if (dt > 0) updateBubbles(dt, pose, position, ui.scale);
  drawBubbles(); drawParticles(ui.time, true); drawPointer();
  $('progress-fill').style.width = ui.mode === 'tour' ? `${Math.min(100, ui.actionTime / (actionFor(ui.action).duration || 4) * 100)}%` : '0%';
  updateCaption();
  requestAnimationFrame(frame);
}

window.laotangDemo = {
  selectAction, setMode, setView, setPaused, setSpeed, reset,
  setCurrent(value) { ui.current = !!value; $('current-toggle').checked = ui.current; },
  setSkeleton(value) { ui.skeleton = !!value; $('skeleton-toggle').checked = ui.skeleton; },
  getSnapshot() { return { mode: ui.mode, action: ui.action, view: ui.view, paused: ui.paused, speed: ui.speed, time: ui.time, actionTime: ui.actionTime, width: ui.width, height: ui.height, scale: ui.scale, current: ui.current, skeleton: ui.skeleton, x: motion.x, y: motion.y, vx: motion.vx, vy: motion.vy, position: { ...ui.position }, motion: { ...motion }, pose: lastPose, towel: JSON.parse(JSON.stringify(towels)), bubbles: bubbles.length, keys: [...keys], pointer: ui.pointer ? { ...ui.pointer } : null }; }
};
setPaused(ui.paused); refreshControls(); resize(); requestAnimationFrame(frame);
