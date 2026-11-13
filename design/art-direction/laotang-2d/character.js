// 老唐的二维分层绘制。所有关节点来自 motion.js，绘制不推进模拟时间。
// 设计单位：全身约 170，头约 24；朝右，背朝上。无外部图片、模型或运行库。
const TAU = Math.PI * 2;
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const add = (p, x, y) => ({ x: p.x + x, y: p.y + y });
const normal = (a, b) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
};
const offset = (p, n, d) => add(p, n.x * d, n.y * d);

function path(ctx, commands, fill, stroke, width = 1) {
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
    ['quadraticCurveTo', bl.x, bl.y, ...Object.values(mix(bl, cl, .4))],
    ['lineTo', cl.x, cl.y], ['lineTo', cr.x, cr.y],
    ['lineTo', ...Object.values(mix(br, cr, .4))],
    ['quadraticCurveTo', br.x, br.y, right.x, right.y],
    ['lineTo', ar.x, ar.y], ['quadraticCurveTo', a.x + n1.x * 2, a.y + n1.y * 2, al.x, al.y],
    ['closePath']
  ], gradient(ctx, offset(b, nm, -widths[1]), offset(b, nm, widths[1]), colors));
  return { n1, n2, nm };
}

function fin(ctx, ankle, toe, time, effort, far) {
  const a = Math.atan2(toe.y - ankle.y, toe.x - ankle.x);
  ctx.save(); ctx.translate(ankle.x, ankle.y); ctx.rotate(a);
  // 脚踝与脚背留在裤脚和脚蹼之间，不能让小腿直接接叶片。
  path(ctx, [['moveTo', -2, -3.4], ['lineTo', 7, -3], ['quadraticCurveTo', 11, -3, 13, .8],
    ['lineTo', 11, 3.9], ['lineTo', 3, 3.5], ['lineTo', -2, 2.8], ['closePath']], far ? '#8d9388' : '#b3ad95');
  const flutter = Math.sin(time * 5.7 - ankle.x * .045) * (1.1 + effort * 2.1);
  path(ctx, [['moveTo', 7, -3], ['quadraticCurveTo', 16, -5, 29, -5 + flutter],
    ['lineTo', 31, 4.4 + flutter], ['quadraticCurveTo', 21, 5, 11, 3.7],
    ['quadraticCurveTo', 6, 1.5, 7, -3], ['closePath']],
  gradient(ctx, { x: 10, y: -4 }, { x: 15, y: 6 }, far ? ['#294347', '#162c33'] : ['#3d5558', '#1b3039']));
  path(ctx, [['moveTo', 12, -2.1], ['quadraticCurveTo', 22, -2.5, 29, -2.5 + flutter]], null, far ? '#3f5351' : '#66766f', .7);
  path(ctx, [['moveTo', 3, -3.6], ['quadraticCurveTo', 1.2, .1, 4, 3.5]], null, '#283e42', 1.7);
  ctx.restore();
}

function leg(ctx, hip, knee, ankle, toe, far, time, effort) {
  const cuff = mix(knee, ankle, .77);
  const colors = far ? ['#334e64', '#253e55', '#1d3349'] : ['#57748b', '#3a5673', '#263e58'];
  fabricLimb(ctx, hip, knee, cuff, [7.6, 5.9, 4.2], colors);
  const n = normal(knee, ankle), nk = normal(hip, knee);
  const skinTop = mix(knee, ankle, .82);
  path(ctx, [['moveTo', ...Object.values(offset(cuff, n, -3.6))], ['lineTo', ...Object.values(offset(ankle, n, -2.7))],
    ['lineTo', ...Object.values(offset(ankle, n, 2.7))], ['lineTo', ...Object.values(offset(cuff, n, 3.6))], ['closePath']], far ? '#939889' : '#b9b39b');
  const rollBottom = mix(knee, ankle, .85);
  path(ctx, [['moveTo', ...Object.values(offset(cuff, n, -4.3))], ['lineTo', ...Object.values(offset(rollBottom, n, -4.4))],
    ['lineTo', ...Object.values(offset(rollBottom, n, 4.4))], ['lineTo', ...Object.values(offset(cuff, n, 4.3))], ['closePath']], far ? '#526879' : '#81929a');
  line(ctx, [offset(rollBottom, n, -4.1), offset(rollBottom, n, 4.1)], far ? '#263e50' : '#415a70', .8);
  line(ctx, [offset(mix(hip, knee, .5), nk, -5.2), offset(knee, nk, -3.2), offset(mix(knee, cuff, .3), n, -3.5)], far ? '#3a5265' : '#61798b', .65);
  line(ctx, [offset(knee, nk, 3), add(knee, -2, 0), offset(mix(knee, cuff, .17), n, 2.8)], far ? '#213a4e' : '#2e4862', .8);
  fin(ctx, ankle, toe, time, effort, far);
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
  path(ctx, [['moveTo', ...Object.values(offset(cuff, n, -3.7))], ['lineTo', ...Object.values(offset(mix(elbow, wrist, .85), n, -3.6))],
    ['lineTo', ...Object.values(offset(mix(elbow, wrist, .85), n, 3.6))], ['lineTo', ...Object.values(offset(cuff, n, 3.7))], ['closePath']], far ? '#496171' : '#7b8d98');
  line(ctx, [mix(cuff, wrist, .1), wrist], far ? '#909386' : '#b5ad92', 4.5);
  line(ctx, [add(elbow, -2, -1), add(elbow, 2, 2), add(elbow, 5, 1)], far ? '#28465a' : '#3c566c', .9);
  hand(ctx, elbow, wrist, far, grasp);
}

