// 老唐正式二维绘制：纯姿态输入，不读游戏状态，不在绘制中推进动画。
// 设计单位：全身约 145，头约 24；朝右，背朝上。无外部图片、模型或运行库。
import { getLaotangBodyFrame } from './LaotangShorePose';
import { ltMouth } from './LaotangPose';
type Point = { x: number; y: number };
const TAU = Math.PI * 2;
const xy = (p: Point): [number, number] => [p.x, p.y];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const add = (p, x, y) => ({ x: p.x + x, y: p.y + y });
const normal = (a, b) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
};
const offset = (p, n, d) => add(p, n.x * d, n.y * d);

function path(ctx, commands, fill, stroke = null, width = 1) {
  ctx.beginPath();
  for (const [method, ...args] of commands) ctx[method](...args);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function line(ctx, points, color, width = 1) {
  ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

function ellipse(ctx, p, rx, ry, color, rotation = 0) {
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, rotation, 0, TAU);
  ctx.fillStyle = color; ctx.fill();
}

function gradient(ctx, a, b, colors) {
  const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  return g;
}

/** The ankle is the pivot, +X points toward the toe, +Y is the sole. */
export function drawClothShoe(ctx: CanvasRenderingContext2D, ankle: Point, angle: number, far = false) {
  ctx.save(); ctx.translate(ankle.x, ankle.y); ctx.rotate(angle);
  // 后跟独立凸出；脚背由踝前斜降到鞋头，不沿小腿直接延长。
  path(ctx, [['moveTo', -4.2, -2.7], ['quadraticCurveTo', -6.3, -1.1, -6.1, 2.7],
    ['quadraticCurveTo', -6.2, 5.6, -3.3, 5.7], ['lineTo', 10.8, 5.7],
    ['quadraticCurveTo', 15.8, 5.4, 15.4, 2.6], ['quadraticCurveTo', 15.2, .3, 11.9, -.3],
    ['quadraticCurveTo', 7.3, -.6, 3.3, -4.1], ['lineTo', -.6, -4.1], ['closePath']],
    gradient(ctx, {x: 0, y: -4}, {x: 0, y: 6}, far ? ['#354148','#283338','#19292e'] : ['#48535a','#303f46','#24343a']));
  // 窄鞋口露出脚踝；靠近后跟的一边高，足背一边低。
  path(ctx, [['moveTo', -3.8, -2.5], ['quadraticCurveTo', -.6, -4.2, 2.9, -3.6],
    ['lineTo', 4.2, -1.8], ['quadraticCurveTo', .4, -.6, -3.8, -1], ['closePath']], far ? '#1e2e33' : '#1a2d34');
  path(ctx, [['moveTo', -2.9, -3], ['quadraticCurveTo', -.6, -4, 1.9, -3.3],
    ['lineTo', 2.5, -1.8], ['quadraticCurveTo', .1, -.9, -2.7, -1.3], ['closePath']], far ? '#976c54' : '#c69169');
  // 薄千层布底：跟部支撑、足弓略收、前掌平直，鞋头向上包住。
  path(ctx, [['moveTo', -6, 3.5], ['quadraticCurveTo', -3.6, 4.7, .3, 3.7],
    ['quadraticCurveTo', 5.8, 4.8, 12, 4.1], ['quadraticCurveTo', 14.2, 3.9, 15.4, 2.7],
    ['lineTo', 15.2, 4.6], ['quadraticCurveTo', 14.4, 6.3, 10.7, 6.5], ['lineTo', -3.8, 6.5],
    ['quadraticCurveTo', -6.4, 6.2, -6, 3.5], ['closePath']], far ? '#8e9588' : '#c4c2a9');
  path(ctx, [['moveTo', -4.8, 5.4], ['quadraticCurveTo', 2.9, 5.3, 10.4, 5.4]], null, far ? '#546761' : '#7e8b7b', .55);
  path(ctx, [['moveTo', 4.9, -.9], ['quadraticCurveTo', 8.1, 1.2, 12.3, 1.4]], null, far ? '#4c5b5c' : '#6e7977', .75);
  path(ctx, [['moveTo', -4.4, -.6], ['quadraticCurveTo', -4.9, 1.2, -4.2, 3.1]], null, far ? '#495856' : '#687671', .7);
  ctx.restore();
}

function leg(ctx, hip, knee, ankle, toe, far, footAngle?: number) {
  const cuff = mix(knee, ankle, .77);
  const colors = far ? ['#2e475b', '#203447', '#142433'] : ['#526d84', '#324965', '#1d3149'];
  const n = normal(knee, ankle), nk = normal(hip, knee);
  const middle = mix(knee, cuff, .48), calf = mix(knee, cuff, .36);
  const a = offset(hip, nk, -9), b = offset(knee, nk, -6.6), c = offset(cuff,n,-4.5);
  const d = offset(cuff,n,4.5), e = offset(knee,nk,6.5), f = offset(hip,nk,9.3);
  // 前侧胫骨较直；后侧小腿肚较饱满，再向细踝收窄。
  path(ctx, [['moveTo',a.x,a.y], ['quadraticCurveTo',...xy(offset(mix(hip,knee,.55),nk,-9.7)),b.x,b.y],
    ['quadraticCurveTo',...xy(offset(middle,n,-5.6)),c.x,c.y], ['lineTo',d.x,d.y],
    ['quadraticCurveTo',...xy(offset(calf,n,9)),e.x,e.y],
    ['quadraticCurveTo',...xy(offset(mix(hip,knee,.5),nk,10)),f.x,f.y], ['closePath']],
    gradient(ctx,offset(knee,n,-6),offset(knee,n,8),colors));
  path(ctx, [['moveTo', ...xy(offset(cuff, n, -3.6))], ['lineTo', ...xy(offset(ankle, n, -2.7))],
    ['lineTo', ...xy(offset(ankle, n, 2.7))], ['lineTo', ...xy(offset(cuff, n, 3.6))], ['closePath']], far ? '#976c54' : '#c69169');
  const rollBottom = mix(knee, ankle, .85);
  path(ctx, [['moveTo', ...xy(offset(cuff, n, -5.1))], ['lineTo', ...xy(offset(rollBottom, n, -5.4))],
    ['lineTo', ...xy(offset(rollBottom, n, 5.4))], ['lineTo', ...xy(offset(cuff, n, 5.1))], ['closePath']], far ? '#526879' : '#81929a');
  line(ctx, [offset(rollBottom, n, -5), offset(rollBottom, n, 5)], far ? '#263e50' : '#415a70', .8);
  line(ctx, [offset(mix(hip, knee, .5), nk, -5.2), offset(knee, nk, -3.2), offset(mix(knee, cuff, .3), n, -3.5)], far ? '#3a5265' : '#61798b', .65);
  line(ctx, [offset(knee, nk, 3), add(knee, -2, 0), offset(mix(knee, cuff, .17), n, 2.8)], far ? '#213a4e' : '#2e4862', .8);
  const angle = Number.isFinite(footAngle) ? footAngle : Math.atan2(toe.y - ankle.y, toe.x - ankle.x);
  drawClothShoe(ctx, ankle, angle, far);
}

function hand(ctx, wrist: Point, far: boolean, grasp: number) {
  const tip = 8 - 3 * grasp;
  ctx.save(); ctx.translate(wrist.x, wrist.y);
  path(ctx, [['moveTo', -2, -2.4], ['quadraticCurveTo', .2, -3.6, 4.6, -2.7],
    ['lineTo', tip, -.8], ['quadraticCurveTo', tip + .5, .8, tip - 1, 2],
    ['lineTo', 2, 2.8], ['lineTo', -2, 2], ['closePath']], far ? '#8b7260' : '#c99770');
  path(ctx, [['moveTo', -.6, 1.7], ['quadraticCurveTo', 2.6, 4.3, 4.6, 2.8]], null, far ? '#775f4e' : '#a07250', 1.5);
  ctx.restore();
}

function arm(ctx, shoulder: Point, elbow: Point, wrist: Point, far: boolean, grasp: number) {
  const upper = Math.hypot(elbow.x - shoulder.x, elbow.y - shoulder.y);
  const lower = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y);
  const blues = far ? ['#374f65', '#20344c', '#142433'] : ['#6688a0', '#405e80', '#243b56'];
  // 肩峰、上臂和肘褶共用一条外缘，旋转时肩头始终盖住袖窿。
  ctx.save(); ctx.translate(shoulder.x, shoulder.y);
  ctx.rotate(Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x));
  path(ctx, [['moveTo', upper + 1, -6], ['lineTo', upper - 4, -5.9], ['lineTo', upper - 7, -7.6],
    ['bezierCurveTo', 2, -7.3, -8, -11, -9, -.4], ['quadraticCurveTo', -9, 8, 1, 9],
    ['lineTo', upper - 6, 6], ['lineTo', upper - 4, 7], ['quadraticCurveTo', upper + 8, 7, upper + 5, -2],
    ['closePath']], gradient(ctx, {x: 0, y: 9}, {x: 2, y: -8}, blues));
  path(ctx, [['moveTo', -7, 4], ['quadraticCurveTo', -5, 8, 4, 8], ['lineTo', upper - 8, 5],
    ['lineTo', 5, 5.7], ['closePath']], far ? '#405568' : '#718fa4');
  path(ctx, [['moveTo', upper - 3, 6], ['lineTo', upper - 10, -3], ['lineTo', upper - 4, .6],
    ['lineTo', upper - 7, -6]], null, far ? '#203449' : '#314e6a', 1.2);
  ctx.restore();

  // 袖口卷至肘下，露出向手腕收紧的前臂。
  ctx.save(); ctx.translate(elbow.x, elbow.y);
  ctx.rotate(Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x));
  path(ctx, [['moveTo', 1, -5.2], ['quadraticCurveTo', lower * .46, -5.8, lower, -2.4],
    ['lineTo', lower, 2.4], ['quadraticCurveTo', lower * .57, 3.3, lower * .38, 4.8],
    ['lineTo', 1, 5], ['closePath']], gradient(ctx, {x: 0, y: -5}, {x: 1, y: 5},
      far ? ['#765b4a', '#966f55', '#ab8264'] : ['#926045', '#c58c62', '#e4b789']));
  path(ctx, [['moveTo', -2, -5.9], ['lineTo', 1.6, -6.6], ['lineTo', 3.1, -6.1], ['lineTo', 6.4, -6.5],
    ['lineTo', 6, 6], ['quadraticCurveTo', 3, 7.6, -1, 6.6], ['quadraticCurveTo', -5, 3.5, -2, -5.9]],
    gradient(ctx, {x: 0, y: 7}, {x: 0, y: -7}, blues));
  line(ctx, [{x: 5.7, y: -5.4}, {x: 5.2, y: 5.7}], far ? '#354f62' : '#6b8898', 1.3);
  hand(ctx, {x: lower, y: 0}, far, grasp);
  ctx.restore();
}

