import { player,state } from '../../core/state';
import { world,depthMeters } from './Geometry';
import { worldSegmentClear } from './Routes';
import { complete,spareOre,stat,surge } from './Expedition';
import { guidePoint,surveyTarget,survey } from './SurveyRoute';

type Context=CanvasRenderingContext2D;

// 远处悬浮物让玩家在看仪表前就能看见冷泉和涌潮。用世界时钟驱动，打开菜单时一并暂停。
export function drawWaterConditions(c:Context,width:number,height:number){
    const w=world(),p=w?.expedition;
    if(!w||!p||p.site<2||!w.headWet||(w as any).overview)return;
    const depth=depthMeters(player.y),t=w.elapsed;
    const cold=p.site===2,storm=surge(p,depth,t);
    const intensity=cold?Math.min(1,(depth-10)/2):storm?Math.min(1,(t%12-9)*4,(12-t%12)*4):0;
    if(intensity<=0)return;
    c.save();
    const fog=c.createLinearGradient(0,0,cold?0:width,cold?height:0);
    const tint=cold?'rgba(69,167,224,':'rgba(243,107,64,';
    fog.addColorStop(0,tint+'.13)');fog.addColorStop(.5,tint+'0)');fog.addColorStop(1,tint+'.16)');
    c.globalAlpha=intensity;c.fillStyle=fog;c.fillRect(0,0,width,height);
    c.strokeStyle=cold?'#a8efff':'#ffd8b4';
    for(let i=0;i<42;i++){
        const speed=.5+(i*1.714%1),drift=cold?0:(t%12)*speed*286;
        const x=(i*113.7+drift)%(width+48)-24+Math.sin(t+i)*9;
        const y=height-((i*197.8+speed*t*(cold?23:4))%height)+Math.sin(x*.022+i)*4;
        const length=cold?1:14*speed;
        c.globalAlpha=intensity*(.17+.1*Math.sin(t*2+i));
        c.lineWidth=cold?1.3:.8;c.beginPath();c.moveTo(x,y);
        c.lineTo(x+length,y-(cold?speed*2:Math.sin(x*.016+i)*2));c.stroke();
    }
    c.restore();
}

function polygon(c:Context,fill:string,points:number[]){
    c.fillStyle=fill;c.beginPath();c.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
    c.closePath();c.fill();
}
export function gem(c:Context,gold:boolean){
    const shadow=gold?'#ab582e':'#226679',mid=gold?'#eea54c':'#51c9c0',light=gold?'#ffe59a':'#b1ffed';
    polygon(c,shadow,[-9,1,-8,-4,-3,-2,0,5,6,-4,10,-3,8,4,1,8,-6,6]);
    polygon(c,mid,[-9,1,-8,-4,-4,3,-1,6,-6,5]);
    polygon(c,light,[2,5,6,-4,10,-3,6,3]);
    polygon(c,mid,[-4,-6,1,-12,5,-5,2,5,-2,7,-5,2]);
    polygon(c,light,[-4,-6,1,-12,0,-4,-2,7,-5,2]);
    polygon(c,'#f9fff0',[1,-12,5,-5,0,-4]);
    polygon(c,shadow,[0,-4,2,5,-2,7]);
}
function beacon(c:Context,t:number,blue:boolean){
    c.strokeStyle=blue?'#8bdaff':'#f5c471';c.lineWidth=1.2;
    for(let i=0;i<4;i++){
        const a=t*.38+i*Math.PI*.5;
        c.beginPath();c.arc(0,0,20,a,a+1.1);c.stroke();
    }
    c.save();c.rotate(-.29);
    c.fillStyle='#392f24';c.fillRect(-7,-13,14,26);
    c.fillStyle=blue?'#419be5':'#ffa74a';c.fillRect(-5,-10,10,20);
    c.fillStyle=blue?'#a6f8ff':'#fff5b2';c.fillRect(-3,-10,5,20);
    c.fillStyle='#e5f4d6';
    for(const y of [-13,-8,7,11])c.fillRect(-7,y,14,2);
    c.restore();
}
export function drawSurvey(c:Context){
    const w=world(),p=w?.expedition;
    if(!w||!p||w.landBlend>.65||(w as any).overview)return;
    const target=surveyTarget(w),blue=complete(p),route=survey(w),zoom=state.camera.zoom;
    const t=w.elapsed,swap=spareOre(p),full=p.cargo.length>=stat(p,'bag');
    const warning=surge(p,depthMeters(player.y),t);
    c.save();
    for(const d of target?[...route.deposits,target]:route.deposits){
        const core=d.kind==='core',dist=Math.hypot(d.x-player.x,d.y-player.y);
        if(!core&&(full&&(!swap||d.kind!=='sand')||p.cargo.includes(d.id)))continue;
        if(dist>(core?440:330)||!worldSegmentClear(player,d))continue;
        c.save();c.translate(d.x,d.y);
        const r=(core?48:29)+Math.sin(t*3+d.id)*3;
        const g=c.createRadialGradient(0,0,0,0,0,r);
        g.addColorStop(0,core?(blue?'rgba(100,180,255,.7)':'rgba(255,188,67,.7)'):d.kind==='ore'?'rgba(68,251,221,.44)':'rgba(249,179,73,.5)');
        g.addColorStop(1,'rgba(114,218,186,0)');c.fillStyle=g;c.fillRect(-r,-r,r*2,r*2);
        for(let i=0;i<4;i++){
            const f=(t*.52+i*.25)%1;
            c.fillStyle='rgba(248,251,203,'+(.7*(1-f))+')';
            c.fillRect(Math.sin(i*24+t)*13,-28*f,1.6,1.6);
        }
        if(core)beacon(c,t,blue);else gem(c,d.kind==='sand');
        c.restore();
    }
    if((target||p.sample)&&w.headWet&&!state.wheel.open&&!state.interaction.task){
        const point=guidePoint(w,target||route.cores[0],p.sample),a=Math.atan2(point.y-player.y,point.x-player.x);
        const r=64/zoom;
        c.save();c.translate(player.x,player.y);c.rotate(a);
        c.strokeStyle=warning?'#ff9578':blue?'#8adaff':'#ffd180';c.lineWidth=1.4/zoom;
        c.beginPath();c.arc(0,0,r,-.31,.31);c.stroke();
        c.translate(r+Math.sin(t*4)*2,0);c.scale(1/zoom,1/zoom);
        polygon(c,warning?'#ff9578':blue?'#aff0ff':'#ffe09c',[10,0,1,-5,3,0,1,5]);
        c.restore();
    }
    c.restore();
}
