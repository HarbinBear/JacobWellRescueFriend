// 老唐正式二维绘制：纯姿态输入，不读游戏状态，不在绘制中推进动画。
// 设计单位：全身约 170，头约 24；朝右，背朝上。无外部图片、模型或运行库。
import { getLaotangBodyFrame } from './LaotangShorePose';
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

// 两节肢体合成连续外轮廓，关节没有圆球或硬分件接缝。
function fabricLimb(ctx, a, b, c, widths, colors) {
  const n1 = normal(a, b), n2 = normal(b, c);
  const nm = { x: (n1.x + n2.x) * .5, y: (n1.y + n2.y) * .5 };
  const al = offset(a, n1, -widths[0]), ar = offset(a, n1, widths[0]);
  const bl = offset(b, nm, -widths[1]), br = offset(b, nm, widths[1]);
  const cl = offset(c, n2, -widths[2]), cr = offset(c, n2, widths[2]);
  const left = mix(al, bl, .7), right = mix(ar, br, .7);
  path(ctx, [
    ['moveTo', al.x, al.y], ['lineTo', left.x, left.y],
    ['quadraticCurveTo', bl.x, bl.y, ...xy(mix(bl, cl, .4))],
    ['lineTo', cl.x, cl.y], ['lineTo', cr.x, cr.y],
    ['lineTo', ...xy(mix(br, cr, .4))],
    ['quadraticCurveTo', br.x, br.y, right.x, right.y],
    ['lineTo', ar.x, ar.y], ['quadraticCurveTo', a.x + n1.x * 2, a.y + n1.y * 2, al.x, al.y],
    ['closePath']
  ], gradient(ctx, offset(b, nm, -widths[1]), offset(b, nm, widths[1]), colors));
  return { n1, n2, nm };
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
    ['lineTo', 2.5, -1.8], ['quadraticCurveTo', .1, -.9, -2.7, -1.3], ['closePath']], far ? '#92988b' : '#bdb59c');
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
  const colors = far ? ['#334e64', '#253e55', '#1d3349'] : ['#57748b', '#3a5673', '#263e58'];
  const n = normal(knee, ankle), nk = normal(hip, knee);
  const middle = mix(knee, cuff, .48), calf = mix(knee, cuff, .36);
  const a = offset(hip, nk, -7.4), b = offset(knee, nk, -5.2), c = offset(cuff,n,-3.4);
  const d = offset(cuff,n,3.6), e = offset(knee,nk,5.3), f = offset(hip,nk,7.4);
  // 前侧胫骨较直；后侧小腿肚较饱满，再向细踝收窄。
  path(ctx, [['moveTo',a.x,a.y], ['quadraticCurveTo',...xy(offset(mix(hip,knee,.55),nk,-7.2)),b.x,b.y],
    ['quadraticCurveTo',...xy(offset(middle,n,-4.4)),c.x,c.y], ['lineTo',d.x,d.y],
    ['quadraticCurveTo',...xy(offset(calf,n,7.3)),e.x,e.y],
    ['quadraticCurveTo',...xy(offset(mix(hip,knee,.5),nk,8)),f.x,f.y], ['closePath']],
    gradient(ctx,offset(knee,n,-6),offset(knee,n,8),colors));
  path(ctx, [['moveTo', ...xy(offset(cuff, n, -3.6))], ['lineTo', ...xy(offset(ankle, n, -2.7))],
    ['lineTo', ...xy(offset(ankle, n, 2.7))], ['lineTo', ...xy(offset(cuff, n, 3.6))], ['closePath']], far ? '#939889' : '#b9b39b');
  const rollBottom = mix(knee, ankle, .85);
  path(ctx, [['moveTo', ...xy(offset(cuff, n, -4.3))], ['lineTo', ...xy(offset(rollBottom, n, -4.4))],
    ['lineTo', ...xy(offset(rollBottom, n, 4.4))], ['lineTo', ...xy(offset(cuff, n, 4.3))], ['closePath']], far ? '#526879' : '#81929a');
  line(ctx, [offset(rollBottom, n, -4.1), offset(rollBottom, n, 4.1)], far ? '#263e50' : '#415a70', .8);
  line(ctx, [offset(mix(hip, knee, .5), nk, -5.2), offset(knee, nk, -3.2), offset(mix(knee, cuff, .3), n, -3.5)], far ? '#3a5265' : '#61798b', .65);
  line(ctx, [offset(knee, nk, 3), add(knee, -2, 0), offset(mix(knee, cuff, .17), n, 2.8)], far ? '#213a4e' : '#2e4862', .8);
  const angle = Number.isFinite(footAngle) ? footAngle : Math.atan2(toe.y - ankle.y, toe.x - ankle.x);
  drawClothShoe(ctx, ankle, angle, far);
}

