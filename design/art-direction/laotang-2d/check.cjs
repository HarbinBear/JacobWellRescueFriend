// 独立水下动作小样的行为验收。截图、轨迹和录像只进入忽略缓存。
// node design/art-direction/laotang-2d/check.cjs [--record] [--motion-only]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');
const { openReviewBrowser } = require('../../cave-room/browser.cjs');
const ROOT = path.resolve(__dirname, '../../..');
const OUT = path.join(ROOT, 'node_modules/.cache/laotang-2d/v3-cloth-shoes');
const URL = process.env.JWR_2D_PREVIEW_URL || 'http://127.0.0.1:60972/design/art-direction/laotang-2d/';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const joints = ['hip', 'chest', 'neck', 'head', 'farElbow', 'farHand', 'nearElbow', 'nearHand', 'farKnee', 'farAnkle', 'farToe', 'nearKnee', 'nearAnkle', 'nearToe'];

function checkPose(pose) {
    for (const key of joints) {
        assert(pose[key], '缺少关节点 ' + key);
        assert(Number.isFinite(pose[key].x) && Number.isFinite(pose[key].y), '非法关节点 ' + key);
        assert(Math.abs(pose[key].x) < 250 && Math.abs(pose[key].y) < 250, '关节越出人物尺寸 ' + key);
    }
    for (const key of ['bodyAngle', 'flip', 'turnWidth', 'effort', 'phase', 'breath']) assert(Number.isFinite(pose[key]), '非法姿态参数 ' + key);
    assert(Math.abs(pose.flip) === 1, '只允许左右两种侧面朝向');
    assert.equal(pose.turnWidth, 1, '侧面顺切不得压扁人物或转向镜头');
}

const signedAngle = value => Math.atan2(Math.sin(value), Math.cos(value));
function measuredLeg(pose, side) {
    const hip = { x: pose.hip.x + (side === 'near' ? -1 : 0), y: pose.hip.y + (side === 'near' ? 3.8 : -2.6) };
    const knee = pose[side + 'Knee'], ankle = pose[side + 'Ankle'], toe = pose[side + 'Toe'];
    const hipAngle = Math.atan2(knee.y - hip.y, knee.x - hip.x);
    const calfAngle = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
    return {
        hipAngle: signedAngle(hipAngle - Math.PI), kneeFlex: signedAngle(calfAngle - hipAngle),
        footAngle: Math.atan2(toe.y - ankle.y, toe.x - ankle.x),
        ankleFlex: signedAngle(calfAngle - Math.atan2(toe.y - ankle.y, toe.x - ankle.x)),
        lengths: [Math.hypot(knee.x - hip.x, knee.y - hip.y), Math.hypot(ankle.x - knee.x, ankle.y - knee.y), Math.hypot(toe.x - ankle.x, toe.y - ankle.y)],
        ankleY: ankle.y - hip.y,
    };
}
function correlation(a, b) {
    const meanA = a.reduce((sum, x) => sum + x, 0) / a.length, meanB = b.reduce((sum, x) => sum + x, 0) / b.length;
    let cross = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { const da = a[i] - meanA, db = b[i] - meanB; cross += da * db; aa += da * da; bb += db * db; }
    return cross / Math.sqrt(aa * bb);
}
function checkKnees(pose) {
    for (const side of ['near', 'far']) {
        const leg = measuredLeg(pose, side);
        assert(leg.kneeFlex >= -0.0001, side + '腿在实际关节点中出现反关节');
        assert(leg.kneeFlex < Math.PI * .75, side + '膝盖屈曲超过合理演示范围');
        for (const [i, length] of leg.lengths.entries()) assert(Math.abs(length - [32, 30, 14][i]) < .001, side + '腿骨长度在动画中变化');
        assert(pose.kick?.[side], '缺少可检查的踢水相位');
        for (const key of ['hipAngle', 'kneeFlex', 'footAngle', 'power']) assert(Number.isFinite(pose.kick[side][key]), '非法踢水参数 ' + side + '.' + key);
        assert(Math.abs(leg.kneeFlex - pose.kick[side].kneeFlex) < .001, '调试膝角与实际绘制关节不一致');
        assert(leg.ankleFlex >= .579 && leg.ankleFlex <= 1.121, '布鞋必须保持可见踝折角，不能成为小腿延长线');
        assert(Math.abs(signedAngle(leg.footAngle - pose[side + 'FootAngle'])) < .001, '脚尖骨架与实际布鞋朝向必须一致');
    }
}