function torso(ctx, p, time, effort, options: any) {
  const h = p.hip, c = p.chest, n = p.neck;
  const hem = Math.sin(time * 2.7 - 1.3) * (1 + effort * 1.7);
  // 携带数量与真实装备一致；敲击拿走的瓶由动作层另画。
  const count = options.tankCount == null ? 1 : Math.max(0, Math.min(2, options.tankCount | 0));
  for (let bottle = count - 1; bottle >= 0; bottle--) {
  ctx.save(); ctx.translate(c.x - 8 - bottle * 2, c.y - 14 - bottle * 6); ctx.rotate(-.13);
  path(ctx, [['moveTo', -24, -5], ['quadraticCurveTo', -28, -2.2, -24, 3.2], ['lineTo', 5, 3.2],
    ['quadraticCurveTo', 11, 0, 5, -5], ['closePath']], gradient(ctx, {x:0,y:-5},{x:0,y:4},['#9cafad','#638386','#39565f']));
  line(ctx, [{x:-16,y:-5.4},{x:-16,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:2,y:-5.4},{x:2,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:8,y:-1},{x:13,y:-1},{x:13,y:2}], '#45616a', 2.3);
  ctx.restore();
  }
  // 炭灰色内衫露在敞开的工装前襟内。肩向前鼓，腰身收紧。
  path(ctx, [
    ['moveTo', h.x - 5, h.y - 9], ['lineTo', c.x + 2, c.y - 11],
    ['lineTo', n.x, n.y - 3], ['lineTo', n.x - 2, n.y + 5],
    ['quadraticCurveTo', c.x + 8, c.y + 17, c.x - 1, c.y + 17],
    ['quadraticCurveTo', c.x - 14, c.y + 17, h.x + 3, h.y + 12],
    ['lineTo', h.x - 4, h.y + 11], ['closePath']
  ], gradient(ctx, add(c, 0, 3), add(c, 5, 17), ['#142027', '#233039', '#364349']));
  path(ctx, [['moveTo', c.x + 2, c.y + 14], ['lineTo', c.x - 15, c.y + 12],
    ['lineTo', h.x + 1, h.y + 11], ['lineTo', c.x - 13, c.y + 8], ['closePath']], '#19242b');
  // 背部厚布在气瓶下压平，下摆随踢水摆动。
  path(ctx, [['moveTo', h.x - 10, h.y - 10 + hem],
    ['quadraticCurveTo', h.x + 5, h.y - 10, c.x - 14, c.y - 11],
    ['quadraticCurveTo', c.x, c.y - 16, n.x, n.y - 8],
    ['lineTo', n.x - 7, n.y + 3], ['quadraticCurveTo', c.x + 1, c.y + 11, c.x - 8, c.y + 10],
    ['quadraticCurveTo', h.x + 7, h.y + 8, h.x - 9, h.y + 3 + hem],
    ['quadraticCurveTo', h.x - 11, h.y, h.x - 10, h.y - 10 + hem], ['closePath']],
    gradient(ctx, add(c, 0, -14), add(c, 1, 10), ['#6b89a3', '#425f81', '#2a4563']));
  path(ctx, [['moveTo', h.x - 9, h.y - 9 + hem], ['lineTo', h.x + 11, h.y - 7],
    ['lineTo', c.x - 11, c.y - 10], ['lineTo', h.x + 13, h.y - 4],
    ['lineTo', h.x + 5, h.y - 5], ['closePath']], '#38546f');
  path(ctx, [['moveTo', n.x + 1, n.y - 7], ['lineTo', c.x + 1, c.y + 4],
    ['lineTo', c.x + 3, c.y + 11], ['lineTo', n.x - 5, n.y + 3], ['closePath']], '#748e9f');
  path(ctx, [['moveTo', c.x + 4, c.y + 7], ['quadraticCurveTo', c.x - 8, c.y + 11, h.x - 8, h.y + 2 + hem]],
    null, '#628098', .95);
  for (let i = 0; i < 3; i++) ellipse(ctx, mix(add(c, 0, 8), add(h, -7, 2 + hem), i / 3 + .2), .7, .7, '#a1adab');
  // 肩背带与悬挂的随身听。
  const strap = [['moveTo', c.x + 5, c.y - 12], ['quadraticCurveTo', c.x + 3, c.y + 3, c.x - 11, c.y + 10]];
  path(ctx, strap, null, '#182833', 4);
  path(ctx, strap, null, '#546263', .8);
  const tape = add(c, -8, 13 + Math.sin(time * 1.9) * .5);
  line(ctx, [add(n, -6, 1), tape, add(n, -8, 5)], '#9a9f8a', .65);
  ctx.save(); ctx.translate(tape.x, tape.y); ctx.rotate(.1 + Math.sin(time * 1.9) * .04);
  ctx.fillStyle = '#b8b79b'; ctx.fillRect(-5, -3.2, 10, 7);
  ctx.fillStyle = '#4c5c5e'; ctx.fillRect(-3.6, -1.6, 6.4, 3.6);
  ellipse(ctx, {x: -1.9, y: .2}, .9, .9, '#a0ab9f');
  ellipse(ctx, {x: 1.1, y: .2}, .9, .9, '#a0ab9f'); ctx.restore();

  // 受力点与腰扣重合。绳盘上缘系紧，外圈垂得更低。
  const coil = add(h, -3, 10);
  ctx.save(); ctx.translate(coil.x, coil.y); ctx.rotate(-.19 + hem * .025);
  for (let i = 0; i < 3; i++) {
    const drop = 14 - i * 2.4, width = 8 - i * .7;
    const loop = [['moveTo', 5, -2],
      ['bezierCurveTo', 7, width, -drop + 5, width + 6, -drop, 3],
      ['bezierCurveTo', -drop - 3, -width, -5, -width - i, 5, -2]];
    path(ctx, loop, null, '#75542b', 2.2);
    path(ctx, loop, null, i === 0 ? '#d19a42' : '#e6b44f', 1.25);
  }
  line(ctx, [{x: 5, y: -5}, {x: 2, y: .5}], '#213747', 3.4);
  line(ctx, [{x: 5, y: -4.5}, {x: 3, y: 0}], '#b9c3ae', 1);
  ctx.restore();
}

