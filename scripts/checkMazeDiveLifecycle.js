// Regression coverage for saved-case reloads and repeated dives.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../src');
const cache = new Map(), storage = new Map();
const noop = () => 0;
const idleSystems = new Proxy({}, { get: () => noop });
let visible = false, now = 1000000;
let breathBuoyancy = 0, bcdBuoyancy = 0;
const overrides = {
    'world/continuous/Runtime': idleSystems,
    'core/SaveStorage': {
        saveJSON: (key, data) => { storage.set(key, JSON.parse(JSON.stringify(data))); return true; },
        loadJSON: key => storage.has(key) ? JSON.parse(JSON.stringify(storage.get(key))) : null,
        removeKey: key => storage.delete(key),
    },
    'audio/AudioManager': idleSystems,
    'audio/AdaptiveMusic': {
        warmUpAdaptiveMusic: noop,
        unlockAdaptiveMusic: noop,
        getAdaptiveMusicPreparation: () => ({ status: 'ready' }),
        getAdaptiveMusicClock: () => ({ playing: true }),
    },
    'story/HomeScene': idleSystems,
    'logic/Particle': idleSystems,
    'logic/BreathSystem': new Proxy({ computeBuoyancyOffset: () => breathBuoyancy }, { get: (o, key) => o[key] || noop }),
    'logic/Rope': idleSystems,
    'logic/ManualDrive': idleSystems,
    'logic/CollisionImpact': idleSystems,
    'logic/Collision': { checkMazeCollision: () => false },
    'logic/Marker': idleSystems,
    'logic/FishEnemy': { generateFishDens: () => [], updateAllFishEnemies: noop },
    'logic/Relic': { buildRelicsForMaze: () => [], resetRelicDiscoveryForDive: noop, updateRelicDiscovery: noop },
    'logic/LifeDetector': idleSystems,
    'logic/NPCPerception': { isRescueTargetVisible: () => visible },
    'logic/DecompressionSystem': idleSystems,
    'logic/BCDSystem': new Proxy({ computeBCDBuoyancyAccel: () => bcdBuoyancy }, { get: (o, key) => o[key] || noop }),
    'extraction': { onExtractionDiveStart: noop, updateCarryItemAnim: noop },
};
function compile(file, requireModule) {
    const exports = {};
    const source = ts.transpileModule(fs.readFileSync(path.join(root, file + '.ts'), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS },
    }).outputText;
    new Function('exports', 'require', source)(exports, requireModule);
    return exports;
}
function load(file) {
    if (file in overrides) return overrides[file];
    if (cache.has(file)) return cache.get(file);
    if (!fs.existsSync(path.join(root, file + '.ts'))) file += '/index';
    const result = compile(file, name => {
        // 生命周期运动断言隔离碰撞，但补给生成必须使用真实岩壁，避免测试瓶落入封闭格。
        if (file === 'logic/OxygenTank' && name === './Collision') return compile('logic/Collision', dependency =>
            load(path.posix.normalize(path.posix.join('logic', dependency))));
        return load(path.posix.normalize(path.posix.join(path.posix.dirname(file), name)));
    });
    cache.set(file, result);
    return result;
}
const originalNow = Date.now;
Date.now = () => now;
try {
    const core = load('core/state'), { state, player, input, touches } = core;
    const { CONFIG } = load('core/config');
    CONFIG.continuousWorld=false;
    assert.equal(CONFIG.driveMode, 'semiAuto');
    CONFIG.driveMode = 'auto'; // Keep legacy lifecycle assertions independent of stamina.
    CONFIG.maze.fishEnabled = false;
    CONFIG.camera.adaptiveZoom = false;
    const map = load('world/map');
    overrides['world/map'] = { ...map, generateMazeMap: seed => map.generateMazeMap(seed ?? 128473) };
    const logic = load('logic/MazeLogic'), save = load('logic/MazeSave');
    logic.resetMazeLogic();
    let maze = state.mazeRescue;
    const seed = maze.seed;
    const spawn = { x: maze.exitX, y: ((CONFIG.maze.wallThickness || 5) + 1.5) * maze.mazeTileSize };
    const rope = { path: [{ x: spawn.x, y: spawn.y }, { x: spawn.x, y: spawn.y + 100 }] };
    state.rope.ropes.push(rope);
    state.markers.push({ x: spawn.x, y: spawn.y, type: 'arrow' });
    maze.mazeExplored[8][8] = true;
    maze.npcFound = true;
    maze.npcStateObserved = true; // Legacy saves used a case-wide speech flag.
    maze.npcRescued = true;
    maze.phase = 'debrief';
    player.x = maze.npcInitX;
    player.y = maze.npcInitY;
    player.o2 = 0;
    save.saveMazeProgress();
    assert(!('npcStateObserved' in storage.get(save.MAZE_SAVE_KEY).packed.rest));
    storage.get(save.MAZE_SAVE_KEY).packed.rest.npcStateObserved = true;

    logic.resetMazeLogic(); // Reload an actual seed-based save containing death coordinates.
    maze = state.mazeRescue;
    assert.equal(maze.seed, seed);
    assert.equal(player.x, spawn.x);
    assert.equal(player.y, spawn.y);
    assert.equal(state.camera.x, spawn.x);
    assert.equal(state.camera.y, spawn.y);
    assert(maze.mazeExplored[8][8]);
    assert.equal(state.rope.ropes.length, 1);
    assert.equal(state.markers.length, 1);

    // Simulate residual controls and feedback from a failed dive after binding the NPC.
    input.move = 1; input.speedUp = true; touches.joystickId = 42;
    state.manualDrive.activeTouches[42] = {};
    Object.assign(state.semiAutoDrive, { pushStartedAt: now, remaining: .2, exhausted: true, thrusting: true, effort: 1 });
    state.manualDrive.kickDrive = 1;
    state.manualDrive.turnVisual = 1;
    state.fishBite = { active: true };
    state.flashlightOn = false;
    state.playerAttack = { active: true, cooldownTimer: 99 };
    state.fx.shake = 12; state.fx.redOverlay = 1;
    state.camera.zoom = 2; state.camera.targetZoom = 2;
    player.welcomeArmsAnim.active = true;
    maze.npcRescueHolding = true; maze.retreatHolding = true;
    maze.npcStunned = true; maze.npcStunnedAt = now;
    maze.rescueRagdoll = { joints: [] };
    maze.npcEncounterNoteAt = now - 9000;
    maze._decoBlockedRescuedWarned = true;
    maze._decoBlockedRescuedSince = now - 9000;
    maze.shoreMapOpen = true; maze.codexOpen = true;
    logic.startMazeDive('scout'); // Menu historically forced scout, even for known NPCs.
    assert.equal(maze.phase, 'diving_in');
    assert.equal(maze.npcRescued, false);
    assert.equal(state.npc.state, 'wait');
    assert.equal(input.move, 0); assert.equal(input.speedUp, false);
    assert.equal(touches.joystickId, null);
    assert.deepEqual(state.manualDrive.activeTouches, {});
    assert.equal(state.semiAutoDrive.pushStartedAt, null);
    assert.equal(state.semiAutoDrive.remaining, 1);
    assert.equal(state.semiAutoDrive.exhausted, false);
    assert.equal(state.semiAutoDrive.thrusting, false);
    assert.equal(state.semiAutoDrive.effort, 0);
    assert.equal(state.manualDrive.kickDrive, 0);
    assert.equal(state.manualDrive.turnVisual, 0);
    assert.equal(state.fishBite, null); assert.equal(state.flashlightOn, true);
    assert.equal(state.playerAttack.active, false);
    assert.equal(state.playerAttack.cooldownTimer, 0);
    assert.equal(state.fx.shake, 0); assert.equal(state.fx.redOverlay, 0);
    assert.equal(player.welcomeArmsAnim.active, false);
    assert.equal(maze.npcRescueHolding, false); assert.equal(maze.retreatHolding, false);
    assert.equal(maze.npcEncounterNoteAt, 0);
    assert.equal(maze.npcStunned, false); assert.equal(maze.npcStunnedAt, 0);
    assert.equal(maze.rescueRagdoll, null);
    assert.equal(maze._decoBlockedRescuedWarned, false);
    assert.equal(maze._decoBlockedRescuedSince, 0);
    assert.equal(maze.shoreMapOpen, false); assert.equal(maze.codexOpen, false);
    assert.equal(player.o2, player.o2Max); assert(player.o2 > 0);
    assert.equal(player.x, spawn.x); assert.equal(player.y, spawn.y);
    assert.equal(state.camera.zoom, 1); assert.equal(state.camera.targetZoom, 1);
    now += 701; logic.updateMaze();
    for (let i = 0; i < 90 + 60; i++) logic.updateMaze();
    assert.equal(maze.phase, 'play');
    logic.updateMaze(); // A stale tether used to drag the player toward the previous death location here.
    assert.equal(player.x, spawn.x); assert.equal(player.y, spawn.y);

    // Legacy observation flags and known NPC positions must not suppress this dive's first speech.
    visible = true;
    logic.updateMaze();
    const firstNote = maze.npcEncounterNoteAt;
    assert.equal(firstNote, now);
    now += 10000; visible = false; logic.updateMaze();
    visible = true; logic.updateMaze();
    assert.equal(maze.npcEncounterNoteAt, firstNote, 'Reentering view during one dive must not repeat speech');
    logic.returnToShore();
    logic.startMazeDive('rescue');
    assert.equal(maze.npcEncounterNoteAt, 0);
    maze.phase = 'play';
    now += 1000; visible = false; logic.updateMaze();
    assert.equal(maze.npcEncounterNoteAt, 0, 'Speech waits for an actual encounter');
    visible = true; logic.updateMaze();
    assert.equal(maze.npcEncounterNoteAt, now, 'The next dive must speak again');
    assert(maze.mazeExplored[8][8]);
    assert.equal(state.rope.ropes.length, 1);
    assert.equal(state.markers.length, 1);

    // Exercise the real menu touch dispatch with real reset/start callbacks.
    const handlers = {};
    global.wx = {
        onTouchStart: fn => { handlers.start = fn; }, onTouchMove: noop,
        onTouchEnd: fn => { handlers.end = fn; }, onTouchCancel: noop,
    };
    const menuRect = { id: 'dive', x: 0, y: 0, w: 100, h: 100, enabled: true };
    const inputModule = compile('core/input', name => {
        if (name === './state') return core;
        if (name === './config') return { CONFIG };
        if (name === '../render/RenderMenu') return { getMenuButtonRects: () => [menuRect] };
        if (name === '../logic/RescueLink') return load('logic/RescueLink');
        return idleSystems;
    });
    let selectedType;
    inputModule.initInput(noop, noop, logic.resetMazeLogic, noop, kind => {
        selectedType = kind; logic.startMazeDive(kind);
    });
    state.screen = 'menu';
    const touch = { identifier: 1, clientX: 50, clientY: 50 };
    handlers.start({ touches: [touch], changedTouches: [touch] });
    handlers.end({ touches: [], changedTouches: [touch] });
    assert.equal(selectedType, 'rescue');
    assert.equal(state.mazeRescue.phase, 'diving_in');
    assert.equal(state.mazeRescue.npcRescued, false);
    assert.equal(player.x, spawn.x); assert.equal(player.y, spawn.y);
    // Real touch handlers: cancel a short wind-up, stun, release, then bind.
    const casualty = state.mazeRescue;
    casualty.phase = 'play';
    player.x = state.npc.x - 27; player.y = state.npc.y;
    state.camera.x = state.npc.x; state.camera.y = state.npc.y;
    state.camera.swayX = state.camera.swayY = 0;
    const contact = { identifier: 91, clientX: CONFIG.screenWidth / 2, clientY: CONFIG.screenHeight / 2 };
    const press = () => handlers.start({ touches: [contact], changedTouches: [contact] });
    const release = () => handlers.end({ touches: [], changedTouches: [contact] });
    const link = load('logic/RescueLink');
    const holdFrames = frames => { for (let i = 0; i < frames; i++) { now += 1000 / 60; link.updateRescueLink(); } };
    press(); player.vx = 9; player.vy = -9;
    const contactX = player.x, contactY = player.y;
    breathBuoyancy = .35; bcdBuoyancy = .65;
    input.move = 0; input.speedUp = true;
    state.manualDrive.activeTouches[92] = {};
    now += 200; logic.updateMaze();
    assert.notEqual(player.x, contactX, 'Stun hold preserves inertia');
    assert.notEqual(player.y, contactY, 'Stun hold does not pin the diver');
    assert(Math.abs(player.vy - (-9 * CONFIG.waterDrag + breathBuoyancy + bcdBuoyancy)) < 1e-9, 'Both buoyancy systems remain active during the stun hold');
    assert.equal(input.speedUp, true); assert(92 in state.manualDrive.activeTouches, 'Holding the casualty preserves other movement controls');
    breathBuoyancy = bcdBuoyancy = 0;
    release();
    assert.equal(casualty.npcStunned, false, 'Releasing a short hold cancels the bonk');
    press(); holdFrames(35);
    assert.equal(casualty.npcStunned, true); assert.equal(casualty.npcRescued, false);
    now += 2000; link.updateRescueLink();
    assert.equal(casualty.npcRescued, false, 'The same press cannot automatically bind after stunning');
    release(); press();
    player.vx = player.vy = 0;
    const bindingY = player.y;
    breathBuoyancy = .35; bcdBuoyancy = .65;
    now += 200; logic.updateMaze();
    assert.equal(player.y, bindingY + 1, 'Binding hold also preserves breath and BCD buoyancy');
    assert.equal(casualty.npcRescued, false);
    // Drifting away cancels the hold, even when its timer would have completed.
    player.x = state.npc.x + CONFIG.maze.npcRescueRange + 1;
    now += 810; link.updateRescueLink(); release();
    assert.equal(casualty.npcRescueHolding, false); assert.equal(casualty.npcRescued, false);
    breathBuoyancy = bcdBuoyancy = 0;
    player.x = state.npc.x - 27; player.y = state.npc.y;
    state.camera.x = state.npc.x; state.camera.y = state.npc.y;
    state.camera.swayX = state.camera.swayY = 0;
    press(); holdFrames(49); release();
    assert.equal(casualty.npcRescued, true); assert.equal(state.npc.state, 'limp');
    save.saveMazeProgress();
    const savedRest = storage.get(save.MAZE_SAVE_KEY).packed.rest;
    for (const field of ['npcStunned', 'npcStunnedAt', 'rescueRagdoll']) assert(!(field in savedRest));
    logic.startMazeDive('scout');
    assert.equal(casualty.npcStunned, false); assert.equal(casualty.rescueRagdoll, null);
    // Consume a real generated tank, then verify both same-session and saved-case restocks.
    const oxygen = load('logic/OxygenTank');
    const expectedTanks = JSON.parse(JSON.stringify(casualty.oxygenTanks));
    assert(expectedTanks.length > 1, 'Seed fixture generates oxygen supplies');
    const tank = casualty.oxygenTanks[0];
    player.x = tank.x; player.y = tank.y; player.o2 = 30;
    assert(oxygen.startInstallTank(tank.id));
    for (let i = 0; i <= Math.ceil(CONFIG.oxygenTank.installDuration * 60); i++) oxygen.updateOxygenTanks();
    assert.equal(tank.consumed, true);
    assert.equal(oxygen.startInstallTank(tank.id), false, 'Cannot reuse a tank in the same dive');
    assert.deepEqual(casualty.consumedTankIds, [tank.id]);
    casualty.oxygenTanks[1].holdProgress = .5;
    casualty.oxygenTanks[1].isBeingInstalled = true;
    logic.returnToShore();
    logic.startMazeDive('scout');
    assert.deepEqual(casualty.oxygenTanks, expectedTanks, 'Next dive restores every original tank and clears installation progress');
    assert.deepEqual(casualty.consumedTankIds, []);
    assert.deepEqual(casualty.oxygenFeedback.flyingTanks, []);
    assert.equal(casualty.oxygenFeedback.floatText, null);
    const restockedTank = casualty.oxygenTanks.find(t => t.id === tank.id);
    player.x = restockedTank.x; player.y = restockedTank.y;
    assert(oxygen.startInstallTank(tank.id), 'The same tank can be collected again next dive');
    save.saveMazeProgress();
    const packedRest = storage.get(save.MAZE_SAVE_KEY).packed.rest;
    assert(!('consumedTankIds' in packedRest), 'Per-dive tank consumption is not persisted');
    packedRest.consumedTankIds = expectedTanks.map(t => t.id); // Legacy save: all tanks depleted.
    logic.resetMazeLogic();
    assert.deepEqual(state.mazeRescue.oxygenTanks, expectedTanks, 'Legacy depleted tanks also respawn in their original places');
    assert.deepEqual(state.mazeRescue.consumedTankIds, []);
    // Actual compact HUD press feeds the existing retreat completion lifecycle.
    logic.startMazeDive('scout');
    state.mazeRescue.phase = 'play'; state.npc.active = false;
    const hud = compile('render/HUDTopLeft', name => {
        if (name === '../core/UILayout') return load('core/UILayout');
        if (name === '../core/state') return core;
        if (name === '../core/config') return { CONFIG };
        return idleSystems;
    });
    hud.initMazeHUDTopLeft();
    const retreat = load('core/UILayout').getUILayout().retreat;
    assert(hud.handleHUDTouchStart(900, retreat.x, retreat.y));
    assert(state.mazeRescue.retreatHolding, 'Compact left-hand button starts retreat');
    now += CONFIG.maze.retreatHoldDuration * 1000 + 50;
    logic.updateMaze();
    assert.equal(state.mazeRescue.phase, 'surfacing', 'Holding the compact button completes the existing safe-return flow');
    hud.handleHUDTouchEnd(900, retreat.x, retreat.y);
    assert.equal(state.mazeRescue.retreatHolding, false);

    console.log('通过：旧档死亡坐标归位、绑绳后重新下潜无回拉、操作/反馈状态清理、同次发现不重复台词、下次首次发现重播、案件进度保留、主菜单一键下潜触摸流程。');
    console.log('通过：同次下潜气瓶只用一次、下次原位全量刷新、安装进度和反馈清理、旧档消耗记录兼容。');
} finally {
    Date.now = originalNow;
    delete global.wx;
}