async function checkKickCycle(api, report) {
    const { createMotion, updateMotion, getPose } = api, state = createMotion(), samples = [];
    let previous = null;
    for (let i = 0; i < 720; i++) {
        updateMotion(state, 1 / 60, { x: 1, y: 0, action: 'free' });
        const pose = getPose(state); checkPose(pose); checkKnees(pose);
        const near = measuredLeg(pose, 'near'), far = measuredLeg(pose, 'far');
        if (i > 180) samples.push({ near, far, nearPower: pose.kick.near.power, farPower: pose.kick.far.power,
            nearSweep: previous ? (near.ankleY - previous.near.ankleY) * 60 : 0,
            farSweep: previous ? (far.ankleY - previous.far.ankleY) * 60 : 0 });
        previous = { near, far };
    }
    const antiPhase = correlation(samples.map(s => s.near.hipAngle), samples.map(s => s.far.hipAngle));
    assert(antiPhase < -.9, '稳定游动时两腿应交替发力，而非同向跳动');
    const summary = { antiPhase };
    for (const side of ['near', 'far']) {
        const hips = samples.map(s => s[side].hipAngle), knees = samples.map(s => s[side].kneeFlex);
        const hipRange = Math.max(...hips) - Math.min(...hips), kneeMax = Math.max(...knees);
        assert(hipRange > .15 && hipRange < .85, '游动髋部应有可见且克制的摆幅');
        assert(kneeMax < .8, '正常推进不应大幅收膝成踩自行车');
        const powerFrames = samples.filter(s => s[side + 'Power'] > .55);
        assert(powerFrames.length > 10, '每条腿都应有清楚的动力行程');
        const powerSweep = powerFrames.reduce((sum, s) => sum + s[side + 'Sweep'], 0) / powerFrames.length;
        assert(powerSweep > 0, '主动力阶段应向腹侧压水，不能在回收腿时假推进');
        const ankleAngles = samples.map(s => s[side].ankleFlex);
        const ankleRange = [Math.min(...ankleAngles), Math.max(...ankleAngles)];
        assert(ankleRange[1] - ankleRange[0] > .1, '布鞋踝角应在动力行程与回收之间变化');
        summary[side] = { hipRange, kneeMax, powerSweep, ankleRange };
    }
    const propulsion = { speed: state.speed, x: state.x };
    for (let i = 0; i < 180; i++) updateMotion(state, 1 / 60, { x: 0, y: 0, action: 'free' });
    const stopped = getPose(state);
    assert(state.effort < .01 && state.speed < propulsion.speed && state.x > propulsion.x, '松手后应衰减推进并保留滑行');
    assert(stopped.kick.near.power < .05 && stopped.kick.far.power < .05, '滑行不能继续假装有强力踢水');
    summary.release = { effort: state.effort, speed: state.speed, nearPower: stopped.kick.near.power, farPower: stopped.kick.far.power };
    const turning = createMotion();
    for (let i = 0; i < 300; i++) updateMotion(turning, 1 / 60, { x: 1, y: 0, action: 'free' });
    let cutTime = null, reverseTime = null, velocityAtCut = null;
    for (let i = 0; i < 90; i++) {
        updateMotion(turning, 1 / 60, { x: -1, y: 0, action: 'free' });
        const pose = getPose(turning); checkPose(pose); checkKnees(pose);
        if (pose.flip === -1 && cutTime === null) { cutTime = i / 60; velocityAtCut = turning.vx; }
        if (turning.vx < 0 && reverseTime === null) reverseTime = i / 60;
    }
    assert(cutTime !== null && cutTime < .5, '侧面顺切应在短暂收势后完成');
    assert(reverseTime !== null && reverseTime - cutTime <= .3, '顺切后不可长时间朝新方向倒着漂移');
    assert(velocityAtCut < 10, '换面前应明显减掉旧方向余速');
    summary.turn = { cutTime, reverseTime, velocityAtCut };
    report.kickCycle = summary;
}

