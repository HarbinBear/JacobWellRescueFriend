// 真模块验证接近、触达和救援动画命中；只隔离平台画布/音频/存储。
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), ts = require('typescript');
const root = path.resolve(__dirname, '../src'), cache = new Map(), noop = () => 0;
function load(file) {
    if (file === 'world/continuous/Runtime') return { stepAirFish: () => false, moveContinuousFish: () => null, isBootingWorld: () => false };
    if (file.startsWith('audio/')) return new Proxy({}, { get: () => noop });
    if (file === 'render/Canvas') return { ctx: {}, logicW: 375, logicH: 667 };
    if (file === 'core/SaveStorage') return { saveJSON: () => true, loadJSON: () => null, removeKey: noop };
    if (cache.has(file)) return cache.get(file);
    if (!fs.existsSync(path.join(root, file + '.ts'))) file += '/index';
    const out = {}; cache.set(file, out);
    const code = ts.transpileModule(fs.readFileSync(path.join(root, file + '.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('exports', 'require', code)(out, name => load(path.posix.normalize(path.posix.join(path.posix.dirname(file), name)))); return out;
}
const core = load('core/state'), { state, player, input } = core, { CONFIG } = load('core/config');
const rescue = load('logic/RescueLink'), collision = load('logic/Collision'), rig = load('render/LaotangPlayer');
let now = 100000, touchId = 1;
CONFIG.continuousWorld = false;
function setup(distance = 70, stunned = false) {
    rescue.cancelRescueLink();
    state.screen = 'mazeRescue'; state.rope = core.createRopeState(); state.interaction = core.createInteractionState();
    state.mazeRescue = { phase: 'play', npcStunned: stunned, npcRescued: false, mazeCols: 20, mazeRows: 20, mazeTileSize: 120,
        mazeMap: Array.from({ length: 20 }, () => Array(20).fill(0)), mazeWalls: [], caveRockRoom: { x: 0, y: 0, width: 2400, height: 2400 } };
    Object.assign(player, { x: 500, y: 500, vx: 0, vy: 0, angle: 0, targetAngle: 0, animTime: 7 });
    Object.assign(state.npc, { active: true, x: 500 + distance, y: 500, vx: 0, vy: 0, angle: 0 });
    input.move = 0; input.speedUp = false; state.manualDrive.activeTouches = {};
    return state.mazeRescue;
}
function step() {
    now += 1000 / 60;
    const moved = rescue.updateRescueApproach(now), before = { x: player.x, y: player.y };
    if (!moved) { player.vx *= CONFIG.waterDrag; player.vy *= CONFIG.waterDrag; }
    if (!collision.checkMazeCollision(player.x + player.vx, player.y, state.mazeRescue)) player.x += player.vx;
    if (!collision.checkMazeCollision(player.x, player.y + player.vy, state.mazeRescue)) player.y += player.vy;
    rescue.updateRescueLink(now); player.animTime += .1;
    assert(Math.hypot(player.x - before.x, player.y - before.y) <= 1.36, '接近不能瞬移');
}
let maze = setup(); assert(rescue.beginRescueLink(touchId++, now));
assert.equal(rescue.getRescueWorkPose().phase, 'approach');
for (let i = 0; i < 10; i++) step();
assert(!maze.npcStunned); assert.equal(rescue.getRescueWorkPose().progress, 0, '距离过远不能预先计时');
while (rescue.getRescueWorkPose()?.phase === 'approach') step();
assert(Math.hypot(player.x - state.npc.x, player.y - state.npc.y) <= 28);
const stable = JSON.stringify(rescue.getRescueWorkPose());
for (let i = 0; i < 60; i++) rig.getPlayerRig();
assert.equal(JSON.stringify(rescue.getRescueWorkPose()), stable, '反复绘制不推进救援或触发命中');
while (!maze.npcStunned) step();
let pose = rig.getPlayerRig();
assert.equal(pose.tool?.kind, 'tank');
const tip = pose.toWorld({ x: pose.tool.point.x + Math.cos(pose.tool.angle) * 20, y: pose.tool.point.y + Math.sin(pose.tool.angle) * 20 });
assert(Math.hypot(tip.x - state.npc.x, tip.y - state.npc.y) < 3, '敲晕必须与真实瓶端触达NPC同步');
for (let i = 0; i < 70; i++) step();
assert(!maze.npcRescued, '同一按压不能自动接着绑绳');
assert(rescue.beginRescueLink(touchId++, now));
for (let i = 0; i < 60 && !maze.npcRescued; i++) step();
assert(maze.npcRescued, '再次持续接触可完成绑绳');
for (const angle of [Math.PI, -Math.PI / 2, Math.PI / 2]) {
    maze = setup(26); state.npc.x = player.x + Math.cos(angle) * 26; state.npc.y = player.y + Math.sin(angle) * 26;
    assert(rescue.beginRescueLink(touchId++, now));
    for (let i = 0; i < 40 && !maze.npcStunned; i++) step();
    assert(maze.npcStunned); pose = rig.getPlayerRig();
    const hit = pose.toWorld({ x: pose.tool.point.x + Math.cos(pose.tool.angle) * 20, y: pose.tool.point.y + Math.sin(pose.tool.angle) * 20 });
    assert(Math.hypot(hit.x - state.npc.x, hit.y - state.npc.y) < 3, '左/上/下目标同样必须瓶端触达');
}
maze = setup(70); assert(rescue.beginRescueLink(touchId++, now));
for (let i = 0; i < 8; i++) step();
rescue.cancelRescueLink(); for (let i = 0; i < 80; i++) step(); assert(!maze.npcStunned);
maze = setup(26); assert(rescue.beginRescueLink(touchId++, now));
now += 10000; rescue.updateRescueLink(now); assert(!maze.npcStunned, '后台暂停不能跳过动作命中');
player.x = state.npc.x - 60; rescue.updateRescueLink(now + 17);
assert.equal(rescue.getRescueWorkPose().phase, 'approach'); assert.equal(rescue.getRescueWorkPose().progress, 0);
player.x = state.npc.x - 90; rescue.updateRescueLink(now + 34); assert(!maze.npcRescueHolding);
maze = setup(70); maze.mazeWalls.push({ x: 535, y: 500, r: 30, rockPolygon: [{ x: 530, y: 470 }, { x: 540, y: 470 }, { x: 540, y: 530 }, { x: 530, y: 530 }] });
assert(!rescue.beginRescueLink(touchId++, now), '不能隔墙开始救援'); assert(state.interaction.feedback.text.includes('岩壁'));
maze = setup(70);
const strand=(a,b)=>({start:a,end:b,path:[a,b],startWall:null,endWall:null,slackFactor:0,mode:'tight'});
state.rope.ropes.push(...[-12,0,12].map(d=>strand({x:526+d,y:470},{x:526+d,y:530})), ...[-15,0,15].map(d=>strand({x:514,y:500+d},{x:538,y:500+d})));
assert(rescue.beginRescueLink(touchId++, now)); for (let i = 0; i < 40 && maze.npcRescueHolding; i++) step();
assert(!maze.npcRescueHolding && !maze.npcStunned, '绳网阻挡接近，不能穿网命中'); assert(player.x < 526);
console.log('通过：80px发起后慢游接近、28px触达再计时、真实瓶端命中、后摇与两次按压、松手/漂离取消、后台不补击、墙和绳网阻挡。');