function ribbon(ctx, origin, time, effort, far, current, projection = 1) {
  const points = [], length = (far ? 53 : 66) * Math.max(.08, projection);
  const flow = .6 + effort * .4;
  for (let i = 0; i <= 16; i++) {
    const s = i / 16;
    // 行波从肩传到尾端；根部固定，末端在波峰后滞后摆动。
    const wave = Math.sin(time * (2.1 + effort * .5) - s * 6.1 + (far ? 1.4 : 0));
    const water = current ? Math.sin(time * .93 - s * 3.8) * 4 * s : 0;
    points.push({ x: origin.x - s * length,
      y: origin.y - Math.sin(s * Math.PI * .75) * (9 + flow * 8) + wave * (1 + s * s * 5.5) + water,
      w: (far ? 2.1 : 3.5) * (1 - s * .22) });
  }
  const top = [], bottom = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], n = normal(points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]);
    top.push(offset(p, n, p.w)); bottom.push(offset(p, n, -p.w));
  }
  ctx.beginPath(); ctx.moveTo(top[0].x, top[0].y);
  top.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  bottom.reverse().forEach(p => ctx.lineTo(p.x, p.y)); ctx.closePath();
  ctx.fillStyle = gradient(ctx, add(origin, 0, -21), add(origin, 0, 5), far ? ['#b1c0bd', '#809899'] : ['#f0eee0', '#c8d2cb', '#9faeaa']); ctx.fill();
  line(ctx, top.slice(1), far ? '#b6c5c1' : '#f2f1e4', .65);
  const end = points[16], pre = points[15], n = normal(pre, end);
  for (let i = -1; i <= 1; i++) line(ctx, [offset(end, n, i), add(offset(end, n, i), -1.5, -.1)], far ? '#a5b7b3' : '#dedfd2', .45);
}

