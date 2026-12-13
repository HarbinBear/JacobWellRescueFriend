// 走真实动作、绳网、连续岸坡与存档。时钟固定到 60Hz，存储在内存，不读写玩家数据。
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), ts = require('typescript');
const root = path.resolve(__dirname, '../src'), modules = new Map(), storage = new Map();
const silent = new Proxy({}, { get: () => () => 0 });
const rig = new Set(['render/LaotangPlayer', 'render/LaotangPose', 'render/LaotangShorePose', 'render/InteractionPose']);
let failedKey, clock = 100000;
const game = {}, wx = { getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 1 }) };
class TestDate extends Date { static now() { return clock; } }
const logger = { ...console, error(...args) {
    if (failedKey && args[1]?.message === '备份写入失败') console.log('已触发模拟的备份写入失败。');
    else console.error(...args);
} };
function load(file) {
    if (file.startsWith('audio/') || file.startsWith('render/') && !rig.has(file)) return silent;
    if (file === 'core/SaveStorage') return {
        saveJSON(key, value) {
            if (key === failedKey) return false;
            storage.set(key, JSON.stringify(value));
            return true;
        },
        loadJSON: key => JSON.parse(storage.get(key) || 'null'), removeKey: key => storage.delete(key),
    };
    if (!fs.existsSync(path.join(root, file + '.ts'))) file += '/index';
    if (modules.has(file)) return modules.get(file);
    const out = {};
    modules.set(file, out);
    const js = ts.transpileModule(fs.readFileSync(path.join(root, file + '.ts'), 'utf8'),
        { compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('exports', 'require', 'GameGlobal', 'wx', 'Date', 'console', js)(out,
        name => load(path.posix.join(path.posix.dirname(file), name)), game, wx, TestDate, logger);
    return out;
}
const { state, player, input } = load('core/state'), { CONFIG } = load('core/config');
const runtime = load('world/continuous/Runtime'), geometry = load('world/continuous/Geometry');
const { quoteCatch, deliverCatch } = load('world/continuous/FishTrade');
const { GEAR } = load('world/continuous/Expedition');
const save = load('world/continuous/WorldSave'), { registerContinuousFish } = load('world/continuous/FishIdentity');
const { createFishEnemy } = load('logic/FishEnemy'), { pickActionTarget } = load('logic/ActionTargets');
const { beginActionInteraction, beginRopeInteraction } = load('logic/Interaction');
const { aimRopeAnchor } = load('logic/RopeWheel'), rope = load('logic/Rope');
load('extraction/core/ExtractionState').ensureExtractionState();
CONFIG.continuousWorld = true;
CONFIG.karst.geometryMode = 'volume';
CONFIG.driveMode = 'auto';
CONFIG.bcd.initialFillMode = 'neutral';
CONFIG.breath.buoyancyEnabled = false;
runtime.enterContinuousWorld(() => {
    state.mazeRescue = { ...load('world/map').generateMazeMap(26110941), oxygenTanks: [], relics: [], maxDepthAllowed: 120 };
    state.npc.active = false;
});
const w = geometry.world();
state.fishEnemies = [];
function spawn(kind, x, y) {
    const fish = createFishEnemy(x, y, x, y, 120, kind);
    Object.assign(fish, { vx: 0, vy: 0, angle: 0, targetAngle: 0 });
    state.fishEnemies.push(...registerContinuousFish([fish]));
    return fish;
}
function tick() { clock += 1000 / 60; runtime.tickWorld(); }
function perform(started) {
    assert(started);
    for (let i = 0; i < 200 && state.interaction.task; ++i) tick();
    assert(!state.interaction.task && state.interaction.feedback?.success, state.interaction.feedback?.text);
}
const forbidden = () => assert.fail('无效报价不得结算');
const point = (x, y) => ({ x, y });
const harness = fish => {
    assert(rope.placeRopeAt({ fish, point: point(fish.x, fish.y) }));
    assert(rope.placeRopeAt({ self: true, point: rope.playerRopePoint() }));
};

// 敲晕、绑鱼、系腰、向左游回浅滩。沿途不改鱼的位置或牵引状态。
const empty = save.captureWorld();
function tow(kind, distance, price) {
    save.restoreWorld(empty);
    Object.assign(w, { grounded: false, wet: 1, headWet: true, landBlend: 0, panel: null });
    Object.assign(player, { x: w.originX - 140, y: w.surfaceY + 72, angle: 0, targetAngle: 0, o2: 100 });
    load('logic/BCDSystem').resetBCDSystem();
    const fish = spawn(kind, player.x + distance, player.y);
    perform(beginActionInteraction(pickActionTarget(0).target));
    assert(fish.stunFrames > 0);
    perform(beginRopeInteraction(aimRopeAnchor(0).target.anchor));
    assert(fish.bound);
    perform(beginRopeInteraction({ self: true, point: rope.playerRopePoint() }));
    assert.equal(quoteCatch(), null);
    Object.assign(input, { targetAngle: -Math.PI + .44, move: 1, speedUp: true });
    for (let i = 0; i < 400 && !quoteCatch(); ++i) tick();
    input.move = 0;
    assert.equal(quoteCatch()?.price, price, kind);
    assert(fish.x < w.originX - 170);
    return fish;
}
tow('shoal', 29, 30);
tow('piranha', 44, 65);
tow('rammer', 62, 85);
tow('provoked', 53, 110);
const first = tow('curious', 44, 45), initial = quoteCatch();
assert.equal(initial.name, '好奇鱼');
const before = w.expedition.coins;
const docked = save.captureWorld();
runtime.quickReturnToShore();
assert.equal(quoteCatch(), null);
assert.equal(deliverCatch(initial.id, forbidden), false);
assert.equal(state.fishEnemies[0], first);
assert.equal(w.expedition.coins, before);
save.restoreWorld(docked);
assert.equal(deliverCatch(initial.id, forbidden), false, '读档后即使数字 ID 相同也必须重新报价');
const restored = state.fishEnemies[0], offer = quoteCatch();
for (const changes of [{ x: player.x + 201 }, { y: w.surfaceY + 47 }, { dead: true }, { bound: false }]) {
    const values = { ...restored };
    Object.assign(restored, changes);
    assert.equal(deliverCatch(offer.id, forbidden), false);
    Object.assign(restored, values);
}
runtime.openCamp();
assert(runtime.tradeFish(offer.id));
assert.equal(deliverCatch(offer.id, forbidden), false);
save.restoreWorld(save.readWorldSnapshot());
assert.equal(w.expedition.coins, before + offer.price);
assert.equal(w.expedition.fishSold, 1);
assert.equal(state.fishEnemies.length, 0);
assert.equal(state.rope.links.length, 0);
assert(runtime.upgrade('tank'));
save.restoreWorld(save.readWorldSnapshot());
assert.equal(w.expedition.coins, before + offer.price - GEAR.tank.cost[0]);
assert.equal(player.o2Max, GEAR.tank.value[1]);
assert.equal(player.o2, player.o2Max);
runtime.closeWorldPanel();
console.log('通过：五种鱼水下敲晕、绑绳牵引至浅滩、快返拒收、过期报价拒收、交货、购买气瓶及续档。');

// 两张网各困住一条鱼。第一条鱼连着两根腰绳和一根尚在放置的绳；
// 第三条鱼单独系在腰上，第一条成交后才能报出它的价格。
function net(x, y) {
    const strand = (start, end) => ({ start, end, path: [start, end], mode: 'tight', slackFactor: 0 });
    return [
        ...[-30, -15, 0, 15, 30].map(d => strand(point(x - 90, y + d), point(x + 90, y + d))),
        ...[-40, -20, 0, 20, 40].map(d => strand(point(x + d, y - 75), point(x + d, y + 65))),
    ];
}
function trapped(x, y) {
    const fish = spawn('rammer', x - 1, y - 59);
    fish.angle = Math.PI / 2;
    for (let i = 0; i < 48 && rope.getRopeContact(fish)?.kind !== 'snag'; i++) {
        rope.updateRopeMotion();
        const from = point(fish.x, fish.y);
        fish.vy = 4.5;
        fish.y += fish.vy;
        rope.resolveWovenRopeContact(fish, from, CONFIG.fishEnemy.size * .48, point(0, fish.vy), () => true);
    }
    assert.equal(rope.getRopeContact(fish)?.kind, 'snag');
    return fish;
}
const left = [w.originX - 156, w.surfaceY + 40], right = [w.originX + 180, w.surfaceY + 210];
const nets = state.rope.ropes = [...net(...left), ...net(...right)];
const wanted = trapped(...left), untouched = trapped(...right), silver = spawn('shoal', player.x + 84, player.y);
wanted.bound = silver.bound = true;
harness(wanted);
harness(wanted);
harness(silver);
assert(rope.placeRopeAt({ fish: wanted, point: point(wanted.x, wanted.y) }));
const deal = quoteCatch(), { links, current } = state.rope;
assert.equal(deal?.name, '盾首鳗');
assert.equal(deal.price, 85);
assert(save.saveWorldProgress());
const snapshot = save.readWorldSnapshot(), netState = rope.captureFishNetState();
assert.equal(netState.contacts.length, 2);
for (failedKey of [save.WORLD_BACKUP_KEY, save.WORLD_SAVE_KEY]) {
    assert.equal(runtime.tradeFish(deal.id), false);
    assert.equal(state.rope.links, links);
    assert.equal(state.rope.current, current);
    assert(state.rope.active);
    assert.deepEqual(quoteCatch(), deal);
    assert.deepEqual(rope.captureFishNetState(), netState);
    assert.deepEqual(save.readWorldSnapshot(), snapshot);
    assert.deepEqual(w.expedition, snapshot.world.expedition);
}
failedKey = null;
assert(runtime.tradeFish(deal.id));
assert.equal(deliverCatch(deal.id, forbidden), false);
assert.equal(state.rope.ropes, nets);
assert.equal(rope.getRopeContact(wanted), null);
assert.equal(rope.getRopeContact(untouched)?.kind, 'snag');
assert.deepEqual(rope.captureFishNetState().contacts, netState.contacts.filter(c => c.fishId === untouched.worldId));
assert(!state.rope.active && !state.rope.current.startAttachment);
assert.equal(state.rope.links.length, 1);
assert.equal(state.rope.links[0], links[2]);
assert.equal(quoteCatch().name, '银鳞鱼');
save.restoreWorld(save.readWorldSnapshot());
assert.equal(w.expedition.coins, snapshot.world.expedition.coins + deal.price);
assert.equal(w.expedition.fishSold, 2);
assert(!state.fishEnemies.some(f => f.worldId === wanted.worldId));
assert.equal(rope.getRopeContact(state.fishEnemies.find(f => f.worldId === untouched.worldId))?.kind, 'snag');
assert.equal(quoteCatch()?.price, 30);
console.log('通过：备份/主档写入失败完整回滚、同鱼多条牵引与活动绳清理、其他腰绳及网捕续档不受影响。');
