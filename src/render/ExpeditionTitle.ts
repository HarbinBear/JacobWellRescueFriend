import { logicW,logicH,ctx as c } from './Canvas';
import { CONFIG } from '../core/config';
import { getImage,registerImage } from './ImageAssets';
import { readWorldSnapshot } from '../world/continuous/WorldSave';
import { world } from '../world/continuous/Geometry';
import { SITES } from '../world/continuous/Expedition';
import type { MenuButtonId } from './RenderMenu';

let guide=false, saved:ReturnType<typeof readWorldSnapshot>|undefined;
export function toggleGuide(){guide=!guide;}
function progress(){
    if(saved===undefined)saved=readWorldSnapshot();
    return world()?.expedition||saved?.world.expedition;
}
export function titleButtons(){
    const wide=logicW>logicH;
    const width=wide?Math.min(212,logicW*.34):Math.min(252,logicW-70);
    const x=wide?Math.max(logicW*.105,(CONFIG.uiSafeLeft||0)+19):(logicW-width)/2;
    const y=wide?logicH*.57:logicH*.69;
    const button=(id:MenuButtonId,label:string,x:number,y:number,w:number,h:number,primary=false)=>({id,label,x,y,w,h,enabled:true,primary});
    if(guide)return [button('guide','返回',logicW/2-75,logicH/2+87,150,40,true)];
    return [button('continue',progress()?'继续调查':'进入营地',x,y,width,48,true),
        button('guide','潜水指南',x,y+57,width/2,42),
        button('newGame','重新开始',x+width/2,y+57,width/2,42)];
}
function text(s:string,x:number,y:number,size:number,color:string,bold=false){
    c.fillStyle=color;c.font=(bold?'600 ':'')+size+'px -apple-system,"PingFang SC",sans-serif';
    c.fillText(s,x,y);
}
export function drawExpeditionTitle(){
    const w=logicW,h=logicH,wide=w>h,t=Date.now()*.001,buttons=titleButtons();
    c.save();c.textAlign='center';c.textBaseline='middle';
    registerImage('expedition-title','images/shore/expedition.jpg');
    const image=getImage('expedition-title');
    c.fillStyle='#09242b';c.fillRect(0,0,w,h);
    if(image){
        const scale=Math.max(w/image.width,h/image.height),iw=image.width*scale,ih=image.height*scale;
        c.drawImage(image,wide?(w-iw)*.7:Math.max(w-iw,w*.55-iw*.71),(h-ih)*.5,iw,ih);
    }
    const shadow=c.createLinearGradient(0,0,wide?w:0,wide?0:h);
    shadow.addColorStop(0,wide?'rgba(5,19,21,.3)':'rgba(3,17,22,.83)');
    shadow.addColorStop(.43,'rgba(5,19,21,0)');shadow.addColorStop(1,wide?'rgba(5,19,21,0)':'rgba(2,15,18,.94)');
    c.fillStyle=shadow;c.fillRect(0,0,w,h);
    for(let i=0;i<34;i++){
        const x=w*((i*.4721)%1)+Math.sin(t*.35+i)*7,y=h-((i*91+t*(2+i%5))%h);
        c.fillStyle='rgba(211,241,203,'+(.17+.14*Math.sin(t+i))+')';
        c.beginPath();c.arc(x,y,.55+i%3*.33,0,Math.PI*2);c.fill();
    }
    if(guide){
        const x=w/2,y=h/2;
        c.fillStyle='rgba(4,23,27,.95)';c.fillRect(0,0,w,h);
        text('潜水指南',x,y-108,21,'#f2f3db',true);
        const lines=['拖动空白处游动，拖得越远越快。','右侧 ↓ 排气下沉，↑ 充气上浮。','跟随金色箭头，靠近矿物和岩芯自动采集。','点「回岸」入库。耗尽氧气会丢失本趟收获。','活鱼要用腰绳牵回浅滩，快速回岸会松绳。','在营地加工、升级，再从「潜点」换洞。'];
        lines.forEach((s,i)=>text(s,x,y-66+i*23,w<350?11:12,'#cde1d7'));
    }else{
        const center=buttons[0].x+buttons[0].w/2,base=h*(wide?.335:.228);
        text("J  A  C  O  B  ’  S     W  E  L  L",center,base-43,10,'#efc887',true);
        c.font='600 '+(wide?Math.min(46,w*.067):43)+'px "Songti SC",STSong,serif';
        c.fillStyle='#fff5d9';c.fillText('雅各布井',center,base);
        const p=progress();
        text(p?'0'+(p.site+1)+'    '+SITES[p.site].name+'     /     '+p.coins+' 金':'深  潜  调  查',center,base+43,13,'#d0e7d7');
    }
    for(const b of buttons){
        if(b.primary){
            const x=b.x,y=b.y;
            c.fillStyle='#efc686';
            c.beginPath();c.moveTo(x,y+8);c.lineTo(x+8,y);c.lineTo(x+b.w,y);c.lineTo(x+b.w,y+b.h-8);
            c.lineTo(x+b.w-8,y+b.h);c.lineTo(x,y+b.h);c.closePath();c.fill();
        }
        text(b.label,b.x+b.w/2,b.y+b.h/2+1,b.primary?16:13,b.primary?'#102e31':'#f3efdc',b.primary);
    }
    c.restore();
}
