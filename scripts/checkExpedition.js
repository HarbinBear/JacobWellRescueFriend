// 真实游戏入口、半自动操控、岸水物理和存档。模拟设备时钟及 wx 存储，隔离渲染和声音。
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), ts = require('typescript');
const root = path.resolve(__dirname, '../src'), modules = new Map(), storage = new Map(), game = {};
const silent = new Proxy({}, { get: () => () => 0 });
const rig = new Set(['render/LaotangPlayer', 'render/LaotangPose', 'render/LaotangShorePose', 'render/InteractionPose']);
let clock = 100000, reject, rng;
class TestDate extends Date { static now() { return clock; } }
const math = Object.create(Math);
math.random = () => rng.next();
const wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 1 }),
    setStorageSync(key, data) {
        if (reject?.(key, data)) throw Error('模拟写满');
        storage.set(key, data);
    },
    getStorageSync: key => storage.get(key) || '',
    removeStorageSync: key => storage.delete(key),
};
const logger = {
    log() {},
    warn(...args) { if (!reject) console.warn(...args); },
    error(...args) { if (!reject) console.error(...args); },
};
function load(file) {
    if (file.startsWith('audio/') || file.startsWith('render/') && !rig.has(file)) return silent;
    if (!fs.existsSync(path.join(root, file + '.ts'))) file += '/index';
    if (modules.has(file)) return modules.get(file);
    const out = {};
    modules.set(file, out);
    const js = ts.transpileModule(fs.readFileSync(path.join(root, file + '.ts'), 'utf8'),
        { compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('exports', 'require', 'GameGlobal', 'wx', 'Date', 'Math', 'console', js)(out,
        name => load(path.posix.join(path.posix.dirname(file), name)), game, wx, TestDate, math, logger);
    return out;
}
rng = new (load('core/SeededRandom').SeededRandom)(75031);
const { state, player, input } = load('core/state'), { CONFIG } = load('core/config');
const runtime = load('world/continuous/Runtime'), geometry = load('world/continuous/Geometry');
const { world } = geometry, progress = () => world().expedition, clone = value => JSON.parse(JSON.stringify(value));
const { SITES, GEAR, RESERVE, ORE_PRICE, SAND_PRICE, stat, gate, complete, value, freshExpedition,
    drain, surge, bonus, isSand } = load('world/continuous/Expedition');
const { survey, nextCore, guidePoint, surveyTarget } = load('world/continuous/SurveyRoute');
const { worldSegmentClear } = load('world/continuous/Routes');
const save = load('world/continuous/WorldSave'), { WORLD_SAVE_KEY, WORLD_BACKUP_KEY } = save;
const { updateSemiAutoJoystick, releaseSemiAutoDrive } = load('logic/SemiAutoDrive');
const bcd = load('logic/BCDSystem');
const { resetMazeLogic } = load('logic/MazeLogic');
const extraction = load('extraction/core/ExtractionState').ensureExtractionState();
function tick(n = 1) {
    for (let i = 0; i < n; i++) { clock += 1000 / 60; runtime.tickWorld(); }
}

// 每帧仅给摇杆输入。扣掉小段惯性，使急转弯时能及时收力，始终沿游戏实际指引游动。
function steer(target) {
    const angle = Math.atan2(target.y - player.y - player.vy * 15, target.x - player.x - player.vx * 15);
    updateSemiAutoJoystick(Math.cos(angle) * 45, Math.sin(angle) * 45);
}
function dive(targetTubes, revisit = false) {
    const w = world(), p = progress(), { site } = p;
    runtime.depart();
    assert(w.headWet && !runtime.atCamp());
    assert.equal(player.o2, stat(p, 'tank'));
    assert.equal(runtime.sellOre(), false);
    assert.equal(runtime.craftReserve(), false);
    assert.equal(runtime.upgrade('tank'), false);
    const entered = w.elapsed;
    if (revisit) {
        assert(!nextCore(w));
        assert.equal(surveyTarget(w), survey(w).cores.at(-1));
    }
    const arrived = () => revisit ? p.sample : p.tubes >= targetTubes;
    let surgeFrames = 0;
    while (!arrived() && !runtime.atCamp() && w.elapsed - entered < 80) {
        steer(guidePoint(w, surveyTarget(w)));
        const { o2 } = player, reserve = p.reserve;
        tick();
        const depth = geometry.depthMeters(player.y), rate = drain(p, depth, w.elapsed, input.move > 0);
        // 呼吸等额外消耗可以让净耗气超过环境基线。备用气会在同帧补入，需反算回来。
        if (w.headWet) assert(o2 + (reserve - p.reserve) * RESERVE - player.o2 >= rate / 60 - 1e-7);
        if (site === 2 && depth > 10) assert(rate > drain(p, 10, w.elapsed, true));
        if (surge(p, depth, w.elapsed) && input.move > 0) {
            assert(rate > drain(p, depth, w.elapsed, false));
            surgeFrames++;
        }
    }
    releaseSemiAutoDrive();
    const depth = geometry.depthMeters(player.y).toFixed(1);
    assert(arrived(), SITES[site].name + ' 未游抵岩芯，当前位置 ' + depth + ' 米');
    if (site === 3) assert(surgeFrames > 0);
    assert(player.o2 < player.o2Max && player.o2 > 0);
    assert.equal(p.tubes, targetTubes);
    assert.equal(new Set(p.cargo).size, p.cargo.length);
    assert(p.cargo.length > 0 && p.cargo.length <= stat(p, 'bag'));
    assert.equal(p.sample, revisit);
    console.log(SITES[site].name, depth + ' 米', (w.elapsed - entered).toFixed(1) + ' 秒', '剩余气量', Math.round(player.o2),
        revisit ? '复测取样' : '岩芯 ' + p.tubes);
}
function swimBack(inflate = false) {
    const w = world(), { site, coins, returns, cores } = clone(progress()), entered = w.elapsed;
    assert(progress().sample && !surveyTarget(w));
    while (!runtime.atCamp() && w.elapsed - entered < 80) {
        if (inflate) {
            const { volumeL } = bcd.getBCDRuntime();
            bcd.setBCDInflate(volumeL < 2.1);
            bcd.setBCDDeflate(volumeL > 2.3);
        }
        steer(guidePoint(w, survey(w).cores[0], true));
        tick();
    }
    releaseSemiAutoDrive();
    bcd.releaseBCDControls();
    assert(runtime.atCamp());
    assert(!progress().sample);
    assert.deepEqual(progress().cores, cores);
    assert.equal(progress().coins, coins + bonus(site));
    returns[site]++;
    assert.deepEqual(progress().returns, returns);
    console.log(SITES[site].name, '复测游回浅滩', (w.elapsed - entered).toFixed(1) + ' 秒', '奖励', bonus(site));
    const paid = clone(progress());
    tick(10);
    assert.deepEqual(progress(), paid);
    resume();
    assert.deepEqual(progress(), paid);
}
function checkRoute() {
    const p = progress(), s = SITES[p.site], w = world(), route = survey(w);
    assert.equal(state.mazeRescue.seed, s.seed);
    assert.deepEqual(route.cores.map(d => geometry.depthMeters(d.y)), s.depths);
    for (const [i, node] of route.path.entries()) {
        assert(!geometry.circleCollision(node.x, node.y, 18), s.name + ' 通道过窄');
        if (i) assert(worldSegmentClear(route.path[i - 1], node, 18), s.name + ' 穿过岩壁');
    }
    for (const d of route.deposits) {
        const at = route.path[d.step];
        assert(Math.hypot(at.x - d.x, at.y - d.y) <= GEAR.probe.value[0] && worldSegmentClear(at, d, 1));
    }
}
function resume() {
    const snapshot = clone(progress()), { x, y, o2 } = player;
    assert(runtime.exitContinuousWorld());
    runtime.resumeContinuousWorld();
    assert.deepEqual(progress(), snapshot);
    assert.deepEqual([player.x, player.y, player.o2], [x, y, o2]);
}
function travel(site) {
    const before = clone(progress());
    runtime.openCamp('sites');
    runtime.selectSite(site);
    assert(runtime.confirmSite());
    assert.equal(runtime.confirmSite(), false);
    assert.deepEqual(progress(), { ...before, site });
    assert.equal(player.o2Max, stat(progress(), 'tank'));
    checkRoute();
}
function blocked(site) {
    assert(gate(progress(), site));
    runtime.openCamp('sites');
    runtime.selectSite(site);
    assert.equal(world().panel, 'sites');
    assert.equal(runtime.confirmSite(), false);
    runtime.closeWorldPanel();
}
function unload(reward) {
    const { coins, ore, sand, cargo, site, tubes, cores, returns } = clone(progress());
    const minerals = survey(world()).deposits.filter(d => cargo.includes(d.id));
    runtime.quickReturnToShore();
    assert(runtime.atCamp());
    const p = progress();
    assert.equal(p.ore, ore + minerals.filter(d => d.kind === 'ore').length);
    assert.equal(p.sand, sand + minerals.filter(d => d.kind === 'sand').length);
    assert.equal(p.coins, coins + reward);
    assert.equal(p.cores[site], cores[site] + tubes);
    assert(!p.cargo.length && !p.tubes && !p.sample);
    assert.deepEqual(p.returns, returns);
    const paid = clone(p);
    runtime.quickReturnToShore();
    assert.deepEqual(progress(), paid, '双击回岸不可重复发奖');
    assert.deepEqual(save.readWorldSnapshot().world.expedition, paid);
}
function sell() {
    const { coins, ore, sand } = progress();
    assert(runtime.sellOre());
    assert.equal(runtime.sellOre(), false);
    assert.equal(value(progress()), 0);
    assert.equal(progress().coins, coins + ore * ORE_PRICE + sand * SAND_PRICE);
}
function upgrade(key) {
    const { coins, gear } = progress(), level = gear[key];
    assert(runtime.upgrade(key));
    assert.equal(progress().coins, coins - GEAR[key].cost[level]);
    assert.equal(stat(progress(), key), GEAR[key].value[level + 1]);
    assert.equal(player.o2Max, stat(progress(), 'tank'));
}
function failedWrite(action, fails) {
    const before = clone(progress()), { o2, o2Max } = player, seed = state.mazeRescue.seed;
    let attempted = false;
    reject = (key, data) => fails(key, data) && (attempted = true);
    try { assert.equal(action(), false); } finally { reject = null; }
    assert(attempted, '必须真正触发存储拒写');
    assert.equal(state.mazeRescue.seed, seed);
    assert.deepEqual(progress(), before);
    assert.deepEqual([player.o2, player.o2Max], [o2, o2Max]);
    assert.deepEqual(save.readWorldSnapshot().world.expedition, before);
}
function noFreeCargo() {
    const before = clone(progress());
    runtime.depart();
    tick(15);
    assert.deepEqual(progress().cargo, [], '井口不可在不移动时刷矿');
    runtime.quickReturnToShore();
    assert.deepEqual(progress(), before);
}

extraction.coins = 5000;
extraction.consumables.airTankL = 3;
state.story2.nightIndex = 6;
assert(load('extraction/core/ExtractionSave').saveExtractionProgress());
const legacy = new Map(storage);
resetMazeLogic();
assert.equal(CONFIG.karst.geometryMode, 'volume');
assert.deepEqual(progress(), freshExpedition());
assert.equal(state.extraction.consumables.airTankL, 3);
assert.equal(runtime.upgrade('probe'), false);
assert.equal(runtime.craftReserve(), false);
checkRoute();
blocked(1);
noFreeCargo();

// 带着货物和未交付的岩芯原位续档。拒绝非法数量及跨站跳关，允许无新字段的旧快照。
dive(1);
assert.equal(progress().cargo.length, stat(progress(), 'bag'));
resume();
const carrying = save.readWorldSnapshot(), old = clone(carrying);
delete old.world.expedition;
assert(save.validSnapshot(old));
for (const patch of [{ site: 3 }, { coins: -1 }, { tubes: 2 }, { cargo: [0, 0] }, { cargo: [1000] },
    { sample: true }, { returns: [1, 0, 0, 0] },
    { reserve: 3 }, { cores: [0, 1, 0, 0] }, { gear: { tank: 4, probe: 0, bag: 1 } }]) {
    const bad = clone(carrying);
    Object.assign(bad.world.expedition, patch);
    assert(!save.validSnapshot(bad), JSON.stringify(patch));
    storage.set(WORLD_SAVE_KEY, JSON.stringify(bad));
    storage.set(WORLD_BACKUP_KEY, JSON.stringify(carrying));
    assert.deepEqual(save.readWorldSnapshot(), carrying);
}
storage.set(WORLD_SAVE_KEY, JSON.stringify(carrying));
tick(3);
assert.deepEqual(progress(), carrying.world.expedition);
unload(SITES[0].reward);
const firstClear = save.readWorldSnapshot();
blocked(1);
assert(progress().ore >= 2);
for (const key of [WORLD_SAVE_KEY, WORLD_BACKUP_KEY]) {
    for (const action of [runtime.sellOre, runtime.craftReserve, () => runtime.upgrade('tank')]) {
        failedWrite(action, target => target === key);
    }
}
upgrade('tank');
const oreBefore = progress().ore;
assert(runtime.craftReserve());
assert.equal(progress().ore, oreBefore - 2);
assert.equal(progress().reserve, 1);
if (value(progress())) sell();
console.log('通过旧装备隔离、存档校验与备份恢复、原位续档、满袋采芯、重复操作和交易拒写回滚。');

// 换图先保存当前地点，再保存新地点，任一次失败都必须保留当前进度。
for (const step of [1, 2]) {
    runtime.openCamp('sites');
    runtime.selectSite(1);
    let writes = 0;
    failedWrite(runtime.confirmSite, key => key === WORLD_SAVE_KEY && ++writes === step);
}
travel(1);
dive(1);
player.o2 = player.o2Max * .2;
tick();
assert.equal(progress().reserve, 0);
assert(Math.abs(player.o2 - player.o2Max * .2 - RESERVE) < 1);
unload(0);
assert.equal(progress().cores[1], 1);
assert(!complete(progress()));
blocked(2);
resume();
const banked = clone(progress());
dive(1);
player.o2 = .001;
tick();
assert(runtime.atCamp());
assert.deepEqual(progress(), { ...banked, trips: banked.trips + 1 });
assert.equal(player.o2, player.o2Max);
resume();
dive(1);
unload(SITES[1].reward);
assert(complete(progress()));
blocked(2);
sell();
upgrade('bag');
upgrade('probe');
console.log('通过切站拒写、分趟交付、备用气自动消耗、缺氧回岸只丢未交货物。');

travel(2);
dive(2);
assert.equal(progress().cargo.length, stat(progress(), 'bag'));
unload(SITES[2].reward);
blocked(3);
upgrade('tank');
assert(runtime.craftReserve());
sell();
travel(3);
dive(3);
unload(SITES[3].reward);
assert(SITES.every((_, i) => complete(progress(), i)));
resume();
assert(runtime.craftReserve());
sell();
upgrade('tank');
upgrade('probe');
upgrade('probe');
assert.equal(runtime.upgrade('probe'), false);
noFreeCargo();
dive(0, true);
swimBack(true);

// 重新进入第一站，游到原岩芯位置不得重发奖励，水下换图不能把货物偷偷带上岸。
travel(0);
assert(!nextCore(world()));
dive(0, true);
unload(0);
const finished = clone(progress()), previousSeed = state.mazeRescue.seed;
dive(0, true);
runtime.openWorldNavigation();
runtime.requestNextWorld();
assert(runtime.startNextContinuousWorld());
assert.notEqual(state.mazeRescue.seed, previousSeed);
assert.deepEqual(progress(), finished);
resume();
for (const [key, data] of legacy) assert.equal(storage.get(key), data, '旧经济档不得覆盖');
assert.equal(state.extraction.coins, 5000);
assert.equal(state.extraction.consumables.airTankL, 3);
console.log('通过四站调查、装备生效、通关重访和水下换图。');

// 从首站首次交货的档案分支复跑。不改矿袋容量或余额，靠重复采集支付采集器升级。
storage.set(WORLD_SAVE_KEY, JSON.stringify(firstClear));
runtime.resumeContinuousWorld();
sell();
let revenue = 0;
for (let level = 0; level < GEAR.probe.value.length; ++level) {
    if (level) upgrade('probe');
    dive(0, true);
    const cargo = progress().cargo, sand = cargo.filter(isSand).length, ore = cargo.length - sand;
    const price = ore * ORE_PRICE + sand * SAND_PRICE;
    assert.equal(ore, 2, '满袋后保留制作备用气所需的两颗荧石');
    assert.equal(sand, 1);
    assert(price >= revenue, '升级采集器不应降低沿同一路径采集的矿物总价');
    revenue = price;
    if (level === 1) {
        resume();
        swimBack();
    } else if (level === 3) {
        const { coins, returns } = clone(progress());
        runtime.returnToShoreAfterDeath();
        assert(!progress().sample);
        assert.deepEqual(progress().returns, returns);
        assert.equal(progress().coins, coins);
        assert.equal(value(progress()), 0);
        resume();
        break;
    } else unload(0);
    assert.equal(value(progress()), price);
    sell();
}
assert.deepEqual(progress().returns, [1, 0, 0, 0]);
console.log('通过同路线四档采集器收益、金砂换位、复测途中续档、亲自游回发奖、快返和遇险不计次。');

// 老版本的连续世界没有调查记录。保留原有位置和地图，经济从零开始。
storage.set(WORLD_SAVE_KEY, JSON.stringify(old));
runtime.resumeContinuousWorld();
assert.deepEqual(progress(), freshExpedition());
assert.equal(state.mazeRescue.seed, old.seed);
assert.deepEqual([player.x, player.y], [old.player.x, old.player.y]);
assert(save.saveWorldProgress());
assert.deepEqual(save.readWorldSnapshot().world.expedition, freshExpedition());