function head(ctx, p, options: any) {
  const land = clamp01(options.landBlend || 0);
  const h = p.head, turn = p.headTurn ?? land * Math.PI / 2;
  // 入水时面镜跟头转，呼吸管的另一端留在肩带，避免随转头悬空。
  if (land < 1 && !p.regulator) {
    const mouth = ltMouth(p, land);
    ctx.save(); ctx.globalAlpha *= 1 - land;
    path(ctx, [['moveTo', mouth.x, mouth.y],
      ['bezierCurveTo', mouth.x + 8, mouth.y + 11, p.neck.x - 8, p.neck.y + 16, p.chest.x + 5, p.chest.y - 10]],
      null, '#172b30', 1.8);
    ctx.restore();
  }
  ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(turn);
  // 约六头身。用颧骨和下颌的明暗面表现成年轮廓，五官留白。
  path(ctx, [['moveTo', -9, -4], ['quadraticCurveTo', -4, -13, 8, -8],
    ['lineTo', 9.3, -5], ['lineTo', 9.1, -2.2], ['lineTo', 11.8, 1.6],
    ['lineTo', 10, 2.5], ['lineTo', 9.6, 7.8], ['lineTo', 8.3, 10],
    ['lineTo', 3.4, 10.2], ['lineTo', -4.8, 6.7], ['lineTo', -9.6, 1], ['closePath']],
    gradient(ctx, {x: -6, y: 1}, {x: 10, y: -3}, ['#8f634b', '#bc8966', '#e7b888']));
  path(ctx, [['moveTo', -3, .7], ['lineTo', 3.6, 3], ['lineTo', 4, 8.5],
    ['lineTo', 8.3, 10], ['lineTo', 3.4, 10.2], ['lineTo', -4.8, 6.7], ['closePath']], '#93644e');
  path(ctx, [['moveTo', 2.5, 2.8], ['lineTo', 7.6, .6], ['lineTo', 9.9, 2.5], ['lineTo', 9, 7],
    ['lineTo', 4, 8.5], ['closePath']], gradient(ctx, {x: 4, y: 2}, {x: 4, y: 9}, ['#d49d72', '#b7815e']));
  // 短发梳向后，额前有折角，耳后收紧。
  path(ctx, [['moveTo', -9, 4.3], ['quadraticCurveTo', -13.4, -6, -7.7, -10.6],
    ['quadraticCurveTo', -4.8, -13.7, -.3, -13], ['quadraticCurveTo', 3, -14.9, 7.3, -12.2],
    ['quadraticCurveTo', 12.5, -9.5, 9.3, -5.4], ['quadraticCurveTo', 6.5, -5.2, 1.7, -7.2],
    ['lineTo', -.1, -3.5], ['lineTo', -3, -2], ['lineTo', -3.7, 1.2],
    ['lineTo', -7.6, 1.4], ['lineTo', -7.2, 4.7], ['closePath']],
    gradient(ctx, {x: -4, y: -14}, {x: -1, y: 5}, ['#35464d', '#15232b', '#101b22']));
  path(ctx, [['moveTo', -10.7, -5.2], ['quadraticCurveTo', -9.3, -12.7, -.3, -13],
    ['quadraticCurveTo', -7.6, -11.4, -10.7, -5.2]], '#607579');
  path(ctx, [['moveTo', -.8, -11.3], ['quadraticCurveTo', 5, -13.9, 8.2, -7.5],
    ['quadraticCurveTo', 4.6, -12, -.8, -11.3]], '#43575e');
  ellipse(ctx, {x: -6.1, y: .6}, 2.3, 3.4, '#b37f5a', -.23);
  path(ctx, [['moveTo', -7.6, 1.3], ['quadraticCurveTo', -6.8, -2.9, -5, .2]], null, '#8a5f47', .9);

  // 水下换上小面镜，镜带从耳朵上方绕向后脑。
  if (land < 1) {
    ctx.save(); ctx.globalAlpha *= 1 - land;
    line(ctx, [{x: -10.5, y: -4}, {x: 9, y: -2.5}], '#14242a', 2.3);
    path(ctx, [['moveTo', 4.6, -6.7], ['quadraticCurveTo', 7, -8.3, 13, -7],
      ['quadraticCurveTo', 15.6, -6.3, 14, 1.6], ['quadraticCurveTo', 13.4, 3.6, 8.7, 3.1],
      ['lineTo', 5.5, .4], ['closePath']], '#162933', '#536665', .6);
    path(ctx, [['moveTo', 7, -5.8], ['quadraticCurveTo', 11, -6.5, 13, -5.6],
      ['lineTo', 12.5, 1.1], ['lineTo', 9, 1.6], ['lineTo', 7, -.5], ['closePath']],
      gradient(ctx, {x: 10, y: -6}, {x: 10, y: 2}, ['#b6cebf', '#5c898c', '#344e57']));
    line(ctx, [{x: 8.7, y: -4.5}, {x: 11.8, y: -4.5}], '#dde5ca', .9);
    if (!p.regulator) {
      ellipse(ctx, {x: 10.5, y: 7.5}, 3, 2.5, '#233a41');
      ellipse(ctx, {x: 11, y: 7}, 1.4, 1.4, '#71898a');
    }
    ctx.restore();
  }
  ctx.restore();
}

