import { player,state } from '../core/state';
import { CONFIG } from '../core/config';
import { getInteractionWorkPose } from '../logic/Interaction';
import { getOxygenInstallPose } from '../logic/OxygenTank';
import { getRescueWorkPose } from '../logic/RescueLink';
import { getRopeContact } from '../logic/Rope';
import { sampleWorkMotion } from './InteractionPose';
import { activeWorld,world,circleCollision,groundAt } from '../world/continuous/Geometry';
import { applyShoreWorkPose,getLaotangAttachments } from './LaotangShorePose';
import { sampleLaotangPose,solveArm,ltPoint,ltLimb,ltBlend,ltClamp,ltMix,LTPoint } from './LaotangPose';

export interface LaotangRig {
    pose:any; x:number;y:number;angle:number;flip:number;scale:number;landBlend:number;time:number;
    torch:{x:number;y:number;angle:number};mouth:LTPoint;vent:LTPoint;hands:{near:LTPoint;far:LTPoint};
    flashlight:{point:LTPoint;angle:number;hand:string};
    work:any; tool:any; carry:any; resting:boolean; attachments:any;
    toWorld:(p:LTPoint)=>LTPoint;toLocal:(p:LTPoint)=>LTPoint;
}
let lastFacing=1;
let resolvingRig:LaotangRig|null=null;
let cachedRig:LaotangRig|null=null,cachedKey='',cachedScope:any=null,cachedTask:any=null;
function bendLeg(pose:any,side:string,hipDelta:number,kneeDelta:number) {
    const origin=ltPoint(pose.hip.x+(side==='near'?-1:0),pose.hip.y+(side==='near'?3.8:-2.6));
    const knee=pose[side+'Knee'],ankle=pose[side+'Ankle'];
    const thighAngle=Math.atan2(knee.y-origin.y,knee.x-origin.x)+hipDelta;
    const calfAngle=Math.atan2(ankle.y-knee.y,ankle.x-knee.x)+hipDelta+kneeDelta;
    pose[side+'Knee']=ltLimb(origin,Math.hypot(knee.x-origin.x,knee.y-origin.y),thighAngle);
    pose[side+'Ankle']=ltLimb(pose[side+'Knee'],Math.hypot(ankle.x-knee.x,ankle.y-knee.y),calfAngle);
    pose[side+'Toe']=ltLimb(pose[side+'Ankle'],14,pose[side+'FootAngle']);
}
/** Read-only pose sampling: drawing or querying lights never advances animation/cloth. */
function basePlayerRig():LaotangRig {
    const w=activeWorld()?world():null,land=ltClamp(w?.landBlend||0),time=(player.animTime||0)*.32;
    const cos=Math.cos(player.angle);let flip=land>.65?(w?.facing||1):(Math.abs(cos)>.12?(cos<0?-1:1):lastFacing);
    const tilt=Math.atan2(Math.sin(player.angle),Math.max(.10,Math.abs(cos)))*flip;
    let angle=ltMix(ltClamp(tilt,-1.35,1.35),-flip*Math.PI/2,land);
    const driveEffort=CONFIG.driveMode==='semiAuto'?state.semiAutoDrive.effort:
      CONFIG.driveMode==='manual'?Math.max(state.manualDrive.leftKickStrength,state.manualDrive.rightKickStrength):ltClamp(Math.hypot(player.vx,player.vy)/3.5);
    const approaching=state.interaction.task?.phase==='approach'||getRescueWorkPose()?.phase==='approach';
    const effort=approaching?Math.max(.32,driveEffort):driveEffort;
    const pose=sampleLaotangPose(time,effort,land,w?.walkPhase||0,ltClamp(Math.abs(player.vx)/3.3),!!w?.resting);
    if(w?.resting){flip=-1;angle=.45;}
    const rig:any={pose,x:player.x-(w?.resting?28:0),y:player.y+(w?.resting?2:0),angle,flip,scale:.5,landBlend:land,time,work:null,tool:null,carry:null,resting:!!w?.resting};
    const c=Math.cos(angle),s=Math.sin(angle),scale=rig.scale;
    rig.toWorld=(p:LTPoint)=>({x:rig.x+(p.x*flip*c-p.y*s)*scale,y:rig.y+(p.x*flip*s+p.y*c)*scale});
    rig.toLocal=(p:LTPoint)=>{const dx=(p.x-rig.x)/scale,dy=(p.y-rig.y)/scale;return {x:(dx*c+dy*s)*flip,y:-dx*s+dy*c};};
    return rig;
}
export function getPlayerWaist(){const rig=resolvingRig||getPlayerRig();return rig.toWorld(getLaotangAttachments(rig.pose,rig.landBlend,0,rig.time).coil);}
export function getPlayerRig():LaotangRig {
    if(resolvingRig)return resolvingRig;
    const rig:any=basePlayerRig(),pose=rig.pose;resolvingRig=rig;
    try {
    const w=activeWorld()?world():null,task=state.interaction.task,contact=getRopeContact(player);
    const ra=player.regulatorAnim,ca=player.carryItemAnim,wa=player.welcomeArmsAnim,fb=state.fishBump,m:any=state.mazeRescue;
    const rescue=getRescueWorkPose(),oxygen=getOxygenInstallPose();
    let work=getInteractionWorkPose();
    if(!work&&rescue?.phase==='perform') {
        const dx=rescue.x-player.x,dy=rescue.y-player.y,c=Math.cos(player.angle),s=Math.sin(player.angle);
        const q=rescue.progress;
        work={kind:rescue.kind,progress:rescue.kind==='stun'?(q<.65?q*.60/.65:.60+(q-.65)*.40/.35):q,
            x:dx*c+dy*s,y:-dx*s+dy*c,self:false,applied:rescue.applied};
    }
    // 同一逻辑状态的光照、鱼、呼吸和绘制共用一次解骨架；缓存键包含所有动画/接触输入。
    const key=[state.screen,CONFIG.driveMode,player.x,player.y,player.angle,player.vx,player.vy,player.animTime,lastFacing,
        w?.landBlend,w?.walkPhase,w?.facing,w?.resting,w?.grounded,w?.surfaceY,state.semiAutoDrive.effort,
        state.manualDrive.leftKickStrength,state.manualDrive.rightKickStrength,ra?.active,ra?.timer,ra?.duration,
        ca?.active,ca?.timer,ca?.duration,ca?.fromX,ca?.fromY,ca?.itemKind,wa?.active,wa?.timer,wa?.duration,
        fb?.timer,fb?.strength,m?.npcRescueHolding,m?.npcStunned,m?.npcRescueHoldStart,
        oxygen?.id,oxygen?.phase,oxygen?.progress,oxygen?.recovery,oxygen?.point.x,oxygen?.point.y,contact?.kind,contact?.phase,contact?.strength,contact?.pull,work?.kind,work?.progress,work?.x,work?.y,work?.applied].join('|');
    if(cachedRig&&cachedKey===key&&cachedScope===(w||m)&&cachedTask===task){resolvingRig=null;return cachedRig;}
    const {landBlend:land,angle,flip}=rig;
    if(w?.grounded&&land>.7&&!w.resting) {
        // 支撑脚贴岸坡，摆动脚抬起；回解膝盖而非拉长小腿。
        for(const side of ['near','far']) {
            const phase=w.walkPhase*Math.PI*2+(side==='near'?0:Math.PI),walking=ltClamp(Math.abs(player.vx)/3.3);
            const foot=rig.toWorld(pose[side+'Ankle']),ground=groundAt(foot.x);
            if(!Number.isFinite(ground))continue;
            const lift=Math.max(0,Math.sin(phase))*walking*5;
            const target=rig.toLocal({x:foot.x,y:ground-3.25-lift});
            const origin=ltPoint(pose.hip.x+(side==='near'?-1:0),pose.hip.y+(side==='near'?3.8:-2.6));
            const dx=target.x-origin.x,dy=target.y-origin.y,d=Math.min(56.2,Math.hypot(dx,dy)),a=Math.atan2(dy,dx);
            const kneeOffset=Math.acos(ltClamp((30*30+d*d-26.3*26.3)/(60*Math.max(1,d)),-1,1));
            pose[side+'Knee']=ltLimb(origin,30,a-kneeOffset);pose[side+'Ankle']=ltLimb(origin,d,a);
            pose[side+'Toe']=ltLimb(pose[side+'Ankle'],14,pose[side+'FootAngle']);
        }
    }
    if(contact?.kind==='snag') {
        const amount=ltClamp(contact.strength*.72+contact.pull*.4),beat=Math.sin(contact.phase*.46);
        pose.chest.x-=amount*(2+beat*2);pose.head.x-=amount*3;bendLeg(pose,'near',-.12*amount,.22*amount);bendLeg(pose,'far',.10*amount,.12*amount);
        pose.nearElbow.y+=amount*7;pose.farHand=ltPoint(-12,-16+beat*3);pose.action='ropeStruggle';
    }
    if(w&&land<.35) {
        // 身体仍用原有碰撞体；表现层靠壁时缩颈、屈腿，避免新增的侧面轮廓插进石头。
        const headStart={...pose.head},neckStart={...pose.neck};
        for(let tuck=0;tuck<=18;tuck+=2) {
            pose.head.x=headStart.x-tuck;pose.neck.x=neckStart.x-tuck*.7;
            const h=rig.toWorld(pose.head);if(!circleCollision(h.x,h.y,5.5))break;
        }
        for(const side of ['near','far']) {
            const a=rig.toWorld(pose[side+'Ankle']),k=rig.toWorld(pose[side+'Knee']);
            if(!circleCollision(a.x,a.y,3)&&!circleCollision(k.x,k.y,4))continue;
            const origin=ltPoint(pose.hip.x+(side==='near'?-1:0),pose.hip.y+(side==='near'?3.8:-2.6));
            for(const bend of [.3,.55,.8,1.05]) {
                const knee=ltLimb(origin,30,Math.PI-bend*.6),ankle=ltLimb(knee,29,Math.PI+bend);
                const aw=rig.toWorld(ankle),kw=rig.toWorld(knee);
                if(!circleCollision(aw.x,aw.y,3)&&!circleCollision(kw.x,kw.y,4)) {
                    pose[side+'Knee']=knee;pose[side+'Ankle']=ankle;pose[side+'FootAngle']=Math.PI+bend-.9;
                    pose[side+'Toe']=ltLimb(ankle,14,pose[side+'FootAngle']);break;
                }
            }
        }
    }
    const localFromOld=(p:LTPoint)=>rig.toLocal({x:player.x+p.x*Math.cos(player.angle)-p.y*Math.sin(player.angle),y:player.y+p.x*Math.sin(player.angle)+p.y*Math.cos(player.angle)});
    const putHand=(side:string,target:LTPoint)=>{const shoulder=ltPoint(pose.chest.x+(side==='near'?-1:1),pose.chest.y+(side==='near'?2.5:-5));const solved=solveArm(shoulder,target,side==='near'?1:-1);pose[side+'Elbow']=solved.elbow;pose[side+'Hand']=solved.hand;};
    if(work) {
        const m=sampleWorkMotion(work),target=localFromOld({x:work.x,y:work.y}),near=localFromOld(m.right),far=localFromOld(m.left);
        if(!work.self)applyShoreWorkPose(pose,target,land,work.progress);
        // 腰侧的自结先俯肩；远处目标只伸到自然臂长，玩法接近阶段负责走到作业距离。
        pose.chest.x+=ltClamp((near.x-pose.chest.x)-40,-5,13)*.55;pose.neck.x+=m.lean;pose.head.x+=m.lean;
        putHand('near',near);putHand('far',far);pose.action=work.kind;pose.reach=1;
        const localAngle=Math.atan2(Math.sin(player.angle+m.toolAngle-angle),Math.cos(player.angle+m.toolAngle-angle)*flip);
        rig.work={...work,phase:m.phase,target:rig.toWorld(target),thread:m.thread.map((point,index)=>index===m.thread.length-1?pose.nearHand:work.kind==='tie'&&index===0?pose.farHand:localFromOld(point))};
        rig.tool={kind:m.tool,point:pose.nearHand,angle:localAngle,open:m.toolOpen,target};
    }
    const regulator=player.regulatorAnim;
    if(!work&&regulator?.active) {
        const q=ltClamp(regulator.timer/regulator.duration),reach=Math.sin(q*Math.PI);
        pose.regulator=ltBlend(ltPoint(pose.head.x+10,pose.head.y+7),ltPoint(pose.chest.x+18,pose.chest.y+28),reach);
        putHand('far',pose.regulator);pose.action='regulator';
    }
    const pickup=player.carryItemAnim;
    if(!work&&!regulator?.active&&pickup?.active) {
        const q=ltClamp(pickup.timer/pickup.duration),source=rig.toLocal({x:pickup.fromX,y:pickup.fromY});
        // 先向物件伸手，再弯肘收到腰侧。物件始终随握点，没有隔空吸附。
        if(land>.6)applyShoreWorkPose(pose,source,land,Math.min(1,q/.8));
        const hand=q<.27?ltBlend(ltPoint(38,10),source,q/.27):ltBlend(source,ltPoint(-14,14),ltClamp((q-.27)/.65));
        putHand('far',hand);rig.carry={kind:pickup.itemKind,point:pose.farHand,progress:q};pose.action='pickup';
    }
    if(!work&&!regulator?.active&&!pickup?.active&&oxygen) {
        const source=rig.toLocal(oxygen.point),q=oxygen.phase==='install'?oxygen.progress:1,recovery=oxygen.recovery||0;
        if(land>.6)applyShoreWorkPose(pose,source,land,Math.max(.02,q));
        const held=oxygen.phase==='recover'?ltBlend(source,ltPoint(pose.hip.x+10,pose.hip.y+7),ltClamp(recovery/.8)):source;
        const reach=ltClamp(q/.22);
        putHand('near',ltBlend(pose.nearHand,held,reach));
        putHand('far',ltBlend(pose.farHand,ltPoint(held.x+9,held.y-5),reach));
        pose.action='installTank';pose.reach=1;
        if(oxygen.phase==='recover')rig.tool={kind:'tank',source:'pickup',point:pose.nearHand,angle:recovery*.5,alpha:1-ltClamp((recovery-.75)/.25)};
    }
    if(!work&&!regulator?.active&&!pickup?.active&&!oxygen&&player.welcomeArmsAnim?.active) {
        const q=ltClamp(player.welcomeArmsAnim.timer/player.welcomeArmsAnim.duration),reach=Math.sin(q*Math.PI);
        putHand('far',ltBlend(pose.farHand,ltPoint(55,-18),reach));putHand('near',ltBlend(pose.nearHand,ltPoint(58,20),reach));pose.action='installTank';
    }
    const bump:any=state.fishBump;
    if(!work&&bump?.timer>0) {const amount=Math.min(1,bump.strength||.5);pose.head.x-=amount*3;bendLeg(pose,'near',-.18*amount,.3*amount);bendLeg(pose,'far',.13*amount,.15*amount);pose.action='impact';}
    // 工作时灯扣在腕带旁的胸带，双手可以打结/剪绳；其余时间近手持灯。
    rig.attachments=getLaotangAttachments(pose,land,0,rig.time);
    const stowed=!!work||pose.action==='installTank'||rig.tool?.kind==='tank';
    let torchPoint=stowed?rig.attachments.stowedLight:pose.nearHand;
    const desired=land>.6?Math.PI/2:Math.atan2(Math.sin(player.angle-angle),Math.cos(player.angle-angle)*flip);
    const torchAngle=desired;
    if(w&&land<.5&&!stowed) {
        const start=rig.toWorld(ltPoint(pose.chest.x,pose.chest.y));
        const candidate=rig.toWorld(ltLimb(torchPoint,8,torchAngle));
        for(let i=1;i<=12;i++) {const t=i/12,p=ltBlend(start,candidate,t);if(circleCollision(p.x,p.y,1.5)) {
            const safe=ltBlend(start,candidate,Math.max(0,(i-2)/12));torchPoint=ltLimb(rig.toLocal(safe),-8,torchAngle);putHand('near',torchPoint);torchPoint=pose.nearHand;break;
        }}
    }
    rig.flashlight={point:torchPoint,angle:torchAngle,hand:stowed?'stowed':'near'};
    const lens=rig.toWorld(ltLimb(torchPoint,8,torchAngle)),direction=rig.toWorld(ltLimb(torchPoint,9,torchAngle));
    rig.torch={...lens,angle:Math.atan2(direction.y-lens.y,direction.x-lens.x)};
    // 头部在岸上局部转90°抬头；镜头、口部和装备出口与绘制共用变换。
    const headTurn=pose.headTurn ?? land*Math.PI/2,mouthLocal=ltPoint(pose.head.x+Math.cos(headTurn)*10.5-Math.sin(headTurn)*7.5,pose.head.y+Math.sin(headTurn)*10.5+Math.cos(headTurn)*7.5);
    rig.mouth=rig.toWorld(mouthLocal);rig.vent=rig.toWorld(rig.attachments.vent);
    rig.hands={near:rig.toWorld(pose.nearHand),far:rig.toWorld(pose.farHand)};
    cachedRig=rig;cachedKey=key;cachedScope=w||m;cachedTask=task;
    return rig;
    } finally { resolvingRig=null; }
}
export function getPlayerTorch(){return getPlayerRig().torch;}
export function getPlayerMouth(){return getPlayerRig().mouth;}
export function rememberPlayerFacing(){const c=Math.cos(player.angle);if(Math.abs(c)>.12)lastFacing=c<0?-1:1;}
