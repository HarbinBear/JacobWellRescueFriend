const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const close = (a, b) => assert(Math.abs(a - b) < 1e-8);
const { load } = require('./adaptiveAudioModules');

function compile(file, dependencies) {
    const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file + '.ts'), 'utf8'),
        { compilerOptions: { target: ts.ScriptTarget.ES2016, module: ts.ModuleKind.CommonJS } }).outputText;
    const exports = {};
    new Function('exports', 'require', code)(exports, name => {
        assert(name in dependencies, 'Missing dependency ' + name);
        return dependencies[name];
    });
    return exports;
}

async function check() {
    const CONFIG = { lifeDetector: { enabled: true, music: {
        enabled: true, variant: 'undertow', eventCues: true, cueVolume: 0.8, volume: 0.78, hysteresis: 0.03,
    } }, audio: { bgmVolume: 1, sfxVolume: 1 }, maze: { npcRescueRange: 80 }, lightRange: 400, fov: 90,
        bShowNpcFlashLight: false };
    const state = { screen: 'mazeRescue', audio: { muted: false },
        mazeRescue: { phase: 'play', npcRescued: false, npcFound: true, mazeTileSize: 80,
            mazeMap: Array.from({ length: 20 }, () => Array(10).fill(0)), mazeWalls: [] },
        npc: { active: true, x: 100, y: 1000 }, flashlightOn: true,
        camera: { x: 50, y: 1000, zoom: 1, swayX: 0, swayY: 0 } };
    const player = { x: 0, y: 1000, angle: 0 };
    const baseDeps = { '../core/config': { CONFIG }, '../core/state': { state, player } };
    const perception = compile('logic/NPCPerception', { '../core/state': { state },
        '../core/WindowMetrics': { getWindowMetrics: () => ({ windowWidth: 375, windowHeight: 667 }) } });
    assert(perception.isRescueTargetVisible());
    state.mazeRescue.mazeMap[12][1] = 2;
    state.flashlightOn = false; player.angle = Math.PI;
    assert(perception.isRescueTargetVisible(), '入镜不受岩石、手电或朝向限制');
    state.npc.x = 250;
    assert(perception.isRescueTargetVisible(), '超出160px发现范围但身体进入画面边缘，仍授权高潮');
    state.npc.x = 270;
    assert(!perception.isRescueTargetVisible());
    state.camera.vx = 1;
    assert(perception.isRescueTargetVisible(0.4), '在下一拍前预判身体入镜');
    close(perception.rescueTargetEntrySeconds(), (270 - 50 - 219.5) / 60);
    state.camera.vx = 20;
    assert(!perception.isRescueTargetVisible(1.1));
    assert(Number.isFinite(perception.rescueTargetEntrySeconds()), '高速穿过视口，不能只查终点');
    state.camera.vx = 1;
    state.npc.y = 1400; state.camera.vy = -1;
    assert.equal(perception.rescueTargetEntrySeconds(), Infinity, '斜向运动另一轴背离视口不误判');
    state.npc.y = 1000; state.camera.vy = 0;
    state.camera.vx = -1;
    assert(!perception.isRescueTargetVisible(0.4), '镜头反向运动撤销预判');
    state.camera.vx = 0;
    state.camera.zoom = 0.5;
    assert(perception.isRescueTargetVisible(), '视口按实际缩放计算');
    state.camera.zoom = 1;
    state.camera.x = -500;
    assert(!perception.isRescueTargetVisible(), '历史已发现不授权画面外高潮');
    state.camera.x = 50; state.npc.x = 100;

    const sources = [], parameters = [];
    const ctx = { currentTime: 10, state: 'running', destination: {},
        createGain() { const node = { gain: { value: 0, cancelScheduledValues() {}, setValueAtTime() {},
            linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; parameters.push(node); return node; },
        createBuffer(channels, length, rate) { const data = new Float32Array(length); return {
            duration: length / rate, getChannelData: () => data, data }; },
        createBufferSource() { const source = { connect() {}, start(at) { this.started = at; },
            stop(at) { this.stopped = at === undefined ? ctx.currentTime : at; },
            disconnect() { this.disconnected = true; } }; sources.push(source); return source; },
    };
    const lifecycle = {};
    global.wx = { createWebAudioContext: () => ctx, onHide: fn => lifecycle.hide = fn, onShow: fn => lifecycle.show = fn };
    const score = load('AdaptiveScore');
    let visible = false, predicted = false, generatedTracks = 0;
    const music = compile('audio/AdaptiveMusic', { ...baseDeps,
        './AdaptiveScore': { ...score, renderStemAsync: async (stem, variant) => {
            generatedTracks++;
            const pcm = new Float32Array(score.SCORE.sampleRate * score.SCORE.duration);
            pcm[0] = Object.keys(score.VARIANTS).indexOf(variant) + 1;
            return pcm;
        } }, './AdaptiveMusicEngine': load('AdaptiveMusicEngine'), './AdaptiveCues': load('AdaptiveCues'),
        '../logic/NPCPerception': { isRescueTargetVisible: () => visible, rescueTargetEntrySeconds: () => visible ? 0 : predicted ? .8 : Infinity } });
    const tick = () => music.updateAdaptiveMusic({ active: true, currentIntensity: 1 });
    const settle = () => new Promise(resolve => setImmediate(resolve));
    music.unlockAdaptiveMusic(); await settle();
    assert.equal(music.isAdaptiveMusicReady(), false, '菜单手势只解锁，不生成音轨');
    const expedition = compile('audio/ExpeditionCues', { './AdaptiveScore': score, './AdaptiveMusic': music });
    CONFIG.lifeDetector.music.enabled = false;
    CONFIG.audio.sfxVolume = .65;
    for (const name of ['sample', 'core', 'trade', 'upgrade', 'depart', 'complete', 'lost', 'supply']) {
        const count = sources.length;
        expedition.playExpeditionCue(name);
        assert.equal(sources.length, count + 1, '不依赖救援音乐或目标入镜 ' + name);
        const pcm = sources[count].buffer.data;
        assert(pcm[0] === 0 && pcm[pcm.length - 1] === 0, '首尾回到零点 ' + name);
        const peak = pcm.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
        const rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
        assert(peak < .65 && rms > .03 && rms < .1, '短音动态范围 ' + name);
    }
    assert.equal(generatedTracks, 0, '合成音效不会触发乐谱生成');
    assert.equal(parameters[parameters.length - 1].gain.value, .65);
    assert.equal(sources.filter(s => !s.disconnected).length, 4, '同时最多播放四个短音');
    expedition.playExpeditionCue('sample');
    assert.equal(sources[sources.length - 1].buffer, sources[0].buffer, '重复拾取复用已生成的采样');
    state.audio.muted = true; tick();
    assert(sources.every(s => s.disconnected), '静音立即丢弃所有尾音');
    expedition.playExpeditionCue('trade');
    assert.equal(sources.length, 9);
    state.audio.muted = false;
    expedition.playExpeditionCue('complete');
    lifecycle.hide();
    expedition.playExpeditionCue('depart');
    assert.equal(sources.length, 10);
    assert(sources.every(s => s.disconnected), '后台终止播放且不排队补播');
    lifecycle.show();
    CONFIG.audio.sfxVolume = 1;
    CONFIG.lifeDetector.music.enabled = true;
    console.log('通过：八类潜水与营地音效、动态范围、复用、并发上限、静音/后台。');
    music.warmUpAdaptiveMusic(); await settle();
    assert(music.isAdaptiveMusicReady());
    assert.equal(music.getAdaptiveMusicPreparation().status, 'ready');
    assert.equal(generatedTracks, 12);
    music.warmUpAdaptiveMusic();music.warmUpAdaptiveMusic();await settle();
    assert.equal(generatedTracks, 12, '同一版缓存复用，不每次下水重新生成');
    ctx.state = 'suspended';
    assert.equal(music.getAdaptiveMusicPreparation().status, 'locked', '合成完成仍须等音频解锁');
    ctx.state = 'running';
    state.mazeRescue.phase = 'tape_rewind'; tick();
    assert.equal(sources.filter(s => s.buffer && s.buffer.duration === 16).length, 0, '倒带期间不能启动音乐');
    state.mazeRescue.phase = 'tape_play'; state.mazeRescue.tapePlaybackStarted = false; tick();
    assert.equal(sources.filter(s => s.buffer && s.buffer.duration === 16).length, 0, '播放键尚未按下，不能启动音乐');
    state.mazeRescue.tapePlaybackStarted = true; tick();
    assert.equal(sources.filter(s => s.buffer && s.buffer.duration === 16).length, 0, '旧播放演出也不能启动音乐');
    state.mazeRescue.phase = 'play';
    const nearbyX = state.npc.x;
    state.npc.x = 2000; tick();
    assert.equal(sources.filter(s => s.buffer && s.buffer.duration === 16).length, 0, '刚入水远离目标时完全静默');
    assert.equal(state.mazeRescue.tapeNowPlayingAt, undefined);
    state.npc.x = nearbyX; tick();
    assert.equal(sources.filter(s => s.buffer && s.buffer.duration === 16).length, 12, '接近目标后才启动同步的十二轨');
    ctx.currentTime += .1; tick();
    assert(state.mazeRescue.tapeNowPlayingAt > 0, '曲名等可听时钟起音后才显示');
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 4);
    predicted = true; tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 5);
    assert.equal(music.getAdaptiveMusicClock().requestedMood, 'found');
    assert(music.getAdaptiveMusicClock().entryWaitSeconds <= 1.325);
    predicted = false; tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 4);
    assert.equal(music.getAdaptiveMusicClock().requestedMood, 'search', '未实际入镜，预判失败回到寻找');
    visible = true; tick(); tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 5);
    const cues = name => sources.filter(s => Math.abs(s.buffer.duration - load('AdaptiveCues').CUE_SECONDS[name]) < 1e-8);
    assert.equal(cues('found').length, 0, '主题展开本身作为发现反馈，不压低高潮另放提示音');
    visible = false; tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 5, '短暂出镜保持，避免边缘抖动');
    ctx.currentTime += .13; tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 4, '持续出镜撤掉五级');
    visible = true; tick();
    assert.equal(music.getAdaptiveMusicClock().requestedMood, 'found', '入镜后主题状态保持');
    state.mazeRescue.npcStunned = true; tick(); tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 0, '敲晕时已停舞，入镜保持也不能再次推高音乐');
    assert.equal(music.getAdaptiveMusicClock().requestedMood, 'return');
    assert.equal(cues('secured').length, 0, '敲晕不能提前播放绑绳成功声');
    state.mazeRescue.npcRescued = true; visible = false; tick(); tick();
    assert.equal(cues('secured').length, 1);
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 0);
    assert.equal(music.getAdaptiveMusicClock().requestedMood, 'return');
    state.npc.x = 2000; tick();
    assert(sources.filter(s => s.buffer.duration === 16).every(s => s.stopped !== undefined), '带上目标也不能在远处保留常驻音乐');
    state.npc.x = nearbyX; tick();
    state.mazeRescue.phase = 'failed'; tick(); tick();
    assert.equal(cues('secured')[0].stopped, ctx.currentTime, '死亡不能继续播放绑绳成功的尾音');
    assert.equal(cues('death').length, 1, '失败钟声只触发一次');
    assert(sources.filter(s => s.buffer.duration === 16).every(s => s.disconnected || s.stopped <= ctx.currentTime + .081), '死亡60ms让出音乐空间，已断开的旧声源不再输出');
    state.mazeRescue.phase = 'debrief'; tick();
    assert.equal(cues('death')[0].stopped, undefined, '结算画面不切断钟声尾音');
    state.audio.muted = true; tick();
    assert.equal(cues('death')[0].stopped, ctx.currentTime, '静音立即停止事件尾音');
    state.audio.muted = false;
    music.resetAdaptiveMusic(); state.mazeRescue.phase = 'play'; state.mazeRescue.npcRescued = false; state.mazeRescue.npcStunned = false; tick();
    ctx.currentTime += 1; tick();
    CONFIG.lifeDetector.music.variant = 'flare'; tick();
    CONFIG.lifeDetector.music.variant = 'pursuit'; tick();
    await settle(); tick(); await settle(); tick();
    const active = sources.filter(s => s.buffer.duration === 16 && !s.disconnected);
    assert(active.some(s => s.buffer.data[0] === 3), '快速切换只提交最后选择的 C 版');
    const old = active.filter(s => s.buffer.data[0] === 1);
    assert(old.length === 12 && old.every(s => s.stopped > ctx.currentTime), '替换版本就绪后旧版本仍完成淡出');
    ctx.currentTime += 0.6; tick();
    assert(old.every(s => s.disconnected), '淡出结束后释放旧版本音源');
    lifecycle.hide();
    assert.equal(music.getAdaptiveMusicClock().playing, false);
    assert(sources.every(s => s.stopped !== undefined || s.disconnected), '后台不残留循环或事件音');
    lifecycle.show(); tick();
    assert.equal(music.getAdaptiveMusicClock().requestedLevel, 4);
    let rejectFirst = true, releaseLast;
    const recoveryMusic = compile('audio/AdaptiveMusic', { ...baseDeps,
        './AdaptiveScore': { ...score, renderStemAsync: async (stem, variant, onProgress) => {
            if (rejectFirst) { rejectFirst = false; throw Error('expected preparation failure'); }
            if (stem === 'sparkFound') { onProgress(.5); await new Promise(resolve => { releaseLast = resolve; }); }
            return new Float32Array(score.SCORE.sampleRate * score.SCORE.duration);
        } }, './AdaptiveMusicEngine': load('AdaptiveMusicEngine'), './AdaptiveCues': load('AdaptiveCues'),
        '../logic/NPCPerception': { isRescueTargetVisible: () => false, rescueTargetEntrySeconds: () => Infinity } });
    const originalWarn = console.warn;
    try { console.warn = () => {}; recoveryMusic.warmUpAdaptiveMusic(); await settle(); }
    finally { console.warn = originalWarn; }
    assert.equal(recoveryMusic.getAdaptiveMusicPreparation().status, 'error');
    assert.equal(recoveryMusic.isAdaptiveMusicReady(), false, '失败不能把半成品提交为可播放');
    recoveryMusic.retryAdaptiveMusic(); await settle();
    assert.equal(recoveryMusic.getAdaptiveMusicPreparation().status, 'loading');
    assert(recoveryMusic.getAdaptiveMusicPreparation().progress < 1);
    close(recoveryMusic.getAdaptiveMusicPreparation().progress, 11.5 / 13);
    assert.equal(recoveryMusic.isAdaptiveMusicReady(), false, '最后一轨没完成，不能提交半成品音轨');
    releaseLast(); await settle();
    assert.equal(recoveryMusic.getAdaptiveMusicPreparation().status, 'ready');
    close(recoveryMusic.getAdaptiveMusicPreparation().progress, 1);
    delete global.wx;
    console.log('通过：入镜/边缘/缩放/运动预判与撤销、发现情绪保持、绑绳返程、死亡尾音、静音/后台、A/B/C快速切换、菜单无合成、入水静默、接近播放、离开停播、准备失败重试与半成品隔离。');
}
check().catch(err => { console.error(err); process.exitCode = 1; });