async function checkMotion(report) {
    const source = fs.readFileSync(path.join(__dirname, 'motion.js'), 'utf8');
    const api = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const { ACTIONS, createMotion, updateMotion, getPose, resetMotion } = api;
    assert.equal(ACTIONS.length, 9, '应有九个可观察水下动作');
    report.motion = {};
    for (const action of ACTIONS) {
        const state = createMotion(), bounds = {};
        for (const key of ['nearHand', 'farHand', 'nearAnkle', 'farAnkle']) bounds[key] = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        const faces = new Set();
        for (let i = 0; i < 720; i++) {
            updateMotion(state, 1 / 60, { x: 0, y: 0, boost: false, action: action.id });
            const pose = getPose(state); checkPose(pose); checkKnees(pose); faces.add(pose.flip);
            if (i < 90) continue;
            for (const [key, bound] of Object.entries(bounds)) {
                bound.minX = Math.min(bound.minX, pose[key].x); bound.maxX = Math.max(bound.maxX, pose[key].x);
                bound.minY = Math.min(bound.minY, pose[key].y); bound.maxY = Math.max(bound.maxY, pose[key].y);
            }
        }
        const ranges = Object.fromEntries(Object.entries(bounds).map(([key, b]) => [key, Math.hypot(b.maxX - b.minX, b.maxY - b.minY)]));
        assert(Object.values(ranges).some(v => v > 1), action.id + ' 必须有身体内部动作，不能仅整体平移');
        if (action.id === 'turn') assert.equal(faces.size, 2, '掉头必须实际改变朝向');
        report.motion[action.id] = { localJointRanges: ranges, facings: [...faces] };
    }
    const free = createMotion();
    for (let i = 0; i < 180; i++) updateMotion(free, 1 / 60, { x: 1, y: 0, action: 'free' });
    assert(free.x > 0 && free.vx > 0, '右向输入应产生实际位移');
    const propelled = { x: free.x, vx: free.vx };
    for (let i = 0; i < 20; i++) updateMotion(free, 1 / 60, { x: 0, y: 0, action: 'free' });
    assert(free.x > propelled.x && free.vx > 0 && free.vx < propelled.vx, '松开控制后应减速滑行');
    for (let i = 0; i < 240; i++) updateMotion(free, 1 / 60, { x: -1, y: -0.3, boost: true, action: 'free' });
    assert(free.vx < 0 && getPose(free).flip === -1, '反向输入应完成转身');
    for (let i = 0; i < 40; i++) { updateMotion(free, 3, { x: Math.sin(i), y: Math.cos(i), action: 'free' }); checkPose(getPose(free)); }
    // 连续跨过上下左右和斜向换面，检查脚尖与绘制方向，不只取一帧中立姿态。
    for (const [x, y] of [[1,0],[0,-1],[-1,-1],[-1,0],[0,1],[1,1]]) {
        for (let i=0;i<180;i++) { updateMotion(free,1/60,{x,y,boost:true}); const p=getPose(free);checkPose(p);checkKnees(p); }
    }
    resetMotion(free); checkPose(getPose(free)); checkKnees(getPose(free));
    assert(Math.abs(free.x) < 1e-6 && Math.abs(free.y) < 1e-6, '重置应返回原点');
    report.motion.free = { status: 'passed', checks: ['按键位移', '松手惯性', '反向转身', '长帧稳定', '上下左右与斜向布鞋踝角', '重置'] };
    await checkKickCycle(api, report);
}