/** 与姿态层的出光点共享尺寸：镜头中心固定在局部 (8, 0)。 */
export function drawHandTorch(ctx: CanvasRenderingContext2D, p: Point, angle: number, on: boolean, grip?: string) {
  ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(angle);
  path(ctx,[['moveTo',-7,-2.1],['lineTo',4.7,-2.1],['lineTo',6,-3],['lineTo',8,-3],
    ['lineTo',8,3],['lineTo',6,3],['lineTo',4.7,2.1],['lineTo',-7,2.1],['closePath']], '#263c45');
  ctx.fillStyle='#80928a';ctx.fillRect(5.1,-2.9,2.2,5.8);
  ctx.fillStyle=on?'#e9e6c8':'#738783';ctx.fillRect(7.3,-2.5,.7,5);
  line(ctx,[{x:-5,y:-1.4},{x:3,y:-1.4}],'#5e7679',.6);
  if (grip) {
    path(ctx, [['moveTo', -2, .8], ['quadraticCurveTo', .6, -1.3, 3.1, .2],
      ['lineTo', 3.5, 2.4], ['quadraticCurveTo', .4, 4, -1.6, 2.6], ['closePath']], grip);
  }
  ctx.restore();
}

function drawBCDBladder(ctx, p, options: any) {
  const amount=clamp01(options.bcdInflation||0), land=clamp01(options.landBlend||0);
  if(amount<.01 || land>.99)return;
  const h=p.hip,c=p.chest, expansion=amount*5;
  ctx.save();ctx.globalAlpha*=1-land;
  path(ctx,[['moveTo',h.x-1,h.y-10-expansion],['quadraticCurveTo',c.x-4,c.y-17-expansion,c.x+7,c.y-8],
    ['lineTo',c.x+6,c.y+10],['quadraticCurveTo',c.x-9,c.y+15+expansion,h.x-2,h.y+12+expansion],
    ['quadraticCurveTo',h.x-8,h.y,h.x-1,h.y-10-expansion],['closePath']],
    gradient(ctx,add(c,0,-17),add(c,0,18),['#667e7e','#334f5b','#1e3846']));
  if(options.bcdVenting) {
    const valve=add(c,-3,-15-expansion);
    ellipse(ctx,valve,2,1.2,'#cad8c5');
    line(ctx,[add(valve,0,-2),add(valve,0,-5)],'#d4e1cf',.8);
  }
  ctx.restore();
}

