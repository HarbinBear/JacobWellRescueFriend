// Actual continuous-game entry and state transitions. Fixtures only place objects;
// pickup, striking, tying, untying and cutting call the production interaction code.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { openReviewBrowser } = require('../design/cave-room/browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'node_modules/.cache/laotang-player');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function build() {
    require('./buildContinuousGameplayPreview').build(false);
    fs.mkdirSync(output, { recursive: true });
    const source = path.join(root, 'node_modules/.cache/continuous-gameplay');
    // Read-only module access in the disposable browser harness; production code
    // and the default non-review entry are compiled without source substitutions.
    const bundle = fs.readFileSync(path.join(source, 'game-runtime.js'), 'utf8');
    assert(bundle.includes(' const core='), 'Normal preview module boundary exists');
    fs.writeFileSync(path.join(output, 'game-runtime.js'), bundle.replace(' const core=', ' window.__laotangModules=load;\n const core='));
    fs.copyFileSync(path.join(source, 'game.html'), path.join(output, 'game.html'));
}

async function run() {
    if (!process.argv.includes('--no-build')) build();
    const browser = await openReviewBrowser(process.env.JWR_PREVIEW_URL || 'http://127.0.0.1:60972/node_modules/.cache/laotang-player/game.html', 430, 900);
    const report = { source: 'Actual game.ts + src, normal continuous-world entry', checks: [], shots: [], limitations: ['Desktop Chrome exercises the real mobile game; WeChat device GPU/performance needs device acceptance.'] };
    const evaluate = source => browser.evaluate(source);
    const check = (condition, message) => { assert(condition, message); report.checks.push(message); };
    async function shot(name) {
        const data = await evaluate('document.getElementById("game").toDataURL("image/png")');
        fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
        report.shots.push(name + '.png');
    }
    async function closeup(name) {
        await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world();window.__laotangCamera={...g.state.camera,hidden:w.hidden};w.hidden=true;const center=__laotangModules('/src/render/LaotangPlayer').getPlayerRig().toWorld({x:-18,y:0});Object.assign(g.state.camera,{x:center.x,y:center.y,zoom:w.headWet?3.1:4,swayX:0,swayY:0});g.cave.draw()})()`);
        await shot(name);
        await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),backup=window.__laotangCamera;w.hidden=backup.hidden;delete backup.hidden;Object.assign(g.state.camera,backup)})()`);
    }
    async function recordingStart(key) {
        await evaluate(`(()=>{const chunks=[],r=new MediaRecorder(document.getElementById('game').captureStream(30),{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:1800000});window[${JSON.stringify(key)}]={r,chunks};r.ondataavailable=e=>chunks.push(e.data);r.start()})()`);
    }
    async function recordingSave(key, name) {
        const data = await evaluate(`new Promise(resolve=>{const {r,chunks}=window[${JSON.stringify(key)}];r.onstop=()=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.readAsDataURL(new Blob(chunks,{type:'video/webm'}))};r.stop()})`);
        fs.writeFileSync(path.join(output, name + '.webm'), Buffer.from(data.split(',')[1], 'base64'));
    }
    function compactReport() {
        if (report.boot?.w) report.boot.w = { landBlend: report.boot.w.landBlend, grounded: report.boot.w.grounded, headWet: report.boot.w.headWet };
        if (Array.isArray(report.entry)) report.entry = { frames: report.entry.length, from: report.entry[0], to: report.entry[report.entry.length - 1], minBlend: Math.min(...report.entry.map(f => f.blend)) };
        for (const value of Object.values(report)) if (value?.frames && Array.isArray(value.frames)) {
            value.frameCount = value.frames.length;
            const phases = new Set();
            value.frames = value.frames.filter(f => { const key = f.phase + ':' + f.rig?.work?.phase + ':' + f.applied; if (phases.has(key)) return false; phases.add(key); return true; });
        }
    }
    async function until(expression, timeout = 8000) {
        const started = Date.now();
        while (!await evaluate(expression)) { assert(Date.now() - started < timeout, 'Timed out: ' + expression); await wait(50); }
    }
    async function touch(type, point) {
        const p = point && await evaluate(`(()=>{const r=document.getElementById('game').getBoundingClientRect(),c=DeepTapeGame.cave.config;return{x:r.x+${point.x}/c.screenWidth*r.width,y:r.y+${point.y}/c.screenHeight*r.height}})()`);
        await browser.command('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ ...p, id: 1 }] : [] });
    }
    async function gesture(worldPoint, mode) {
        await until('DeepTapeGame.state.interaction.cooldown<=0&&DeepTapeGame.state.fishBump.stunTimer<=0');
        const p = await evaluate(`(()=>{const g=DeepTapeGame,a=g.interactions,p=${JSON.stringify(worldPoint)},c=${mode === 'rope' ? 'a.layout.getRopeControlPosition()' : 'a.layout.getActionWheelCenter()'},b=${mode === 'rope' ? 'c' : 'a.layout.getActionControlPosition()'},ang=Math.atan2(p.y-g.player.y,p.x-g.player.x),r=${mode === 'rope' ? 82 : 68};return{button:b,target:{x:c.x+Math.cos(ang)*r,y:c.y+Math.sin(ang)*r}}})()`);
        await touch('touchStart', p.button); await touch('touchMove', p.target);
        const aim = await evaluate(mode === 'rope' ? 'DeepTapeGame.interactions.wheel.getRopeWheelAim()?.target?.kind' : 'DeepTapeGame.state.interaction.aim?.target?.kind');
        report.lastGesture={aim,point:worldPoint,mode,state:await evaluate('({task:DeepTapeGame.state.interaction.task,aim:DeepTapeGame.state.interaction.aim?.target?.kind,fish:DeepTapeGame.state.fishEnemies[0]&&{x:DeepTapeGame.state.fishEnemies[0].x,y:DeepTapeGame.state.fishEnemies[0].y,angle:DeepTapeGame.state.fishEnemies[0].angle},player:{x:DeepTapeGame.player.x,y:DeepTapeGame.player.y}})')};await touch('touchEnd'); return aim;
    }
    async function trace(name) {
        const result = await evaluate(`new Promise(resolve=>{const start=performance.now(),frames=[],shots={};function frame(){const g=DeepTapeGame,t=g.state.interaction.task,r=__laotangModules('/src/render/LaotangPlayer').getPlayerRig();
            if(t){const p=t.time/t.duration,work=g.interactions.work.getInteractionWorkPose();let contactError=null;if(r.tool&&r.work){const a=r.toWorld(r.tool.point),n=r.tool.kind==='tank'?20:13,b=r.toWorld({x:r.tool.point.x+Math.cos(r.tool.angle)*n,y:r.tool.point.y+Math.sin(r.tool.angle)*n}),target=r.work.target;if(r.tool.kind==='tank')contactError=Math.hypot(b.x-target.x,b.y-target.y);else if(r.tool.kind==='shears'){const dx=b.x-a.x,dy=b.y-a.y,u=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.y-a.y)*dy)/(dx*dx+dy*dy)));contactError=Math.hypot(a.x+dx*u-target.x,a.y+dy*u-target.y)}}frames.push({contactError,time:performance.now()-start,phase:t.phase,progress:p,applied:!!t.applied,kind:t.kind,target:t.point,work,rig:r,impact:g.state.interaction.impact?.kind,ropes:g.state.rope.ropes.length});
                const key=t.phase==='approach'?'approach':t.applied?'impact':p<.3?'windup':p<.57?'prepare':'output';if(!shots[key])shots[key]=document.getElementById('game').toDataURL('image/png');
                if(performance.now()-start<7000){requestAnimationFrame(frame);return;}}
            resolve({frames,shots,feedback:g.state.interaction.feedback,running:!!t});}requestAnimationFrame(frame);})`);
        for (const [phase, data] of Object.entries(result.shots)) {
            const file = name + '-' + phase + '.png'; fs.writeFileSync(path.join(output, file), Buffer.from(data.split(',')[1], 'base64')); report.shots.push(file);
        }
        delete result.shots;
        report[name] = result;
        if(!result.feedback?.success)result.diagnostic=await evaluate('(()=>{const g=DeepTapeGame,f=g.state.fishEnemies[0];return{fish:f&&{x:f.x,y:f.y,bound:f.bound,stunFrames:f.stunFrames},contact:f&&g.interactions.rope.getRopeContact(f),links:g.state.rope.links.map(l=>({length:l.length,tension:l.tension,path:l.path})),player:{x:g.player.x,y:g.player.y}}})()');
        check(!result.running && result.feedback?.success, name + ' completes through the production task');
        check(result.frames.some(f => !f.applied && f.phase === 'perform'), name + ' visibly prepares before completion');
        if (result.frames[0]?.kind === 'stun' || result.frames[0]?.kind === 'cut') check(result.frames.some(f => f.applied), name + ' shows impact before recovery ends');
        if(result.frames[0]?.kind==='stun'||result.frames[0]?.kind==='cut'){const hit=result.frames.find(f=>f.applied&&f.contactError!=null);check(hit&&hit.contactError<4,name+' visible tool reaches the real target at first applied frame');}
        return result;
    }
    try {
        await evaluate('DeepTapeGame.start()');
        await until('DeepTapeGame.world.geometry.world()&&DeepTapeGame.world.render.assetsReady()');
        await wait(600);
        report.boot = await evaluate(`(()=>{const g=DeepTapeGame;return{source:g.source,review:!!g.review,graphics:g.world.render.worldGraphicsStats(),rig:__laotangModules('/src/render/LaotangPlayer').getPlayerRig(),w:g.world.geometry.world()}})()`);
        check(report.boot.source === 'actual-mobile-src' && !report.boot.review, 'Default non-review mobile entry boots');
        check(!!report.boot.rig, 'Default player has the new side-view rig');
        await recordingStart('__laotangFullRecording');
        await shot('01-default-shore');
        await closeup('01b-shore-shoes-close');

        report.repeatDraw = await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),m=__laotangModules('/src/render/LaotangPlayer'),cloth=__laotangModules('/src/render/RenderLaotang');w.hidden=true;const before=JSON.stringify(m.getPlayerRig()),towel=JSON.stringify(cloth.getPlayerTowelSnapshot()),time=g.player.animTime;for(let i=0;i<30;i++){m.getPlayerTorch();m.getPlayerMouth();m.getPlayerRig();g.cave.draw()}const after=JSON.stringify(m.getPlayerRig());w.hidden=false;return{same:before===after,timeSame:time===g.player.animTime,towelSame:towel===JSON.stringify(cloth.getPlayerTowelSnapshot())}})()`);
        check(report.repeatDraw.same && report.repeatDraw.timeSame && report.repeatDraw.towelSame, 'Repeated sampling and drawing do not advance player or towel animation');

        // Set the start position on the real shallow bank, then run the normal
        // movement update; no position interpolation is used for the transition.
        await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world();g.cave.config.infiniteO2=true;g.state.fishEnemies=[];g.state.npc.active=false;g.player.x=w.originX-455;g.player.y=g.world.geometry.groundAt(g.player.x)-g.world.layout.footReach;g.player.vx=g.player.vy=0;w.grounded=true;w.landBlend=1;w.wet=0;w.headWet=false;w.panel=null;g.input.move=0;g.camera.snapCameraToPlayer()})()`);
        await wait(200); await shot('02-shallow-bank');
        const moveStart = { x: 65, y: 390 }, moveEnd = { x: 135, y: 420 };
        await touch('touchStart', moveStart); await touch('touchMove', moveEnd);
        report.entry = await evaluate(`new Promise(resolve=>{const start=performance.now(),frames=[];function frame(){const g=DeepTapeGame,w=g.world.geometry.world();frames.push({elapsed:performance.now()-start,x:g.player.x,y:g.player.y,blend:w.landBlend,wet:w.wet,headWet:w.headWet,grounded:w.grounded,rig:__laotangModules('/src/render/LaotangPlayer').getPlayerRig()});if(performance.now()-start<3600){requestAnimationFrame(frame);return}resolve(frames)}requestAnimationFrame(frame)})`);
        await touch('touchEnd');
        check(report.entry.some(f => f.blend < .5), 'Native movement enters water from the real bank');
        check(report.entry.some(f => f.blend > .75), 'The bank-to-water transition includes a standing pose');
        await shot('03-entered-water');

        // A clear shallow shaft position provides repeatable views at ordinary
        // phone scale and lets real interaction code approach within hand reach.
        await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world();g.interactions.work.resetInteractions();g.interactions.rope.cancelRopePlacement();g.state.rope.ropes=[];g.state.rope.links=[];Object.assign(g.player,{x:w.originX+25,y:w.surfaceY+240,vx:0,vy:0,angle:0,targetAngle:0});Object.assign(w,{grounded:false,landBlend:0,wet:1,headWet:true,resting:false});g.input.targetAngle=0;g.input.move=0;g.state.flashlightOn=true;__laotangModules('/src/logic/BCDSystem').resetBCDSystem();g.camera.snapCameraToPlayer()})()`);
        await wait(400); await shot('04-swim-right-phone');
        await closeup('04b-swim-shoes-close');
        report.light = await evaluate(`(()=>{const m=__laotangModules('/src/render/LaotangPlayer'),g=DeepTapeGame,t=m.getPlayerTorch();return{torch:t,mouth:m.getPlayerMouth(),rig:m.getPlayerRig(),player:{x:g.player.x,y:g.player.y},distance:Math.hypot(t.x-g.player.x,t.y-g.player.y)}})()`);
        check(report.light.distance > 5, 'Flashlight source is offset to the hand instead of the player center');
        await evaluate('DeepTapeGame.state.flashlightOn=false'); await wait(100); await shot('05-flashlight-off');
        await evaluate('DeepTapeGame.state.flashlightOn=true');

        report.wallLight = await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),m=__laotangModules('/src/render/LaotangPlayer'),saved={x:g.player.x,y:g.player.y,angle:g.player.angle};let result=null;w.hidden=true;for(let x=w.originX-180;x<w.originX-80;x+=2){const y=w.surfaceY+300;if(g.world.geometry.circleCollision(x,y,g.cave.config.maze.playerRadius)||!g.world.geometry.circleCollision(x-30,y+5,1.5))continue;Object.assign(g.player,{x,y,angle:Math.PI});const r=m.getPlayerRig(),p=g.cave.light.getLightPolygon(r.torch.x,r.torch.y,r.torch.angle,300,35);result={torch:r.torch,inside:g.world.geometry.circleCollision(r.torch.x,r.torch.y,1.5),centerRay:p[Math.floor(p.length/2)],origin:{x,y}};break}Object.assign(g.player,saved);w.hidden=false;return result})()`);
        check(report.wallLight && !report.wallLight.inside && report.wallLight.centerRay.dist < 45, 'Near-wall hand retracts the lens and its light ray stops at the real bank');

        // Record the actual canvas at real wall-clock speed while native movement
        // makes a left/right reversal. The visual body must stay in side profile.
        await evaluate(`(()=>{const c=document.getElementById('game'),chunks=[],r=new MediaRecorder(c.captureStream(30),{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:1800000});window.__laotangRecording={r,chunks};r.ondataavailable=e=>chunks.push(e.data);r.start()})()`);
        await touch('touchStart', { x: 95, y: 410 }); await touch('touchMove', { x: 25, y: 410 });
        await wait(1300); await shot('06-swim-left-phone'); await touch('touchEnd');
        await closeup('06b-left-shoes-close');
        await touch('touchStart', { x: 65, y: 410 }); await touch('touchMove', { x: 135, y: 410 });
        await wait(1300); await touch('touchEnd');
        const recording = await evaluate(`new Promise(resolve=>{const {r,chunks}=window.__laotangRecording;r.onstop=()=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.readAsDataURL(new Blob(chunks,{type:'video/webm'}))};r.stop()})`);
        fs.writeFileSync(path.join(output, 'real-game-reversal.webm'), Buffer.from(recording.split(',')[1], 'base64'));

        // Fixture: real bank-anchored net, and a fish caught by the existing
        // resolveWovenRopeContact algorithm. Nothing is pre-stunned or pre-bound.
        report.fishSetup = await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),r=g.interactions.rope,rocks=g.cave.geometry,fishModule=__laotangModules('/src/logic/FishEnemy');g.interactions.work.resetInteractions();r.cancelRopePlacement();g.state.rope.links=[];const best={x:w.originX+25,y:w.surfaceY+250},ropes=[];function anchor(p,a){let d=1500,wall=null;for(const candidate of g.state.mazeRescue.mazeWalls){const n=rocks.rayHitsRock(candidate,p.x,p.y,Math.cos(a),Math.sin(a),d);if(n<d){d=n;wall=candidate}}return wall?{point:{x:p.x+Math.cos(a)*(d-.3),y:p.y+Math.sin(a)*(d-.3)},wall}:null}for(const offset of [-36,-24,-12,0,12,24,36])for(const angle of [0,.55,-.55]){const p={x:best.x,y:best.y+offset},a=anchor(p,angle+Math.PI),b=anchor(p,angle);if(a&&b&&rocks.rockSegmentClear(g.state.mazeRescue.mazeWalls,a.point,b.point))ropes.push({start:a.point,end:b.point,startWall:a.wall,endWall:b.wall,path:[a.point,b.point],mode:'tight',slackFactor:0})}g.state.rope.ropes=ropes;r.resetRopeMotion();const fish=fishModule.createFishEnemy(best.x,best.y-58,best.x,best.y,150,'rammer');fish.angle=fish.targetAngle=Math.PI/2;g.state.fishEnemies=[fish];for(let i=0;i<60;i++){r.updateRopeMotion();const from={x:fish.x,y:fish.y};fish.vx=0;fish.vy=3.7;fish.y+=3.7;r.resolveWovenRopeContact(fish,from,g.cave.config.fishEnemy.size*.48,{x:0,y:3.7},()=>true);if(r.getRopeContact(fish)?.kind==='snag')break}fish.vx=fish.vy=0;return{ropes:ropes.length,caught:r.getRopeContact(fish)?.kind==='snag'}})()`);
        check(report.fishSetup.caught && report.fishSetup.ropes > 0, 'Fixture fish is captured by actual woven-rope physics');
        await wait(650);
        await evaluate(`window.__nearLaotangFish=part=>{const g=DeepTapeGame,f=g.state.fishEnemies[0],p=part==='knot'?g.interactions.fishGeometry.fishKnotPoint(f):part==='net'?g.interactions.fishGeometry.fishNetHandlePoint(f):g.interactions.fishGeometry.fishHeadPoint(f);g.interactions.work.cancelInteractionInput();const a=part==='head'?Math.PI:Math.atan2(p.y-f.y,p.x-f.x);Object.assign(g.player,{x:p.x+Math.cos(a)*24,y:p.y+Math.sin(a)*24,vx:0,vy:0,angle:a+Math.PI,targetAngle:a+Math.PI});g.input.targetAngle=g.player.angle;g.input.move=0;__laotangModules('/src/logic/BCDSystem').resetBCDSystem();g.camera.snapCameraToPlayer();return p}`);
        let target = await evaluate('__nearLaotangFish("head")');
        check(await gesture(target, 'action') === 'fish', 'Native action wheel selects the real fish');
        await trace('07-stun'); check(await evaluate('DeepTapeGame.state.fishEnemies[0].stunFrames>0'), 'Bottle impact stuns the fish');
        target = await evaluate('__nearLaotangFish("knot")');
        check(await gesture(target, 'rope') === 'fish', 'Native rope wheel selects the stunned fish');
        await trace('08-bind'); check(await evaluate('DeepTapeGame.state.fishEnemies[0].bound&&DeepTapeGame.state.rope.active'), 'Knot completion binds the fish and starts the real rope');

        // Cut while the newly stunned fish remains in the real, time-limited net pocket.
        target = await evaluate('__nearLaotangFish("net")');
        check(await gesture(target, 'action') === 'net', 'Native action wheel selects the connected net');
        await trace('10-cut');
        check(await evaluate('DeepTapeGame.state.rope.ropes.length===0&&DeepTapeGame.state.fishEnemies[0].bound&&DeepTapeGame.state.rope.active'), 'Shears remove the net while retaining fish binding and the active fish rope');
        // The self socket is an actual wheel target, not an artificial world ray.
        let button = await evaluate('DeepTapeGame.interactions.layout.getRopeControlPosition()');
        await touch('touchStart', button);
        let socket = await evaluate('DeepTapeGame.interactions.layout.getSelfSockets(DeepTapeGame.state.wheel.centerX,DeepTapeGame.state.wheel.centerY,DeepTapeGame.cave.config.marker.wheelOuterRadius)[0]');
        await touch('touchMove', socket); await wait(450);
        check(await evaluate('DeepTapeGame.interactions.wheel.getRopeWheelAim()?.target?.kind') === 'self', 'Native self socket selects the player waist');
        await touch('touchEnd'); await trace('09-tie-waist');
        check(await evaluate('DeepTapeGame.interactions.rope.getPlayerRopeEnds().length===1'), 'The fish tether actually attaches to the player');
        await until('DeepTapeGame.state.interaction.cooldown<=0');
        button = await evaluate('DeepTapeGame.interactions.layout.getActionControlPosition()'); await touch('touchStart', button);
        socket = await evaluate('(()=>{const a=DeepTapeGame.interactions,c=a.layout.getActionWheelCenter();return a.layout.getSelfSockets(c.x,c.y,DeepTapeGame.cave.config.fishInteraction.wheelRadius,1)[0]})()');
        await touch('touchMove', socket); await touch('touchEnd'); await trace('11-untie');
        check(await evaluate('DeepTapeGame.interactions.rope.getPlayerRopeEnds().length===0&&DeepTapeGame.state.rope.links.length===0'), 'Untying removes the actual player tether');

        report.pickupGuards = await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),pickup=__laotangModules('/src/extraction/logic/ItemPickup'),ex=__laotangModules('/src/extraction/core/ExtractionState').ensureExtractionState(),r=g.state.mazeRescue.relics.find(r=>!ex.diveSession.pickedRelicIds.includes(r.id));if(!r)return{missing:true};const actor={x:g.player.x,y:g.player.y},item={x:r.x,y:r.y},bag=JSON.stringify(ex.bag),picked=JSON.stringify(ex.diveSession.pickedRelicIds);w.hidden=true;r.x=g.player.x+100;r.y=g.player.y;const distant=pickup.performPickup(r.id);Object.assign(g.player,${JSON.stringify(report.wallLight.origin)});r.x=g.player.x-24;r.y=g.player.y;const occluded=pickup.performPickup(r.id);Object.assign(g.player,actor);Object.assign(r,item);w.hidden=false;return{distant,occluded,unchanged:bag===JSON.stringify(ex.bag)&&picked===JSON.stringify(ex.diveSession.pickedRelicIds)}})()`);
        check(!report.pickupGuards.distant?.ok && !report.pickupGuards.occluded?.ok && report.pickupGuards.unchanged, 'Distant and rock-occluded items cannot enter inventory');
        report.pickup = await evaluate(`(()=>{const g=DeepTapeGame,pickup=__laotangModules('/src/extraction/logic/ItemPickup'),ex=__laotangModules('/src/extraction/core/ExtractionState').ensureExtractionState(),r=g.state.mazeRescue.relics.find(r=>!ex.diveSession.pickedRelicIds.includes(r.id));if(!r)return{missing:true};r.x=g.player.x+20;r.y=g.player.y+6;const before=ex.bag.items.filter(Boolean).length,result=pickup.performPickup(r.id);return{result,before,after:ex.bag.items.filter(Boolean).length,anim:{...g.player.carryItemAnim},marked:ex.diveSession.pickedRelicIds.includes(r.id)}})()`);
        check(report.pickup.result?.ok && report.pickup.after === report.pickup.before + 1 && report.pickup.marked && report.pickup.anim.active, 'Actual pickup adds inventory and starts carry animation');
        await wait(220); await shot('12-pickup-reach'); await wait(380); await shot('13-pickup-stow');

        await until('!DeepTapeGame.player.carryItemAnim.active');
        // Start a fresh neutral hover and breathing cycle in the same open shaft.
        // A full inhale lifts the swimmer slightly during the 1.2 s hold, so place
        // the bottle just overhead. Physics and range cancellation remain active.
        report.oxygen = await evaluate(`(()=>{
            const g=DeepTapeGame,w=g.world.geometry.world();
            __laotangModules('/src/logic/DriveMode').resetDriveInput();
            Object.assign(g.player,{x:w.originX+25,y:w.surfaceY+240,vx:0,vy:0,angle:0,targetAngle:0});
            g.input.targetAngle=0;g.camera.snapCameraToPlayer();
            __laotangModules('/src/logic/BreathSystem').resetBreathSystem();
            __laotangModules('/src/logic/BCDSystem').resetBCDSystem();
            const t=g.state.mazeRescue.oxygenTanks.find(t=>!t.consumed),oxygen=__laotangModules('/src/logic/OxygenTank');
            if(!t)return{missing:true};
            t.x=g.player.x+100;t.y=g.player.y-18;t.holdProgress=0;
            const distant=oxygen.startInstallTank(t.id);
            t.x=g.player.x+16;window.__laotangTankId=t.id;
            const started=oxygen.startInstallTank(t.id);
            return{id:t.id,distant,started,feedbackCleared:!g.state.interaction.feedback,initialProgress:t.holdProgress,startedAt:Date.now()};
        })()`);
        check(!report.oxygen.distant && report.oxygen.started && report.oxygen.initialProgress === 0, 'Oxygen installation requires real reach and starts with zero progress');
        check(report.oxygen.feedbackCleared, 'Successful oxygen installation clears the earlier out-of-reach feedback');
        await wait(400);
        report.oxygen.installPose = await evaluate(`(()=>{const g=DeepTapeGame,t=g.state.mazeRescue.oxygenTanks.find(t=>t.id===window.__laotangTankId),pose=__laotangModules('/src/logic/OxygenTank').getOxygenInstallPose(),r=__laotangModules('/src/render/LaotangPlayer').getPlayerRig();return{progress:t.holdProgress,consumed:t.consumed,phase:pose?.phase,action:r.pose.action,light:r.flashlight.hand,handDistance:Math.hypot(r.hands.near.x-t.x,r.hands.near.y-t.y)}})()`);
        check(report.oxygen.installPose.phase === 'install' && !report.oxygen.installPose.consumed && report.oxygen.installPose.progress > 0 && report.oxygen.installPose.progress < 1 && report.oxygen.installPose.light === 'stowed' && report.oxygen.installPose.handDistance < 2.5, 'During installation the hand touches the unconsumed world bottle and the lamp is stowed');
        await shot('14a-oxygen-install-in-place');
        await until('DeepTapeGame.player.welcomeArmsAnim.active');
        report.oxygen.completed = await evaluate(`(()=>{const g=DeepTapeGame,r=__laotangModules('/src/render/LaotangPlayer').getPlayerRig();return{consumed:g.state.mazeRescue.consumedTankIds.includes(window.__laotangTankId),action:r.pose.action,tool:r.tool,finishedAt:Date.now()}})()`);
        check(report.oxygen.completed.consumed && report.oxygen.completed.action === 'installTank' && report.oxygen.completed.tool?.kind === 'tank', 'Installation consumes the real world bottle and holds it during recovery');
        check(report.oxygen.completed.finishedAt - report.oxygen.startedAt >= 900, 'Oxygen installation visibly progresses instead of completing instantly');
        await wait(200); await shot('14-oxygen-welcome');
        await until('!DeepTapeGame.player.welcomeArmsAnim.active');
        report.regulator = await evaluate(`(()=>{const g=DeepTapeGame;__laotangModules('/src/logic/CollisionImpact').triggerCollisionImpact(7,0,g.player.x,g.player.y);return{active:g.player.regulatorAnim.active,action:__laotangModules('/src/render/LaotangPlayer').getPlayerRig().pose.action}})()`);
        check(report.regulator.active && report.regulator.action === 'regulator', 'Production collision feedback triggers regulator recovery');
        await wait(300); await shot('15-regulator-recovery');
        await until('!DeepTapeGame.player.regulatorAnim.active');

        report.deepCave = await evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),t=g.cave.terrain.getKarstTerrain(g.state.mazeRescue),rooms=(t.volume?.rearRegions.rooms||[]).filter(r=>r.y>w.seamY+220&&!g.world.geometry.circleCollision(r.x,r.y,45));rooms.sort((a,b)=>Math.hypot(a.x-w.originX,a.y-w.seamY)-Math.hypot(b.x-w.originX,b.y-w.seamY));const room=rooms[0];if(!room)return null;__laotangModules('/src/logic/DriveMode').resetDriveInput();Object.assign(g.player,{x:room.x,y:room.y,vx:0,vy:0,angle:0,targetAngle:0});Object.assign(w,{landBlend:0,wet:1,headWet:true,grounded:false,resting:false});g.state.flashlightOn=true;g.camera.snapCameraToPlayer();return{x:room.x,y:room.y,grammar:room.grammar}})()`);
        check(!!report.deepCave, 'The same 2D player enters an actual 3D cave room');
        await wait(700); await shot('18-deep-cave-phone'); await closeup('18b-deep-cave-close');
        check(await evaluate('!DeepTapeGame.cave.volume.isVolumePlayerDrawn()'), 'The normal 3D cave keeps the new 2D actor');
        await evaluate('DeepTapeGame.state.flashlightOn=false'); await wait(150); await shot('19-deep-cave-light-off');
        await evaluate('DeepTapeGame.state.flashlightOn=true');

        await evaluate(`(()=>{const g=DeepTapeGame;g.world.runtime.quickReturnToShore();g.world.runtime.closeWorldPanel();const w=g.world.geometry.world();g.player.x=w.originX+g.world.layout.rest.x-10;g.player.y=g.world.geometry.groundAt(g.player.x)-g.world.layout.footReach;w.grounded=true;w.landBlend=1;w.headWet=false;g.world.runtime.toggleRest();g.camera.snapCameraToPlayer()})()`);
        check(await evaluate('DeepTapeGame.world.geometry.world().resting'), 'The real shore rest control enters the new chair pose');
        await wait(150); await shot('16-shore-rest'); await closeup('16b-rest-close');
        await recordingSave('__laotangFullRecording', 'real-game-actions');
        await evaluate(`(()=>{__laotangModules('/src/story/HomeScene').enterHomeScene();__laotangModules('/src/story/HomeActors').setMan(DeepTapeGame.cave.config.screenWidth,DeepTapeGame.cave.config.screenHeight,'desk',true)})()`);
        await wait(1200); await shot('17-home-rescuer');
        report.errors = browser.errors;
        check(browser.errors.length === 0, 'No browser runtime exceptions');
        compactReport();
        fs.writeFileSync(path.join(output, 'browser-report.json'), JSON.stringify(report, null, 2));
        console.log(JSON.stringify({ checks: report.checks, shots: report.shots.length, output }, null, 2));
    } catch (error) {
        report.failure = error.stack;
        report.errors = browser.errors;
        compactReport();
        fs.writeFileSync(path.join(output, 'browser-report.json'), JSON.stringify(report, null, 2));
        try { await shot('failure'); } catch (_) {}
        throw error;
    } finally { await browser.close(); }
}

if (require.main === module) run().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
module.exports = { build, run };