function hand(ctx, elbow, wrist, far, grasp = 0) {
  const angle = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
  ctx.save(); ctx.translate(wrist.x, wrist.y); ctx.rotate(angle);
  path(ctx, [['moveTo', -3, -2.1], ['quadraticCurveTo', 1.6, -3.1, 4, -2.1],
    ['lineTo', 7.4 - grasp * 2, -.6], ['quadraticCurveTo', 8, .9, 6.8 - grasp * 2, 1.6],
    ['lineTo', 1.5, 2.4], ['lineTo', -3, 1.7], ['closePath']], far ? '#949887' : '#c2bba1');
  path(ctx, [['moveTo', -.4, 1.5], ['quadraticCurveTo', 2, 4.3, 4, 2.9]], null, far ? '#7d8779' : '#a29c83', 1.25);
  ctx.restore();
}

function arm(ctx, shoulder, elbow, wrist, far, grasp) {
  const cuff = mix(elbow, wrist, .78);
  const colors = far ? ['#37576a', '#254357', '#20394c'] : ['#708799', '#4a6780', '#304a63'];
  fabricLimb(ctx, shoulder, elbow, cuff, [7.5, 5.4, 3.6], colors);
  const n = normal(elbow, wrist);
  path(ctx, [['moveTo', ...xy(offset(cuff, n, -3.7))], ['lineTo', ...xy(offset(mix(elbow, wrist, .85), n, -3.6))],
    ['lineTo', ...xy(offset(mix(elbow, wrist, .85), n, 3.6))], ['lineTo', ...xy(offset(cuff, n, 3.7))], ['closePath']], far ? '#496171' : '#7b8d98');
  line(ctx, [mix(cuff, wrist, .1), wrist], far ? '#909386' : '#b5ad92', 4.5);
  line(ctx, [add(elbow, -2, -1), add(elbow, 2, 2), add(elbow, 5, 1)], far ? '#28465a' : '#3c566c', .9);
  hand(ctx, elbow, wrist, far, grasp);
}