function torso(ctx, p, time, effort) {
  const h = p.hip, c = p.chest, n = p.neck;
  const hem = Math.sin(time * 2.7 - 1.3) * (1 + effort * 1.7);
  // 小气瓶躲在背侧，保留工装肩部的轮廓。
  ctx.save(); ctx.translate(c.x - 8, c.y - 12); ctx.rotate(-.13);
  path(ctx, [['moveTo', -24, -5], ['quadraticCurveTo', -28, -2.2, -24, 3.2], ['lineTo', 5, 3.2],
    ['quadraticCurveTo', 11, 0, 5, -5], ['closePath']], gradient(ctx, {x:0,y:-5},{x:0,y:4},['#9cafad','#638386','#39565f']));
  line(ctx, [{x:-16,y:-5.4},{x:-16,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:2,y:-5.4},{x:2,y:3.4}], '#3d5963', 2.4);
  line(ctx, [{x:8,y:-1},{x:13,y:-1},{x:13,y:2}], '#45616a', 2.3);
  ctx.restore();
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

function head(ctx, p, time) {
  const h = p.head, n = p.neck;
  fabricLimb(ctx, add(n,-5,1), n, add(h,-7,4), [4.5,4.4,4.6], ['#9ca69b','#b7b29a','#8a9286']);
  ctx.save();ctx.translate(h.x,h.y);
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
  path(ctx,[['moveTo',-10,-3],['lineTo',8,-4]],null,'#30494e',1.8);
  ctx.save();ctx.translate(10,-3.5);ctx.rotate(.09);
  ellipse(ctx,{x:0,y:0},4.6,6.3,'#293e43');
  ellipse(ctx,{x:.6,y:-.2},3.3,4.9,gradient(ctx,{x:-3,y:-4},{x:3,y:5},['#b5c5b7','#718e8b']));
  path(ctx,[['moveTo',-.2,-3.5],['quadraticCurveTo',1,-4.2,2.1,-2.4]],null,'#dce1cd',.75);ctx.restore();
  path(ctx,[['moveTo',-7,2],['quadraticCurveTo',-11,-16,-3,-18]],null,'#4b6266',2.1);
  ellipse(ctx,{x:-7,y:2.8},3.2,4.1,'#9e7842');
  ellipse(ctx,{x:-6.7,y:2.3},2.4,3.1,'#c19a57');
  path(ctx,[['moveTo',10,7],['quadraticCurveTo',15,9,12,12],['quadraticCurveTo',1,16,-6,12],
    ['quadraticCurveTo',-18,9,-25,-7]],null,'#2a4148',1.8);
  ellipse(ctx,{x:10.5,y:7.5},2.7,2,'#334a4c');
  ctx.restore();
}

function drawProfile(ctx, pose, options = {}) {
  // 转身只投影骨骼距离，保留衣服和头的横截面；不能把整张人物压成一条线。
  const p = { ...pose }, projection = pose.turnWidth ?? 1;
  for (const [key, value] of Object.entries(pose)) {
    if (value && typeof value === 'object' && 'x' in value) p[key] = { x: value.x * projection, y: value.y };
  }
  const time = options.time ?? 0, effort = pose.effort ?? 0;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const farHip=add(p.hip,0,-2.6), nearHip=add(p.hip,-1,3.8);
  const farShoulder=add(p.chest,1,-5), nearShoulder=add(p.chest,-1,2.5);
  leg(ctx,farHip,p.farKnee,p.farAnkle,p.farToe,true,time,effort);
  arm(ctx,farShoulder,p.farElbow,p.farHand,true,p.reach||0);
  ribbon(ctx,add(p.neck,-5,-4),time,effort,true,options.current,projection);
  leg(ctx,nearHip,p.nearKnee,p.nearAnkle,p.nearToe,false,time,effort);
  torso(ctx,p,time,effort);
  head(ctx,p,time);
  arm(ctx,nearShoulder,p.nearElbow,p.nearHand,false,p.reach||0);
  // 毛巾绕过后颈，近端压住肩部，在颈根固定而非悬空的飘带。
  ribbon(ctx,add(p.neck,-3,-6),time,effort,false,options.current,projection);
  path(ctx,[['moveTo',p.neck.x-2,p.neck.y-8],['quadraticCurveTo',p.neck.x-6,p.neck.y-3,p.chest.x-3,p.chest.y-5],
    ['lineTo',p.chest.x-5,p.chest.y-1],['quadraticCurveTo',p.neck.x-1,p.neck.y+2,p.neck.x+2,p.neck.y-4],['closePath']], '#d3d9cc');
  if (p.action !== 'reach' && p.action !== 'rescue') {
    const hand=p.nearHand;
    ctx.save();ctx.translate(hand.x+3,hand.y);ctx.rotate(-.09);
    ctx.fillStyle='#2b4148';ctx.fillRect(-3,-1.5,12,4.7);
    ctx.fillStyle='#84958a';ctx.fillRect(7,-2.4,4,6.4);
    ctx.fillStyle='#efedce';ctx.fillRect(10,-1.6,1.8,4.8);ctx.restore();
  }
  if(options.debug) {
    const bones=[['hip','chest'],['chest','neck'],['neck','head'],['chest','farElbow'],['farElbow','farHand'],['chest','nearElbow'],['nearElbow','nearHand'],['hip','farKnee'],['farKnee','farAnkle'],['farAnkle','farToe'],['hip','nearKnee'],['nearKnee','nearAnkle'],['nearAnkle','nearToe']];
    ctx.globalAlpha=.8;bones.forEach(([a,b])=>line(ctx,[p[a],p[b]],'#d8dd93',.6));
    new Set(bones.flat()).forEach(key=>ellipse(ctx,p[key],1.35,1.35,'#f0d89b'));
  }
  ctx.restore();
}

// 回身中段单独画正面缩身姿态。侧身与正面交接，避免整体横向压扁后消失。
// 这是二维的补间视图，正反面共用对称轮廓，因此跨过换向点不跳帧。
function drawTurnFront(ctx, pose, options) {
  const time = options.time ?? 0;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const sway=Math.sin(time*1.6)*.8;
  for(const side of [-1,1]) {
    const hip={x:side*5,y:17},knee={x:side*18,y:33},ankle={x:side*22,y:13},toe={x:side*24,y:5};
    leg(ctx,hip,knee,ankle,toe,side===-1,time,.25);
  }
  // 两条毛巾尾端从肩后散开，随转身向两侧折叠。
  for(const side of [-1,1]) {
    ctx.save();ctx.scale(side,1);
    path(ctx,[['moveTo',8,-13],['quadraticCurveTo',22,-25+sway,35,-21+sway],['lineTo',36,-17+sway],
      ['quadraticCurveTo',22,-20+sway,10,-8],['closePath']],side===1?'#dce2d6':'#bdcbc4');ctx.restore();
  }
  path(ctx,[['moveTo',-9,-12],['quadraticCurveTo',-17,-5,-13,12],['lineTo',-10,22],
    ['quadraticCurveTo',0,25,10,22],['lineTo',13,12],['quadraticCurveTo',17,-5,9,-12],['closePath']],
  gradient(ctx,{x:-14,y:0},{x:14,y:8},['#405e77','#6c8597','#405e77']));
  for(const side of [-1,1]) {
    const shoulder={x:side*10,y:-6},elbow={x:side*23,y:8},wrist={x:side*14,y:19};
    arm(ctx,shoulder,elbow,wrist,side===-1,1);
    line(ctx,[{x:side*4,y:4},{x:side*10,y:4}], '#8b9ba2',.65);
  }
  line(ctx,[{x:0,y:-6},{x:0,y:22}], '#8c9c9e',.75);
  for(let i=0;i<3;i++)ellipse(ctx,{x:0,y:i*5+4},.8,.8,'#bfc1aa');
  ellipse(ctx,{x:0,y:-16},5,8,'#a8ac98');
  path(ctx,[['moveTo',-10,-15],['quadraticCurveTo',-6,-11,0,-10],['quadraticCurveTo',6,-11,10,-15],
    ['lineTo',11,-10],['quadraticCurveTo',4,-3,0,-5],['quadraticCurveTo',-4,-3,-11,-10],['closePath']], '#dce0d3');
  ctx.save();ctx.translate(0,-27);
  ellipse(ctx,{x:0,y:0},11.3,14.4,gradient(ctx,{x:-12,y:0},{x:12,y:0},['#9ca692','#c5bea3','#9ca692']));
  path(ctx,[['moveTo',-11,0],['quadraticCurveTo',-15,-13,-5,-16],['quadraticCurveTo',0,-18,5,-16],
    ['quadraticCurveTo',15,-13,11,0],['lineTo',8,-7],['quadraticCurveTo',0,-11,-8,-7],['closePath']],
    gradient(ctx,{x:0,y:-17},{x:0,y:0},['#ebeee1','#becdc8']));
  for(const side of [-1,1]) {
    ellipse(ctx,{x:side*11.5,y:2},2.4,3.5,'#bc9453');
    ellipse(ctx,{x:side*5.5,y:0},5,5.8,'#2b4348');
    ellipse(ctx,{x:side*5.5,y:-.2},3.7,4.4,'#9cae9f');
  }
  line(ctx,[{x:-2,y:-1},{x:2,y:-1}],'#2b4348',1.8);
  ellipse(ctx,{x:0,y:9},3.1,2,'#324a4d');ctx.restore();
  ctx.fillStyle='#b7b79c';ctx.fillRect(-4.5,10,9,6.5);
  ctx.fillStyle='#43595a';ctx.fillRect(-3,11.5,6,3);
  ctx.restore();
}

export function drawCharacter(ctx, pose, options = {}) {
  const t = Math.max(0,Math.min(1,(.55-(pose.turnWidth??1))/.43));
  const frontal = t*t*(3-2*t);
  if(frontal<1){ctx.save();ctx.globalAlpha*=1-frontal;drawProfile(ctx,pose,options);ctx.restore();}
  if(frontal>0){ctx.save();ctx.globalAlpha*=frontal;drawTurnFront(ctx,pose,options);ctx.restore();}
}