async function checkTowels(report) {
    const source = fs.readFileSync(path.join(__dirname, 'towel.js'), 'utf8');
    const { createTowels, updateTowels, resetTowels } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const anchors = [{ x: 51, y: -9 }, { x: 53, y: -11 }];
    const input = { anchors, velocity: { x: 100, y: 0 }, scale: 1, current: true };
    const state = createTowels();
    for (let i = 0; i < 180; i++) updateTowels(state, 1 / 60, input);
    const before = JSON.parse(JSON.stringify(state));
    assert(state.strands.every(s => s.nodes.at(-1).x < s.anchor.x - s.length * .65), '前进时毛巾尾端应被相对水流带向身后');
    updateTowels(state, 0, { ...input, velocity: { x: -100, y: 0 } });
    assert.deepEqual(state, before, '暂停时毛巾不应推进或改写波相');
    const reversed = { ...input, anchors: anchors.map(p => ({ x: -p.x, y: p.y })), velocity: { x: -100, y: 0 } };
    updateTowels(state, 1 / 60, reversed);
    const tailSteps = state.strands.map((strand, i) => Math.hypot(strand.nodes.at(-1).x - before.strands[i].nodes.at(-1).x, strand.nodes.at(-1).y - before.strands[i].nodes.at(-1).y));
    assert(tailSteps.every((d, i) => d < state.strands[i].length * .25), '侧面顺切不能把毛巾尾端整条镜像到另一边');
    assert(state.phase > before.phase && state.phase - before.phase < .1, '换向不得重置或跳动毛巾波相');
    assert(state.flow.x < 0, '换向第一帧水流记忆应保留，随后再收束');
    for (let i = 0; i < 240; i++) updateTowels(state, 1 / 60, reversed);
    assert(state.strands.every(s => s.nodes.at(-1).x > s.anchor.x + s.length * .65), '换向稳定后尾端应跟随新的相对水流');
    for (const strand of state.strands) {
        assert.equal(strand.nodes[0].x, strand.anchor.x); assert.equal(strand.nodes[0].y, strand.anchor.y);
        assert(strand.nodes.every(p => ['x', 'y', 'vx', 'vy'].every(key => Number.isFinite(p[key]))), '毛巾不得产生非法节点');
        assert(strand.nodes.every(p => Math.hypot(p.x - strand.anchor.x, p.y - strand.anchor.y) < strand.length * 1.1), '布带不得失控拉长');
    }
    const hover = createTowels(), hoverInput = { anchors, velocity: { x: 0, y: 0 }, scale: 1, current: false };
    for (let i = 0; i < 180; i++) updateTowels(hover, 1 / 60, hoverInput);
    const noCurrent = { flow: { ...hover.flow }, speed: hover.speed };
    for (let i = 0; i < 180; i++) updateTowels(hover, 1 / 60, { ...hoverInput, current: true });
    assert(Math.abs(noCurrent.flow.x) < .01 && hover.flow.x < -.7, '水流开关应改变悬停毛巾的实际流向');
    assert(before.speed > noCurrent.speed * 5, '速度输入应改变毛巾张力响应');
    const phaseBeforeLongFrame = hover.phase;
    updateTowels(hover, 5, { ...hoverInput, current: true });
    assert(hover.phase - phaseBeforeLongFrame < .2, '恢复页面后的长帧不得使布带模拟爆炸');
    resetTowels(hover); assert.equal(hover.initialized, false); assert.equal(hover.time, 0);
    report.towel = { tailStepsOnSideCut: tailSteps, forwardSpeed: before.speed, noCurrent, withCurrent: state.flow,
        checks: ['世界尾端连续', '肩部锚点', '反转滞后', '速度张力', '侧流响应', '暂停冻结', '长帧稳定', '上下左右与斜向布鞋踝角', '重置'] };
}