function torso(ctx, p, time, effort, options: any) {
  const h = p.hip, c = p.chest, n = p.neck;
  const hem = Math.sin(time * 2.7 - 1.3) * (1 + effort * 1.7);
  // 携带数量与真实装备一致；敲击拿走的瓶由动作层另画。
  const count = options.tankCount == null ? 1 : Math.max(0, Math.min(2, options.tankCount | 0));
  for (let bottle = count - 1; bottle >= 0; bottle--) {
  ctx.save(); ctx.translate(c.x - 8 - bottle * 2, c.y - 12 - bottle * 6); ctx.rotate(-.13);
  path(ctx, [['moveTo', -24, -5], ['quadraticCurveTo', -28, -2.2, -24, 3.2], ['lineTo', 5, 3.2],
    ['quadraticCurveTo', 11, 0, 5, -5], ['closePath']], gradient(ctx, {x:0,y:-5},{x:0,y:4},['#9cafad','#638386','#39565f']));
  line(ctx, [{x:-16,y:-5.4},{x:-16,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:2,y:-5.4},{x:2,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:8,y:-1},{x:13,y:-1},{x:13,y:2}], '#45616a', 2.3);
  ctx.restore();
  }
  path(ctx, [['moveTo', h.x - 6, h.y - 8], ['quadraticCurveTo', c.x - 12, c.y - 14, c.x + 3, c.y - 10],
    ['lineTo', n.x - 1, n.y - 4], ['lineTo', n.x, n.y + 5],
    ['quadraticCurveTo', c.x + 6, c.y + 12, h.x - 1, h.y + 12],
    ['lineTo', h.x - 12, h.y + 11 + hem], ['lineTo', h.x - 7, h.y + 1], ['closePath']],
  gradient(ctx, add(c,0,-13),add(c,0,16),['#718797','#4d6982','#2d4964']));
  // 侧面大色块提供布衣体积，薄轮廓保持小比例辨识度。
  path(ctx, [['moveTo', h.x - 5,h.y - 7], ['quadraticCurveTo', c.x - 12,c.y - 11,c.x + 4,c.y - 9],
    ['lineTo', c.x - 6,c.y - 4], ['lineTo', h.x - 5,h.y + 1], ['closePath']], '#617a8e');
  path(ctx, [['moveTo', c.x + 4,c.y + 7], ['quadraticCurveTo', c.x - 5,c.y + 10,h.x - 1,h.y + 9],
    ['lineTo', h.x - 8,h.y + 10 + hem], ['lineTo', h.x - 4,h.y + 6], ['closePath']], '#263f59');
  // 领子、前襟和一只工装袋，避免用大量装饰改变人物。
  path(ctx, [['moveTo', n.x-3,n.y-5], ['lineTo', n.x+1,n.y+4], ['lineTo', c.x+3,c.y+10],
    ['lineTo', c.x+5,c.y+2], ['closePath']], '#263e52');
  path(ctx, [['moveTo', n.x-4,n.y-5], ['lineTo', n.x-8,n.y+3], ['lineTo', c.x+3,c.y+6], ['lineTo',c.x+1,c.y-2],['closePath']], '#8a9ca4');
  line(ctx, [add(c,1,7),add(h,-4,10)], '#688197', .7);
  for (let i=0;i<3;i++) ellipse(ctx,mix(add(c,0,7),add(h,0,10),i/3+.1),.8,.8,'#b1b5a5');
  path(ctx, [['moveTo',h.x+4,h.y-1],['lineTo',h.x+16,h.y-3],['lineTo',h.x+17,h.y+4],
    ['quadraticCurveTo',h.x+11,h.y+7,h.x+5,h.y+6],['closePath']], '#405d77');
  line(ctx,[add(h,4,-1),add(h,16,-3)],'#7b8e9b',.65);
  // 斜跨背带、腰后黄绳、磁带机。
  path(ctx,[['moveTo',c.x+2,c.y-9],['quadraticCurveTo',c.x-5,c.y+3,c.x-12,c.y+10]],null,'#293f4c',3.3);
  path(ctx,[['moveTo',c.x+2,c.y-9],['quadraticCurveTo',c.x-5,c.y+3,c.x-12,c.y+10]],null,'#7b8d83',.75);
  const coil = add(h,-3,10);
  ctx.save();ctx.translate(coil.x,coil.y);ctx.rotate(-.3);
  for (let i=0;i<3;i++) {
    ctx.beginPath();ctx.ellipse(0,i*.8,7-i*.8,9-i*.9,0,0,TAU);ctx.strokeStyle=i===0?'#a6945c':'#b5a469';ctx.lineWidth=1.25;ctx.stroke();
  }
  ctx.restore();
  const tape = add(c,-8,13 + Math.sin(time*1.9)*.5);
  line(ctx,[add(c,8,2),tape,add(c,4,5)],'#889589',.6);
  ctx.save();ctx.translate(tape.x,tape.y);ctx.rotate(.1+Math.sin(time*1.9)*.04);
  ctx.fillStyle='#b8b79b';ctx.fillRect(-5,-3.2,10,7);
  ctx.fillStyle='#4c5c5e';ctx.fillRect(-3.6,-1.6,6.4,3.6);
  ellipse(ctx,{x:-1.9,y:.2},.9,.9,'#a0ab9f');ellipse(ctx,{x:1.1,y:.2},.9,.9,'#a0ab9f');ctx.restore();
}

