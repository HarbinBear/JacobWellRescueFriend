// 只通过实际手势与键盘走第一关和换洞，不设置金钱、装备、位置或采集状态。
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { openReviewBrowser } = require('../design/cave-room/browser.cjs');
const out = path.resolve(__dirname,'../node_modules/.cache/expedition');
let server;
const wait = ms => new Promise(r => setTimeout(r,ms));
(async()=>{
    fs.mkdirSync(out,{recursive:true});
    let url=process.env.JWR_PREVIEW_URL;
    if(!url){
        server=require('./serveExpedition').preview();
        await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
        url='http://127.0.0.1:'+server.address().port+'/';
    }
    const b=await openReviewBrowser(url,1440,900);
    const ev=expression=>b.evaluate(`(()=>{const g=DeepTapeGame,w=g.world.geometry.world(),p=w?.expedition;return (${expression})})()`);
    async function until(condition,seconds=10){
        const end=Date.now()+seconds*1000;
        while(!await ev(condition)){
            if(Date.now()>end)throw Error('等待超时 '+condition+' '+JSON.stringify(await ev('({dx:g.player.x-w?.originX,y:g.player.y,elapsed:w?.elapsed,p})')));
            await wait(25);
        }
    }
    async function shot(name){
        await wait(80);
        const image=await ev('document.getElementById("game").toDataURL("image/png")');
        fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.split(',')[1],'base64'));
    }
    async function tap(id,menu=false){
        const pos=await ev(`(()=>{
            const r=document.getElementById("game").getBoundingClientRect(),c=g.cave.config;
            const target=(${menu?'g.ui.menu()':'g.world.hud.worldButtons()'}).find(t=>t.id==='${id}');
            return target?{x:r.x+(target.x+target.w/2)/c.screenWidth*r.width,y:r.y+(target.y+target.h/2)/c.screenHeight*r.height,id:2}:null;
        })()`);
        assert(pos,'找不到按钮 '+id);
        await b.command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos]});
        await b.command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    const key=(key,down)=>b.command('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code:'Key'+key.toUpperCase()});
    try{
        await until("g.assets.images.isImageReady('expedition-title')");
        await shot('title');await tap('guide',true);await shot('guide');
        await b.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
        assert.equal(await ev('g.ui.menu()[0].id'),'continue');
        await tap('guide',true);await tap('guide',true);
        await tap('continue',true);await until('g.world.render.assetsReady()&&w.elapsed>.25');
        await shot('shore');await tap('workshop');await tap('sites');
        await tap('site-1');assert.equal(await ev('w.panel'),'sites');
        await shot('sites');await tap('camp-close');await tap('depart');
        await shot('depart');
        await key('d',true);await key('s',true);
        await until('g.player.x>=w.originX-27');await key('d',false);
        await until('g.player.y>w.surfaceY+480');await shot('descent');
        await until('g.player.y>w.surfaceY+570');await shot('beacon');
        await until('p.tubes===1');await key('s',false);
        const first=await ev('p');
        assert.equal(first.cargo.length,3);
        await shot('core');await tap('quick-shore');
        assert.equal(await ev('w.panel'),'workshop');
        assert.equal(await ev('p.coins'),40);assert.equal(await ev('p.ore+p.sand'),3);
        await shot('receipt');assert(await ev('p.ore>=2'));
        const paused=await ev('w.elapsed');
        await tap('craft');assert.equal(await ev('p.reserve'),1);
        await tap('sell');assert(await ev('p.coins>=52&&p.ore+p.sand===0'));
        await tap('equipment');await shot('gear');await tap('gear-tank');
        assert.equal(await ev('g.player.o2Max'),180);
        assert.equal(await ev('w.elapsed'),paused);
        await tap('sites');await shot('unlocked');await tap('site-1');
        assert.equal(await ev('w.panel'),'travel');await shot('travel');
        await tap('travel-ok');await until('p.site===1&&w.elapsed>.1');
        assert.equal(await ev('g.player.o2'),180);
        const snapshot=await ev('p');await tap('navigation');await tap('save-menu');
        await ev("wx.setDeviceOrientation({value:'portrait',success(){}})");
        await shot('porttitle');await tap('continue',true);await until('g.world.render.assetsReady()');
        assert.deepEqual(await ev('p'),snapshot);
        await tap('workshop');await shot('porthub');await tap('sites');await shot('portsites');
        await tap('site-1');assert(await ev('w.headWet&&p.site===1'));
        await shot('portrait');assert.deepEqual(b.errors,[]);
        console.log('通过真实操作完成首关、制作备用气、卖矿、升级气瓶、换洞、竖屏续档和再次下潜。',snapshot);
    }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server?.close());
