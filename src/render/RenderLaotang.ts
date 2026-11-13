import { drawLaotangArt } from './LaotangArt';
import { getPlayerRig,rememberPlayerFacing } from './LaotangPlayer';
import { createTowels,updateTowels,drawTowels } from './LaotangTowel';
import { sampleLaotangPose,ltPoint,ltClamp } from './LaotangPose';
import { getBCDInflationRatio,isBCDVenting } from '../logic/BCDSystem';
import { drawRelicIconAt } from './RenderRelic';
import { drawTapeDeck } from './TapeDeckVisual';
import { state,player } from '../core/state';
import { world,activeWorld } from '../world/continuous/Geometry';
const towels=createTowels();
let lastClock:number|null=null,lastScope:any=null,lastX=0,lastY=0;
/** Called by the simulation loop, never by draw/light queries. */
export function updateLaotangPresentation() {
    rememberPlayerFacing();
    const w=activeWorld()?world():null,scope=w||state.screen,clock=w?w.elapsed:(player.animTime||0)/3;
    const rig=getPlayerRig();
    const teleported=Math.hypot(player.x-lastX,player.y-lastY)>120;
    if(scope!==lastScope||lastClock===null||clock<lastClock||teleported) {Object.assign(towels,createTowels());lastClock=clock;}
    const dt=Math.min(.05,Math.max(0,clock-lastClock));
    updateTowels(towels,dt,{scale:rig.scale,anchors:[rig.toWorld(ltPoint(rig.pose.neck.x-2,rig.pose.neck.y-7)),rig.toWorld(ltPoint(rig.pose.neck.x,rig.pose.neck.y-3))],velocity:{x:player.vx*60,y:player.vy*60},current:true});
    lastClock=clock;lastScope=scope;lastX=player.x;lastY=player.y;
}
export function getPlayerTowelSnapshot(){return towels;}
function drawTool(ctx:CanvasRenderingContext2D,tool:any) {
    if(!tool||tool.kind==='rope')return;
    ctx.save();ctx.globalAlpha*=tool.alpha??1;ctx.translate(tool.point.x,tool.point.y);ctx.rotate(tool.angle);ctx.lineCap='round';ctx.lineJoin='round';
    if(tool.kind==='tank') {
        // 瓶底向前击中目标，短阀门留在握持端。
        const g=ctx.createLinearGradient(0,-8,0,8);g.addColorStop(0,'#c4d0c6');g.addColorStop(.4,'#8eaaa9');g.addColorStop(1,'#46656d');
        ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(-16,-7);ctx.lineTo(14,-7);ctx.quadraticCurveTo(20,-6,20,0);ctx.quadraticCurveTo(20,6,14,7);ctx.lineTo(-16,7);ctx.quadraticCurveTo(-21,7,-21,0);ctx.quadraticCurveTo(-21,-7,-16,-7);ctx.fill();
        ctx.fillStyle='#37515a';ctx.fillRect(-25,-3,7,6);ctx.fillRect(-15,-7.5,3,15);ctx.fillRect(9,-7.5,2,15);
    } else {
        for(const sign of [-1,1]) {ctx.save();ctx.rotate(sign*(.07+tool.open*.42));ctx.strokeStyle='#b5c4ba';ctx.lineWidth=2.6;ctx.beginPath();ctx.moveTo(-5,0);ctx.lineTo(13,sign*1.1);ctx.stroke();ctx.strokeStyle='#bf9a67';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(-10,sign*3,5,3,0,0,Math.PI*2);ctx.stroke();ctx.restore();}
        ctx.fillStyle='#d5d7c2';ctx.beginPath();ctx.arc(0,0,1.7,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
}
export function drawLaotangPlayer(ctx:CanvasRenderingContext2D,motion:any={}) {
    const rig=getPlayerRig(),w=activeWorld()?world():null,p=rig.pose;
    ctx.save();ctx.globalAlpha*=1-rig.landBlend;drawTowels(ctx,towels);ctx.restore();
    ctx.save();ctx.translate(rig.x,rig.y);ctx.rotate(rig.angle);ctx.scale(rig.scale*rig.flip,rig.scale);
    const count=rig.resting?0:motion.tankCount??(w?w.airTanks.length:1);
    drawLaotangArt(ctx,p,{time:rig.time,landBlend:rig.landBlend,tankCount:Math.max(0,count-(rig.tool?.kind==='tank'&&rig.tool?.source!=='pickup'?1:0)),bcdInflation:getBCDInflationRatio(),bcdVenting:isBCDVenting(),flashlight:rig.flashlight,flashlightOn:state.flashlightOn});
    if(rig.work?.thread?.length>1) {ctx.beginPath();rig.work.thread.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.strokeStyle='#c2b582';ctx.lineWidth=1.4;ctx.stroke();}
    drawTool(ctx,rig.tool);
    if(rig.carry&&rig.carry.progress>.16&&rig.carry.progress<.91) {ctx.save();ctx.translate(rig.carry.point.x,rig.carry.point.y);drawRelicIconAt(ctx,rig.carry.kind,0,0,11);ctx.restore();}
    if(motion.tapeVisual){const a=rig.attachments;ctx.save();ctx.translate(a.tape.x,a.tape.y);ctx.rotate(a.tapeAngle);drawTapeDeck(ctx,0,0,10,motion.tapeVisual,true);ctx.restore();}
    ctx.restore();
}
/** 家中使用相同骨架、布鞋与毛巾，坐标以脚底为锚。 */
export function drawLaotangHome(ctx:CanvasRenderingContext2D,x:number,y:number,time:number,walking:boolean,facing:number) {
    const pose=sampleLaotangPose(time,0,1,time*.24,walking?1:0),scale=.43;
    ctx.save();ctx.translate(x,y-43*(scale/.5));ctx.rotate(-facing*Math.PI/2);ctx.scale(scale*facing,scale);
    drawLaotangArt(ctx,pose,{time,landBlend:1,tankCount:0,flashlightOn:false});ctx.restore();
}