function collar(ctx, p, options: any) {
  const c = p.chest, n = p.neck, land = clamp01(options.landBlend || 0);
  // 水下毛巾的两个自由端由布带模拟，领口只画一小段受力的白布。
  path(ctx, [['moveTo', n.x - 2, n.y - 8], ['quadraticCurveTo', n.x - 5, n.y - 2, c.x - 2, c.y - 6],
    ['lineTo', c.x - 4, c.y - 2], ['quadraticCurveTo', n.x - 3, n.y + 3, n.x + 1, n.y - 4],
    ['closePath']], '#c8d2ca');
  if (land > 0) {
    ctx.save(); ctx.globalAlpha *= land;
    path(ctx, [['moveTo', n.x + 2, n.y - 7], ['quadraticCurveTo', c.x + 8, c.y - 15, c.x - 15, c.y - 10],
      ['lineTo', c.x - 16, c.y - 2], ['quadraticCurveTo', c.x + 7, c.y - 5, n.x - 1, n.y - 2], ['closePath']],
      gradient(ctx, add(c, 0, -12), add(c, 0, -2), ['#b2c3c1', '#e8e8db', '#c3ccc5']));
    path(ctx, [['moveTo', n.x + 2, n.y - 6], ['quadraticCurveTo', c.x + 9, c.y - 7, c.x - 18, c.y - 5],
      ['lineTo', c.x - 19, c.y + 1], ['quadraticCurveTo', c.x + 8, c.y + .7, n.x, n.y - 2], ['closePath']], '#efeddb');
    line(ctx, [add(c, -16, -4.7), add(c, -17, .5)], '#b6c4bc', .9);
    ctx.restore();
  }
  // 一副旧海绵耳机常挂在领口，留出利落的侧脸。
  path(ctx, [['moveTo', n.x + 1, n.y - 5], ['quadraticCurveTo', n.x - 6, n.y + 6, n.x - 6, n.y + 11]],
    null, '#1c3038', 2);
  ellipse(ctx, add(n, -5, 9), 3.7, 3, '#894622', -.4);
  ellipse(ctx, add(n, -4.4, 8.4), 3.3, 2.6, '#da8033', -.4);
  path(ctx, [['moveTo', n.x - 2, n.y + 8], ['quadraticCurveTo', n.x - 3, n.y + 6, n.x - 5.5, n.y + 6.6]],
    null, '#f4b25b', .8);
}