function head(ctx, p, time, options: any) {
  const land = clamp01(options.landBlend || 0);
  const h = p.head, n = p.neck;
  fabricLimb(ctx, add(n,-5,1), n, add(h,-7,4), [4.5,4.4,4.6], ['#9ca69b','#b7b29a','#8a9286']);
  ctx.save();ctx.translate(h.x,h.y);ctx.rotate(p.headTurn ?? land * Math.PI / 2);
  // 较小的头、平直鼻梁和收紧下颌；不画眼睛、嘴或夸张表情。
  path(ctx,[['moveTo',-10,-10],['quadraticCurveTo',-8,-17,0,-16],['quadraticCurveTo',8,-16,10,-10],
    ['lineTo',10,-4],['lineTo',13.2,-.4],['lineTo',11,1.5],['lineTo',10.2,7],
    ['quadraticCurveTo',7,12,1,12],['lineTo',-5,9],['quadraticCurveTo',-11,5,-11,-2],['closePath']],
  gradient(ctx,{x:-10,y:0},{x:12,y:3},['#8f998c','#b9b39b','#d3c8ad']));
  path(ctx,[['moveTo',-8,-1],['lineTo',-2,3],['lineTo',-1,10],['lineTo',4,11],
    ['quadraticCurveTo',-5,13,-8,6],['closePath']],'#9da190');
  path(ctx,[['moveTo',-12,0],['quadraticCurveTo',-15,-12,-7,-17],['quadraticCurveTo',0,-22,8,-16],
    ['quadraticCurveTo',11,-13,10,-9],['quadraticCurveTo',4,-13,-3,-11],['lineTo',-6,-5],
    ['lineTo',-8,-4],['lineTo',-8,1],['closePath']],
  gradient(ctx,{x:-8,y:-19},{x:2,y:0},['#edf0e4','#d0d9d2','#8fa7a5']));
  path(ctx,[['moveTo',-10,-12],['quadraticCurveTo',-2,-17,6,-13]],null,'#eef0e7',.8);
  path(ctx,[['moveTo',-12,-8],['quadraticCurveTo',-8,-14,-1,-14]],null,'#b9ccc8',.8);
  ellipse(ctx,{x:-7,y:.4},2.5,3.4,'#aaa991',-.2);
  // 小面镜让脸部留白可见；旧耳机只留一副，橙色仅是一点暖色。
  ctx.save();ctx.globalAlpha *= 1 - land;
  path(ctx,[['moveTo',-10,-3],['lineTo',8,-4]],null,'#30494e',1.8);
  ctx.save();ctx.translate(10,-3.5);ctx.rotate(.09);
  ellipse(ctx,{x:0,y:0},4.6,6.3,'#293e43');
  ellipse(ctx,{x:.6,y:-.2},3.3,4.9,gradient(ctx,{x:-3,y:-4},{x:3,y:5},['#b5c5b7','#718e8b']));
  path(ctx,[['moveTo',-.2,-3.5],['quadraticCurveTo',1,-4.2,2.1,-2.4]],null,'#dce1cd',.75);ctx.restore();ctx.restore();
  path(ctx,[['moveTo',-7,2],['quadraticCurveTo',-11,-16,-3,-18]],null,'#4b6266',2.1);
  ellipse(ctx,{x:-7,y:2.8},3.2,4.1,'#9e7842');
  ellipse(ctx,{x:-6.7,y:2.3},2.4,3.1,'#c19a57');
  ctx.save();ctx.globalAlpha *= (1 - land) * (p.regulator ? 0 : 1);
  path(ctx,[['moveTo',10,7],['quadraticCurveTo',15,9,12,12],['quadraticCurveTo',1,16,-6,12],
    ['quadraticCurveTo',-18,9,-25,-7]],null,'#2a4148',1.8);
  ellipse(ctx,{x:10.5,y:7.5},2.7,2,'#334a4c');
  ctx.restore();
  ctx.restore();
}

