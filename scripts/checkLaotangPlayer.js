// Isolated kinematic contract checks; gameplay effects are exercised separately
// by checkLaotangPlayerBrowser.js against the actual running game.
const fs = require('fs'), path = require('path'), ts = require('typescript'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../src'), cache = new Map();
const player = { x: 200, y: 500, vx: 0, vy: 0, angle: 0, targetAngle: 0, animTime: 4,
    regulatorAnim: { active: false }, carryItemAnim: { active: false }, welcomeArmsAnim: { active: false } };
const state = { screen: 'mazeRescue', interaction: { task: null }, semiAutoDrive: { effort: .7 }, manualDrive: { leftKickStrength: 0, rightKickStrength: 0 }, fishBump: { timer: 0 }, mazeRescue: null, rope: { ropes: [], links: [], current: {} } };
const world = { landBlend: 0, walkPhase: 0, facing: 1, resting: false };
let workPose, collision = () => false;
function load(file) {
    if (file === 'core/state') return { state, player };
    if (file === 'core/config') return { CONFIG: { driveMode: 'semiAuto', mazeRescue: { npcStunHoldDuration: 1 } } };
    if (file === 'logic/Interaction') return { getInteractionWorkPose: () => workPose };
    if (file === 'world/continuous/Geometry') return { activeWorld: () => true, world: () => world, groundAt: () => 543, circleCollision: (...args) => collision(...args) };
    if (file === 'logic/RescueLink') return { getRescueWorkPose: () => undefined };
    if (file === 'logic/OxygenTank') return { getOxygenInstallPose: () => undefined };
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    const source = fs.readFileSync(path.join(root, file + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('exports', 'require', code)(exports, name => load(path.posix.normalize(path.posix.join(path.posix.dirname(file), name))));
    return exports;
}
const moduleRig = load('render/LaotangPlayer');
const sample = () => moduleRig.getPlayerRig();
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (x, y) => ({ x, y });
const angleDelta = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function finite(value) {
    if (typeof value === 'number') assert(Number.isFinite(value), 'Every numeric pose field is finite');
    else if (value && typeof value === 'object') for (const child of Object.values(value)) finite(child);
}
function segmentDistance(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return distance(p, point(a.x + dx * t, a.y + dy * t));
}
const report = { poses: 0, interactions: 0, maxBottleMiss: 0, maxScissorMiss: 0, checks: [] };

for (const land of [0, .25, .5, .75, 1]) for (const heading of [-Math.PI, -2.3, -1.57, -.8, 0, .8, 1.57, 2.3, Math.PI]) for (const time of [0, 1, 4.1, 12.7]) {
    world.landBlend = land; world.facing = Math.cos(heading) < 0 ? -1 : 1; player.angle = heading; player.animTime = time;
    moduleRig.rememberPlayerFacing();
    const r = sample(); finite(r); report.poses++;
    assert(Math.abs(r.flip) === 1 && r.pose.turnWidth === 1, 'Turning preserves the full side silhouette');
    for (const p of [point(0, 0), point(51, 18), point(-70, 6)]) assert(distance(r.toLocal(r.toWorld(p)), p) < 1e-8, 'Flipped transforms remain exact inverses');
    for (const side of ['near', 'far']) {
        const p = r.pose, ankle = p[side + 'Ankle'], knee = p[side + 'Knee'], toe = p[side + 'Toe'];
        const shin = Math.atan2(ankle.y - knee.y, ankle.x - knee.x), foot = Math.atan2(toe.y - ankle.y, toe.x - ankle.x);
        assert(angleDelta(shin, foot) > .48, 'Foot has a visible ankle angle instead of extending the shin');
        assert(distance(ankle, toe) > 8, 'A shoe has a distinct toe beyond the ankle');
    }
    assert(distance(r.torch, r.toWorld(point(r.flashlight.point.x + Math.cos(r.flashlight.angle) * 8, r.flashlight.point.y + Math.sin(r.flashlight.angle) * 8))) < 1e-9, 'Flashlight origin is its drawn lens');
}
report.checks.push('180 water/shore/turn poses remain finite, full side profile, with bent ankle and exact attachment transforms');

world.landBlend = 1; world.facing = 1; player.angle = -Math.PI / 2; player.vx = 0;
const standing = sample();
const head = standing.toWorld(standing.pose.head), hip = standing.toWorld(standing.pose.hip);
assert(Math.abs(head.x - hip.x) < 1.5, 'Standing head stays aligned over the hips');
assert(distance(standing.pose.nearAnkle, standing.pose.farAnkle) >= 17, 'Resting stance retains a half-stride between the two shoes');
assert(standing.pose.nearHand.y > standing.pose.hip.y, 'Standing hand carries the lamp in front');
for (const side of ['near', 'far']) {
    const ankle = standing.pose[side + 'Ankle'], angle = standing.pose[side + 'FootAngle'];
    const bottom = standing.toWorld(point(ankle.x - Math.sin(angle) * 6.5, ankle.y + Math.cos(angle) * 6.5));
    assert(Math.abs(bottom.y - player.y - 43) < 2.5, 'Standing sole matches the world footReach rather than floating');
    const toe = standing.toWorld(standing.pose[side + 'Toe']), a = standing.toWorld(ankle);
    assert(Math.abs(toe.y - a.y) < .01, 'Standing shoes are level with the ground');
}
report.checks.push('Standing cloth shoes match the real 43-unit ground contact');
world.resting = true;
const resting = sample(), restingHip = resting.toWorld(resting.pose.hip);
const restingHead = resting.toWorld(resting.pose.head);
assert(restingHead.x < restingHip.x && restingHead.y < restingHip.y, 'Resting head lies on the backrest');
assert(resting.toWorld(resting.pose.nearToe).y < resting.toWorld(resting.pose.nearAnkle).y,
    'Resting feet face up and away from the seat');
world.resting = false;
report.checks.push('Upright stance, separated feet and a face-up resting pose');

world.landBlend = 0;
for (const heading of [-Math.PI, -2.4, -1.57, -.7, 0, .7, 1.57, 2.4, Math.PI]) for (const kind of ['tie', 'untie', 'cut', 'stun']) for (const progress of [0, .2, .45, .55, .595, .60, .61, .8, 1]) {
    player.angle = heading;
    workPose = { kind, progress, x: 22, y: 0, applied: progress >= (kind === 'stun' ? .60 : .61) };
    const r = sample(); finite(r); report.interactions++;
    const expected = point(player.x + Math.cos(heading) * 22, player.y + Math.sin(heading) * 22);
    assert(distance(r.work.target, expected) < 1e-7, 'Work target retains real world coordinates after side flip');
    const tool = r.tool, grip = r.toWorld(tool.point);
    assert(distance(grip, r.hands.near) < 1e-9, 'Tool stays attached to the real grasping hand');
    if (kind === 'stun' && progress === .60) {
        const bottom = r.toWorld(point(tool.point.x + Math.cos(tool.angle) * 20, tool.point.y + Math.sin(tool.angle) * 20));
        const miss = distance(bottom, expected); report.maxBottleMiss = Math.max(report.maxBottleMiss, miss);
        assert(miss < 3, 'Bottle bottom reaches the fish at the real 60% impact frame: ' + miss);
    }
    if (kind === 'cut' && progress === .61) {
        const end = r.toWorld(point(tool.point.x + Math.cos(tool.angle) * 13, tool.point.y + Math.sin(tool.angle) * 13));
        const miss = segmentDistance(expected, grip, end); report.maxScissorMiss = Math.max(report.maxScissorMiss, miss);
        assert(miss < 1.5, 'Closing blades straddle the actual cut point: ' + miss);
    }
}
report.checks.push('324 work poses preserve real targets; bottle and shears reach their impact points across headings');

workPose = undefined; player.angle = .3;
for (const [animation, action] of [['regulatorAnim', 'regulator'], ['carryItemAnim', 'pickup'], ['welcomeArmsAnim', 'installTank']]) {
    player[animation] = { active: true, timer: 25, duration: 75, itemKind: 'pocket_watch', fromX: player.x + 24, fromY: player.y + 8 };
    const r = sample(); finite(r); assert(r.pose.action === action, animation + ' selects its actual authored pose');
    player[animation].active = false;
}
state.fishBump = { timer: 26, strength: .8 }; assert.equal(sample().pose.action, 'impact'); state.fishBump.timer = 0;
world.resting = true; assert.equal(sample().pose.action, 'rest'); world.resting = false;
const fixtureBefore = JSON.stringify({ player, state, world }), before = JSON.stringify(sample());
for (let i = 0; i < 100; i++) { sample(); moduleRig.getPlayerTorch(); moduleRig.getPlayerMouth(); }
assert.equal(JSON.stringify(sample()), before, 'Repeated sampling preserves the same pose');
assert.equal(JSON.stringify({ player, state, world }), fixtureBefore, 'Sampling never writes gameplay state');
report.checks.push('Pickup, regulator, oxygen welcome, impact and rest select distinct poses; 300 reads advance nothing');

const output = path.resolve(__dirname, '../node_modules/.cache/laotang-player');
fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'kinematics-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
