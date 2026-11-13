// 独立水下动作小样的行为验收。截图、轨迹和录像只进入忽略缓存。
// node design/art-direction/laotang-2d/check.cjs [--record] [--motion-only]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');
const { openReviewBrowser } = require('../../cave-room/browser.cjs');
const ROOT = path.resolve(__dirname, '../../..');
const OUT = path.join(ROOT, 'node_modules/.cache/laotang-2d');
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
    assert(Math.abs(pose.flip) === 1 && pose.turnWidth >= 0 && pose.turnWidth <= 1.001, '非法转向投影');
}

async function checkMotion(report) {
    const source = fs.readFileSync(path.join(__dirname, 'motion.js'), 'utf8');
    const { ACTIONS, createMotion, updateMotion, getPose, resetMotion } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    assert.equal(ACTIONS.length, 9, '应有九个可观察水下动作');
    report.motion = {};
    for (const action of ACTIONS) {
        const state = createMotion(), bounds = {};
        for (const key of ['nearHand', 'farHand', 'nearAnkle', 'farAnkle']) bounds[key] = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        const faces = new Set();
        for (let i = 0; i < 720; i++) {
            updateMotion(state, 1 / 60, { x: 0, y: 0, boost: false, action: action.id });
            const pose = getPose(state); checkPose(pose); faces.add(pose.flip);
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
    resetMotion(free); checkPose(getPose(free));
    assert(Math.abs(free.x) < 1e-6 && Math.abs(free.y) < 1e-6, '重置应返回原点');
    report.motion.free = { status: 'passed', checks: ['按键位移', '松手惯性', '反向转身', '长帧稳定', '重置'] };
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
        await ev("laotangDemo.selectAction('turn');laotangDemo.reset();laotangDemo.setSpeed(.5)");
        report.turnFrames = [];
        for (const [time, name] of [[1.93, 'turn-anticipation'], [2.17, 'turn-edge'], [2.43, 'turn-opening']]) {
            const deadline = Date.now() + 10000;
            while (await ev('laotangDemo.getSnapshot().motion.actionTime') < time) {
                assert(Date.now() < deadline, '转身取帧超时'); await wait(15);
            }
            await ev('laotangDemo.setPaused(true)'); await shot(name);
            const frame = await snap();
            report.turnFrames.push({ file: name + '.png', time: frame.motion.actionTime, width: frame.pose.turnWidth });
            await ev('laotangDemo.setPaused(false)');
        }
        await ev('laotangDemo.setSpeed(1)');
        await click('[data-action="swim"]'); await click('#pause-button');
        const frozen = await snap(); await wait(450); const after = await snap();
        assert.equal(after.time, frozen.time, '暂停后动画时间不得推进');
        if (frozen.pose) assert.deepEqual(after.pose, frozen.pose, '暂停后关节点不得漂移');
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
            await ev("laotangDemo.setMode('tour');laotangDemo.reset();laotangDemo.setView('close');laotangDemo.setSpeed(1);laotangDemo.setPaused(false)");
            await ev(`(()=>{const canvas=document.querySelector('canvas'),stream=canvas.captureStream(30),mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(v=>MediaRecorder.isTypeSupported(v));if(!mime)throw Error('不支持WebM');const chunks=[],recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3000000}),started=performance.now();window.__laotangRecording={done:false,video:null,trace:[],seconds:0};const trace=()=>{const s=laotangDemo.getSnapshot();__laotangRecording.trace.push({time:s.time,action:s.action,actionTime:s.motion.actionTime})};trace();const timer=setInterval(trace,250);recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onstop=()=>{clearInterval(timer);__laotangRecording.seconds=(performance.now()-started)/1000;trace();const reader=new FileReader();reader.onload=()=>{__laotangRecording.video=reader.result;__laotangRecording.done=true;stream.getTracks().forEach(t=>t.stop())};reader.readAsDataURL(new Blob(chunks,{type:mime}))};recorder.start(400);setTimeout(()=>recorder.stop(),57000);})()`);
            for (let i = 0; i < 140 && !await ev('__laotangRecording.done'); i++) await wait(500);
            assert(await ev('__laotangRecording.done'), '录制超时');
            const video = await ev('__laotangRecording.video');
            fs.writeFileSync(path.join(OUT, 'underwater-study.webm'), Buffer.from(video.split(',')[1], 'base64'));
            const metadata = await ev('({seconds:__laotangRecording.seconds,trace:__laotangRecording.trace})');
            const coveredActions = [...new Set(metadata.trace.map(frame => frame.action))];
            assert.equal(coveredActions.length, 9, '完整巡演录像应覆盖九个动作');
            fs.writeFileSync(path.join(OUT, 'recording-trace.json'), JSON.stringify(metadata, null, 2));
            report.recording = { file: 'underwater-study.webm', seconds: metadata.seconds, playbackRate: 1, coveredActions, scope: '独立动作小样实时画布，原速完整巡演；不是正式游戏实录或视觉验收' };
        }
        assert.deepEqual(b.errors, [], '浏览器不应抛错'); report.browserErrors = b.errors;
    } finally { await b.close(); }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const sourceHashes = Object.fromEntries(['motion.js', 'character.js', 'app.js', 'index.html', 'style.css'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex')]));
    const report = { generatedAt: new Date().toISOString(), sourceHashes, scope: '桌面Chrome与390×844触控仿真；不代表微信真机、美术认可或正式游戏接入' };
    if (process.argv.includes('--record')) fs.rmSync(path.join(OUT, 'underwater-study.webm'), { force: true });
    try {
        await checkMotion(report);
        if (!process.argv.includes('--motion-only')) await checkBrowser(report);
        report.status = 'passed';
    } catch (error) { report.status = 'failed'; report.failure = String(error.stack || error); process.exitCode = 1; }
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    // Chrome's crash reporter can inherit the pipe after Browser.close; this CLI
    // has finished all work once its synchronous report and summary are written.
    process.stdout.write(JSON.stringify({ status: report.status, failure: report.failure, report: path.join(OUT, 'report.json'), recording: report.recording }, null, 2) + '\n', () => process.exit(process.exitCode || 0));
})();