export function drawLaotangArt(ctx: CanvasRenderingContext2D, pose: any, options: any = {}) {
  const p = pose;
  const time = options.time ?? 0, effort = pose.effort ?? 0;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const farHip=add(p.hip,0,-2.6), nearHip=add(p.hip,-1,3.8);
  const farShoulder=add(p.chest,1,-5), nearShoulder=add(p.chest,-1,2.5);
  // 自由游动时向持灯一侧转肩，让另一臂收在胯边。作业时转回，露出工具和握点。
  const trail = p.action === 'idle' || p.action === 'swim';
  leg(ctx,farHip,p.farKnee,p.farAnkle,p.farToe,true,p.farFootAngle);
  if (trail) arm(ctx, nearShoulder, p.nearElbow, p.nearHand, true, p.reach || 0);
  else arm(ctx, farShoulder, p.farElbow, p.farHand, true, p.reach || 0);
  leg(ctx,nearHip,p.nearKnee,p.nearAnkle,p.nearToe,false,p.nearFootAngle);
  line(ctx, [p.head, p.neck, p.chest], gradient(ctx, add(p.neck, 0, -6), add(p.neck, 0, 6), ['#91644c', '#c18c65']), 12.5);
  // 衣服与装备先回到躯干坐标绘制，再整体弯腰；不能直接拉扯原来沿+X的布片控制点。
  const bodyFrame = getLaotangBodyFrame(p, options.landBlend || 0, options.bcdInflation || 0, time);
  const inverse = (q: Point): Point => {const x=q.x-p.hip.x,y=q.y-p.hip.y,c=Math.cos(bodyFrame.angle),s=Math.sin(bodyFrame.angle);return {x:p.hip.x+x*c+y*s,y:p.hip.y-x*s+y*c};};
  const bodyPose = {...p,chest:inverse(p.chest),neck:inverse(p.neck)};
  ctx.save();ctx.translate(p.hip.x,p.hip.y);ctx.rotate(bodyFrame.angle);ctx.translate(-p.hip.x,-p.hip.y);
  drawBCDBladder(ctx,bodyPose,options);
  torso(ctx,bodyPose,time,effort,options);
  ctx.restore();
  head(ctx,p,options);
  if (trail) arm(ctx, farShoulder, p.farElbow, p.farHand, false, p.reach || 0);
  else arm(ctx, nearShoulder, p.nearElbow, p.nearHand, false, p.reach || 0);
  collar(ctx, p, options);
  const torch = options.flashlight;
  if (torch) drawHandTorch(ctx, torch.point, torch.angle, options.flashlightOn !== false,
    torch.hand === 'near' ? (trail ? '#a67b5c' : '#d5a177') : undefined);
  if (p.regulator) {
    const r = p.regulator;
    path(ctx,[['moveTo',p.chest.x-5,p.chest.y-10],['quadraticCurveTo',p.chest.x+11,p.chest.y+24,r.x,r.y]],null,'#2b4248',1.8);
    ellipse(ctx,r,3.3,2.4,'#334a4c');
    line(ctx,[add(r,1,-1),add(r,3,-1)],'#92a7a0',.7);
  }
  if(options.debug) {
    const bones=[['hip','chest'],['chest','neck'],['neck','head'],['chest','farElbow'],['farElbow','farHand'],['chest','nearElbow'],['nearElbow','nearHand'],['hip','farKnee'],['farKnee','farAnkle'],['farAnkle','farToe'],['hip','nearKnee'],['nearKnee','nearAnkle'],['nearAnkle','nearToe']];
    ctx.globalAlpha=.8;bones.forEach(([a,b])=>line(ctx,[p[a],p[b]],'#d8dd93',.6));
    const keys = new Set<string>(); bones.forEach(pair => pair.forEach(key => keys.add(key)));
    keys.forEach(key => ellipse(ctx,p[key],1.35,1.35,'#f0d89b'));
  }
  ctx.restore();
}