/** 与姿态层的出光点共享尺寸：镜头中心固定在局部 (8, 0)。 */
export function drawHandTorch(ctx: CanvasRenderingContext2D, p: Point, angle: number, on: boolean) {
  ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(angle);
  path(ctx,[['moveTo',-7,-2.1],['lineTo',4.7,-2.1],['lineTo',6,-3],['lineTo',8,-3],
    ['lineTo',8,3],['lineTo',6,3],['lineTo',4.7,2.1],['lineTo',-7,2.1],['closePath']], '#263c45');
  ctx.fillStyle='#80928a';ctx.fillRect(5.1,-2.9,2.2,5.8);
  ctx.fillStyle=on?'#e9e6c8':'#738783';ctx.fillRect(7.3,-2.5,.7,5);
  line(ctx,[{x:-5,y:-1.4},{x:3,y:-1.4}],'#5e7679',.6);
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

function drawLandTowel(ctx, p, options: any) {
  const land=clamp01(options.landBlend||0); if(land<.01)return;
  ctx.save();ctx.globalAlpha*=land;
  // 岸上局部−X为向下，两端自然垂在胸前；入水时交给独立水流布带。
  const c=p.chest,n=p.neck;
  path(ctx,[['moveTo',n.x-2,n.y+2],['quadraticCurveTo',c.x+7,c.y+9,c.x-22,c.y+11],
    ['lineTo',c.x-23,c.y+16],['quadraticCurveTo',c.x+9,c.y+16,n.x+3,n.y+5],['closePath']], '#dfe2d3');
  path(ctx,[['moveTo',n.x-3,n.y-7],['quadraticCurveTo',c.x+4,c.y-10,c.x-16,c.y-9],
    ['lineTo',c.x-18,c.y-4],['quadraticCurveTo',c.x+7,c.y-4,n.x+1,n.y-3],['closePath']], '#c7d1c6');
  line(ctx,[add(c,-20,12.4),add(c,-22,12.4)],'#f0eee0',.65);
  ctx.restore();
}

export function drawLaotangArt(ctx: CanvasRenderingContext2D, pose: any, options: any = {}) {
  const p = pose;
  const time = options.time ?? 0, effort = pose.effort ?? 0;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const farHip=add(p.hip,0,-2.6), nearHip=add(p.hip,-1,3.8);
  const farShoulder=add(p.chest,1,-5), nearShoulder=add(p.chest,-1,2.5);
  leg(ctx,farHip,p.farKnee,p.farAnkle,p.farToe,true,p.farFootAngle);
  arm(ctx,farShoulder,p.farElbow,p.farHand,true,p.reach||0);
  leg(ctx,nearHip,p.nearKnee,p.nearAnkle,p.nearToe,false,p.nearFootAngle);
  // 衣服与装备先回到躯干坐标绘制，再整体弯腰；不能直接拉扯原来沿+X的布片控制点。
  const bodyFrame = getLaotangBodyFrame(p, options.landBlend || 0, options.bcdInflation || 0, time);
  const inverse = (q: Point): Point => {const x=q.x-p.hip.x,y=q.y-p.hip.y,c=Math.cos(bodyFrame.angle),s=Math.sin(bodyFrame.angle);return {x:p.hip.x+x*c+y*s,y:p.hip.y-x*s+y*c};};
  const bodyPose = {...p,chest:inverse(p.chest),neck:inverse(p.neck)};
  ctx.save();ctx.translate(p.hip.x,p.hip.y);ctx.rotate(bodyFrame.angle);ctx.translate(-p.hip.x,-p.hip.y);
  drawBCDBladder(ctx,bodyPose,options);
  torso(ctx,bodyPose,time,effort,options);
  ctx.restore();
  head(ctx,p,time,options);
  arm(ctx,nearShoulder,p.nearElbow,p.nearHand,false,p.reach||0);
  drawLandTowel(ctx,p,options);
  // 毛巾绕过后颈，近端压住肩部，在颈根固定而非悬空的飘带。
  path(ctx,[['moveTo',p.neck.x-2,p.neck.y-8],['quadraticCurveTo',p.neck.x-6,p.neck.y-3,p.chest.x-3,p.chest.y-5],
    ['lineTo',p.chest.x-5,p.chest.y-1],['quadraticCurveTo',p.neck.x-1,p.neck.y+2,p.neck.x+2,p.neck.y-4],['closePath']], '#d3d9cc');
  const torch = options.flashlight;
  if (torch) drawHandTorch(ctx, torch.point, torch.angle, options.flashlightOn !== false);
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