async function checkBrowser(report) {
    const b = await openReviewBrowser(URL, 1440, 1000, '!!window.laotangDemo');
    const ev = expression => b.evaluate(expression);
    const snap = () => ev('(()=>{const s=window.laotangDemo.getSnapshot();return {...s,x:s.motion.x,y:s.motion.y,vx:s.motion.vx,vy:s.motion.vy};})()');
    const click = selector => ev(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('找不到控件 '+${JSON.stringify(selector)});e.click();return true;})()`);
    const shot = name => b.screenshot(path.join(OUT, name + '.png'));
    try {
        await wait(350); report.initial = await snap(); await shot('desktop');
        const captureTimes = { idle: 1200, swim: 2400, glide: 3500, turn: 2800, ascend: 2600, descend: 2600, brake: 2700, reach: 2700, rescue: 3700 };
        for (const [id, delay] of Object.entries(captureTimes)) {
            await click(`[data-action="${id}"]`); await wait(delay);
            const state = await snap(); assert.equal(state.action, id, '动作切换 ' + id);
            if (state.pose) checkPose(state.pose);
            await shot('action-' + id);
        }
        // Capture a complete kick cycle at eight successive phases, not a single attractive pose.
        await ev("laotangDemo.selectAction('swim');laotangDemo.reset();laotangDemo.setSpeed(1)");
        await wait(2200); await ev('laotangDemo.setSpeed(.5)');
        const cycleStart = await ev('laotangDemo.getSnapshot().pose.phase');
        report.kickFrames = [];
        await ev('window.__kickFrameImages=[]');
        for (let index = 0; index < 8; index++) {
            const target = cycleStart + index * Math.PI / 4, deadline = Date.now() + 5000;
            while (await ev('laotangDemo.getSnapshot().pose.phase') < target) { assert(Date.now() < deadline, '踢水连续取帧超时'); await wait(12); }
            await ev('laotangDemo.setPaused(true)');
            const frame = await snap(); checkPose(frame.pose); checkKnees(frame.pose);
            report.kickFrames.push({ index, phase: frame.pose.phase, time: frame.time, pose: frame.pose });
            await ev(`__kickFrameImages.push({data:document.querySelector('canvas').toDataURL('image/png'),phase:${frame.pose.phase},time:${frame.time}})`);
            await ev('laotangDemo.setPaused(false)');
        }
        const contactSheet = await ev(`(async()=>{
            const sheet=document.createElement('canvas');sheet.width=1440;sheet.height=600;const c=sheet.getContext('2d');
            c.fillStyle='#0b242c';c.fillRect(0,0,sheet.width,sheet.height);
            for(let i=0;i<__kickFrameImages.length;i++){
                const entry=__kickFrameImages[i],image=new Image();image.src=entry.data;await image.decode();
                const x=(i%4)*360,y=Math.floor(i/4)*300,w=image.width,h=image.height;
                c.drawImage(image,w*.27,h*.25,w*.48,h*.5,x,y+24,360,250);
                c.font='14px sans-serif';c.fillStyle='#d5dbca';c.fillText(String(i+1).padStart(2,'0')+'  t='+entry.time.toFixed(2)+'  phase='+entry.phase.toFixed(2),x+12,y+18);
            }
            return sheet.toDataURL('image/png');
        })()`);
        fs.writeFileSync(path.join(OUT, 'kick-cycle.png'), Buffer.from(contactSheet.split(',')[1], 'base64'));
        await ev('laotangDemo.setSpeed(1)');
        await ev("laotangDemo.selectAction('turn');laotangDemo.reset();laotangDemo.setSpeed(.5)");
        report.turnFrames = [];
        for (const [time, name] of [[1.78, 'turn-anticipation'], [2.03, 'turn-cut'], [2.25, 'turn-opening']]) {
            const deadline = Date.now() + 10000;
            while (await ev('laotangDemo.getSnapshot().motion.actionTime') < time) {
                assert(Date.now() < deadline, '转身取帧超时'); await wait(15);
            }
            await ev('laotangDemo.setPaused(true)'); await shot(name);
            const frame = await snap();
            report.turnFrames.push({ file: name + '.png', time: frame.motion.actionTime, width: frame.pose.turnWidth, facing: frame.pose.flip });
            await ev('laotangDemo.setPaused(false)');
        }
        await ev('laotangDemo.setSpeed(1)');
        await click('[data-action="swim"]'); await click('#pause-button');
        const frozen = await snap(); await wait(450); const after = await snap();
        assert.equal(after.time, frozen.time, '暂停后动画时间不得推进');
        if (frozen.pose) assert.deepEqual(after.pose, frozen.pose, '暂停后关节点不得漂移');
        assert(frozen.towel?.initialized, '页面应驱动世界坐标毛巾');
        assert.deepEqual(after.towel, frozen.towel, '页面暂停后毛巾状态不得变化');
        await click('#pause-button'); await click('#speed-button');
        const slowStart = await snap(); await wait(650); const slowEnd = await snap();
        const slowDelta = slowEnd.time - slowStart.time;
        assert(slowDelta > 0.05 && slowDelta < 0.5 && slowEnd.speed === .5, '慢放应降低动画推进速度');
        await click('#speed-button'); await click('#free-button'); await click('#reset-button');
        const movementBefore = await snap();
        await b.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68 });
        await wait(850);
        await b.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68 });
        const right = await snap(); assert(right.x > movementBefore.x + 3, 'D键应向右游动');
        await b.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
        await wait(1300);
        await b.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
        const left = await snap(); assert(left.vx < 0, 'A键应向左游动');
        assert.equal(left.pose.flip, -1, '自由游动应转身向左');
        await b.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
        await ev("window.dispatchEvent(new Event('blur'))"); await wait(350);
        const blurred = await snap();
        assert.equal(blurred.keys.length, 0, '失焦应清空按键'); assert.equal(blurred.pointer, null, '失焦应清空指针');
        report.controls = { pausedTime: frozen.time, slowDelta, right, left, blurred };
        await click('[data-action="swim"]'); await click('[data-view="game"]'); await wait(250); await shot('game-scale');
        assert.equal((await snap()).view, 'game');
        await click('[data-view="studio"]'); await wait(250); await shot('studio');
        assert.equal((await snap()).view, 'studio');
        await click('#settings-button'); await click('#skeleton-toggle');
        assert.equal((await snap()).skeleton, true, '关节观察开关应生效');
        await click('#skeleton-toggle'); await click('#settings-button');
        await b.command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await b.command('Emulation.setTouchEmulationEnabled', { enabled: true });
        await ev("laotangDemo.setView('close');laotangDemo.setMode('free');laotangDemo.reset()");
        await wait(350); await shot('mobile');
        const mobileLayout = await ev(`(()=>{const c=document.querySelector('canvas'),r=c.getBoundingClientRect();return{scrollWidth:document.documentElement.scrollWidth,width:innerWidth,canvas:{x:r.x,y:r.y,width:r.width,height:r.height}};})()`);
        assert(mobileLayout.scrollWidth <= mobileLayout.width + 1, '手机不得横向溢出');
        assert(mobileLayout.canvas.width > 200 && mobileLayout.canvas.height > 150, '手机舞台应保持可操作尺寸');
        const c = mobileLayout.canvas, tx = c.x + c.width * 0.8, ty = c.y + c.height * 0.5;
        const beforeTouch = await snap();
        await b.command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty, radiusX: 5, radiusY: 5 }] });
        await b.command('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tx - 45, y: ty - 20, radiusX: 5, radiusY: 5 }] });
        await wait(800);
        await b.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const afterTouch = await snap();
        assert(Math.hypot(afterTouch.x - beforeTouch.x, afterTouch.y - beforeTouch.y) > 1, '触屏拖动应可游动');
        report.mobile = { layout: mobileLayout, beforeTouch, afterTouch };
        await shot('mobile-after-touch');
        if (process.argv.includes('--record')) {
            await b.command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
            await ev("laotangDemo.selectAction('idle');laotangDemo.reset();laotangDemo.setView('close');laotangDemo.setSpeed(1);laotangDemo.setPaused(false)");
            await ev(`(()=>{
                const canvas=document.querySelector('canvas'),stream=canvas.captureStream(30),mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(v=>MediaRecorder.isTypeSupported(v));
                if(!mime)throw Error('不支持WebM');
                const chunks=[],recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3000000}),started=performance.now();
                const schedule=[[1.5,'swim'],[8.2,'glide'],[13.6,'turn'],[19.8,'swim']];let nextAction=0;
                window.__laotangRecording={done:false,video:null,trace:[],seconds:0};
                const trace=()=>{
                    const elapsed=(performance.now()-started)/1000;
                    if(nextAction<schedule.length&&elapsed>=schedule[nextAction][0])laotangDemo.selectAction(schedule[nextAction++][1]);
                    const s=laotangDemo.getSnapshot();
                    __laotangRecording.trace.push({elapsed,time:s.time,action:s.action,actionTime:s.motion.actionTime,flip:s.pose.flip,width:s.pose.turnWidth,kick:s.pose.kick});
                };
                trace();const timer=setInterval(trace,50);
                recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
                recorder.onstop=()=>{
                    clearInterval(timer);__laotangRecording.seconds=(performance.now()-started)/1000;trace();
                    const reader=new FileReader();reader.onload=()=>{__laotangRecording.video=reader.result;__laotangRecording.done=true;stream.getTracks().forEach(t=>t.stop())};
                    reader.readAsDataURL(new Blob(chunks,{type:mime}));
                };
                recorder.start(400);setTimeout(()=>recorder.stop(),25000);
            })()`);
            for (let i = 0; i < 80 && !await ev('__laotangRecording.done'); i++) await wait(500);
            assert(await ev('__laotangRecording.done'), '录制超时');
            const video = await ev('__laotangRecording.video');
            fs.writeFileSync(path.join(OUT, 'underwater-study.webm'), Buffer.from(video.split(',')[1], 'base64'));
            const metadata = await ev('({seconds:__laotangRecording.seconds,trace:__laotangRecording.trace})');
            const coveredActions = [...new Set(metadata.trace.map(frame => frame.action))];
            assert.deepEqual(coveredActions, ['idle', 'swim', 'glide', 'turn'], '重点录像应覆盖悬停、踢水、滑行和顺切回身');
            assert(metadata.trace.every(frame => frame.width === 1), '录像不得出现压扁或正面中间帧');
            fs.writeFileSync(path.join(OUT, 'recording-trace.json'), JSON.stringify(metadata, null, 2));
            report.recording = { file: 'underwater-study.webm', seconds: metadata.seconds, playbackRate: 1, coveredActions, scope: '独立动作小样实时画布，25秒原速重点动作；不是正式游戏实录或视觉验收' };
        }
        assert.deepEqual(b.errors, [], '浏览器不应抛错'); report.browserErrors = b.errors;
    } finally { await b.close(); }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const sourceHashes = Object.fromEntries(['motion.js', 'character.js', 'towel.js', 'app.js', 'index.html', 'style.css'].filter(file => fs.existsSync(path.join(__dirname, file))).map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex')]));
    const report = { generatedAt: new Date().toISOString(), sourceHashes, scope: '桌面Chrome与390×844触控仿真；不代表微信真机、美术认可或正式游戏接入' };
    if (process.argv.includes('--record')) fs.rmSync(path.join(OUT, 'underwater-study.webm'), { force: true });
    try {
        await checkMotion(report);
        if (fs.existsSync(path.join(__dirname, 'towel.js'))) await checkTowels(report);
        if (!process.argv.includes('--motion-only')) await checkBrowser(report);
        for (const [file, hash] of Object.entries(sourceHashes)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex'), hash, '实现文件在验证中变化，请重新加载验证：' + file);
        report.status = 'passed';
    } catch (error) { report.status = 'failed'; report.failure = String(error.stack || error); process.exitCode = 1; }
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    // Chrome's crash reporter can inherit the pipe after Browser.close; this CLI
    // has finished all work once its synchronous report and summary are written.
    process.stdout.write(JSON.stringify({ status: report.status, failure: report.failure, report: path.join(OUT, 'report.json'), recording: report.recording }, null, 2) + '\n', () => process.exit(process.exitCode || 0));
})();
