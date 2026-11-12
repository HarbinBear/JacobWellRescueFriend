// 老唐三维小样：在真实游戏里截图和录像。输出只放忽略缓存，不代表手机性能，也不代表美术通过。
// 用法：npm run laotang:model && npm run shaders && npm run karst:preview && npm run laotang:capture
// 需要项目根目录的本地静态服务器（默认 60972）。加 --stills 只截图不录像。
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { openReviewBrowser } = require('../../cave-room/browser.cjs');
const ROOT = path.resolve(__dirname, '../../..'), OUT = path.join(ROOT, 'node_modules/.cache/laotang/review');
const URL = process.env.JWR_PREVIEW_URL || 'http://localhost:60972/node_modules/.cache/karst-review/live/game.html?laotang';
const STILLS_ONLY = process.argv.includes('--stills'), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const b = await openReviewBrowser(URL, 1440, 900), ev = code => b.evaluate(code);
    const report = { scope: '桌面无头浏览器里的真实游戏画面；固定摇杆脚本走真实移动与碰撞；不是手机性能或美术验收', shots: [], clips: [] };
    try {
        await ev(`(()=>{const g=DeepTapeGame;g.cave.config.karst.geometryMode='volume';g.world.runtime.enterContinuousWorld(g.start,26110941);})()`);
        async function settle() {
            for (let i = 0; i < 400; i++) { await wait(100); if (i > 4 && await ev('DeepTapeGame.cave.volume.karstVolumeStats().pending') === 0) return; }
            throw Error('洞室几何没有生成完');
        }
        async function shot(name) {
            await wait(300);
            const data = await ev('document.getElementById("game").toDataURL("image/jpeg",.92)');
            fs.writeFileSync(path.join(OUT, name + '.jpg'), Buffer.from(data.split(',')[1], 'base64')); report.shots.push(name);
        }
        async function enter(site, model = true) {
            for (let i = 0; i < 60; i++) { if (await ev(`DeepTapeGame.review.inspectLaotang(${site})`)) break; await wait(200); }
            await ev(`DeepTapeGame.review.enableLaotang(${model})`); await ev('DeepTapeGame.world.geometry.world().hidden=true'); await settle();
            if (model) for (let i = 0; i < 50; i++) { if (await ev('DeepTapeGame.cave.volume.karstVolumeStats().actorCount') > 0) return; await wait(100); }
            if (model) throw Error('三维老唐没有画出来：' + JSON.stringify(await ev('DeepTapeGame.review.laotangStats()')));
        }
        for (const site of [0, 1]) {
            const tag = site ? 'narrow' : 'hall';
            await ev('DeepTapeGame.review.setDepthHaze(0);DeepTapeGame.review.frameLaotang(null)');
            await enter(site, false); await ev('DeepTapeGame.state.camera.zoom=DeepTapeGame.state.camera.targetZoom=1'); await shot(tag + '-normal-original');
            await enter(site, true); await ev('DeepTapeGame.state.camera.zoom=DeepTapeGame.state.camera.targetZoom=1'); await shot(tag + '-normal-laotang');
            await ev('DeepTapeGame.review.setDepthHaze(1)'); await shot(tag + '-normal-laotang-haze');
            await ev('DeepTapeGame.review.setDepthHaze(0);DeepTapeGame.review.frameLaotang(2.4)'); await shot(tag + '-near-laotang');
            if (!site) {
                await ev('DeepTapeGame.state.flashlightOn=false'); await shot('hall-near-laotang-dark'); await ev('DeepTapeGame.state.flashlightOn=true');
                await ev('DeepTapeGame.review.rotateKarstLight(Math.PI)'); await settle(); await shot('hall-near-laotang-left');
                await ev('DeepTapeGame.review.rotateKarstLight(Math.PI)');
            }
        }
        report.stats = await ev('DeepTapeGame.review.laotangStats()'); report.volume = await ev('DeepTapeGame.cave.volume.karstVolumeStats()');
        assert.equal(report.volume.actorFailure, ''); assert.equal(report.stats.error, '');
        for (const [label, zoom, haze] of STILLS_ONLY ? [] : [['near', 2.2, 0], ['normal', 1, 0], ['normal-haze', 1, 1]]) {
            await enter(0, true); await ev(`DeepTapeGame.review.setDepthHaze(${haze});DeepTapeGame.review.frameLaotang(${zoom})`); await settle();
            await ev('DeepTapeGame.world.geometry.world().hidden=false'); await wait(600);
            console.log('录制 ' + label + '（25 秒）');
            await ev(`(()=>{
                const g=DeepTapeGame,canvas=document.getElementById('game'),stream=canvas.captureStream(30);
                const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(v=>MediaRecorder.isTypeSupported(v));
                if(!mime)throw Error('浏览器不支持 WebM 录制');
                const r=window.__laotangCapture={done:false,trace:[],images:{},next:0,nextImage:0,mime,video:null,error:null};
                const chunks=[],recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2400000});
                recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
                recorder.onerror=e=>{r.error=String(e.error||e);r.done=true};
                recorder.onstop=()=>{const reader=new FileReader();reader.onload=()=>{r.video=reader.result;r.done=true;stream.getTracks().forEach(t=>t.stop())};reader.readAsDataURL(new Blob(chunks,{type:mime}))};
                recorder.start(500); g.review.playLaotangStudy();
                const marks=[1,3.2,4.6,7.4,9.4,10.5,11.2,13,17.4,18.6,19.4,23.5];
                const frame=()=>{
                    const s=g.review.laotangStudyStatus();
                    if(!s){setTimeout(()=>recorder.stop(),200);return;}
                    const output=document.getElementById('phase');if(output)output.textContent='固定摇杆脚本 · '+s.label+' · '+s.time.toFixed(1)+' / 25秒';
                    if(s.time>=r.next){const t=g.review.laotangStats();r.trace.push({time:s.time,label:s.label,pose:t.pose,player:t.player,drawn:g.cave.volume.isVolumePlayerDrawn(),blocked:g.world.geometry.circleCollision(t.player.x,t.player.y,16)});r.next+=.1;}
                    if(r.nextImage<marks.length&&s.time>=marks[r.nextImage]){r.images[marks[r.nextImage]]=canvas.toDataURL('image/jpeg',.9);r.nextImage++;}
                    requestAnimationFrame(frame);
                };requestAnimationFrame(frame);
            })()`);
            let done = false;
            for (let i = 0; i < 160; i++) { await wait(500); done = await ev('window.__laotangCapture.done'); if (done) break; }
            assert(done, '录制超时');
            const capture = await ev('({mime:__laotangCapture.mime,trace:__laotangCapture.trace,images:__laotangCapture.images,video:__laotangCapture.video,error:__laotangCapture.error})');
            assert.equal(capture.error, null); assert(capture.video && capture.video.startsWith('data:video/webm'));
            fs.writeFileSync(path.join(OUT, 'swim-' + label + '.webm'), Buffer.from(capture.video.split(',')[1], 'base64'));
            for (const [second, data] of Object.entries(capture.images)) fs.writeFileSync(path.join(OUT, 'swim-' + label + '-' + second + '.jpg'), Buffer.from(data.split(',')[1], 'base64'));
            fs.writeFileSync(path.join(OUT, 'swim-' + label + '-trace.json'), JSON.stringify(capture.trace));
            const trace = capture.trace, xs = trace.map(s => s.player.x), speeds = trace.map(s => s.pose ? s.pose.speed : 0);
            assert(trace.length > 200, '采样太少'); assert(trace.every(s => s.drawn), '有帧退回了二维人物'); assert(trace.every(s => !s.blocked), '人物进了岩石');
            assert(Math.max(...xs) - Math.min(...xs) > 60, '摇杆脚本没有让人物真实游动'); assert(Math.max(...speeds) > 1, '没有游起来');
            const turns = trace.map(s => s.pose ? Math.abs(s.pose.turn) : 0), rolls = trace.map(s => s.pose ? s.pose.roll : 0);
            assert(Math.max(...turns) > .5, '脚本里应当出现转身');
            assert(Math.min(...rolls) < .8 && Math.max(...rolls) > 2.3, '朝左、朝右两种朝向都要出现，掉头时身体要翻过去');
            const coast = trace.filter(s => s.label === '松手滑行'); assert(coast.some(s => s.pose && s.pose.speed > .3 && s.pose.effort < .12), '松手后应当带着余速收腿滑行');
            report.clips.push({ label, zoom, haze, samples: trace.length, travelX: Math.max(...xs) - Math.min(...xs), maximumSpeed: Math.max(...speeds), maximumTurnRate: Math.max(...turns), rollRange: [Math.min(...rolls), Math.max(...rolls)] });
            console.log('已保存 swim-' + label + '.webm');
        }
        await ev('DeepTapeGame.review.setDepthHaze(0);DeepTapeGame.review.frameLaotang(null);DeepTapeGame.review.enableLaotang(false)'); await wait(300);
        assert.equal(await ev('DeepTapeGame.cave.volume.isVolumePlayerDrawn()'), false, '关闭后应回到原二维人物');
        assert.equal(await ev('DeepTapeGame.cave.config.karst.depthHaze'), 0);
        report.errors = b.errors; assert.equal(b.errors.length, 0, JSON.stringify(b.errors)); report.status = 'passed';
    } catch (error) { report.status = 'failed'; report.failure = error.stack; process.exitCode = 1; }
    finally {
        fs.writeFileSync(path.join(OUT, 'capture-report.json'), JSON.stringify(report, null, 2));
        console.log(JSON.stringify({ status: report.status, failure: report.failure, shots: report.shots, clips: report.clips, stats: report.stats }, null, 2)); await b.close();
    }
})();
