// 老唐共用二维骨架：+X朝头，+Y朝腹；所有关节先在局部求解再整体翻面。
export type LTPoint = { x:number; y:number };
export const ltClamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n));
export const ltMix=(a:number,b:number,t:number)=>a+(b-a)*t;
export const ltPoint=(x:number,y:number):LTPoint=>({x,y});
export const ltBlend=(a:LTPoint,b:LTPoint,t:number)=>ltPoint(ltMix(a.x,b.x,t),ltMix(a.y,b.y,t));
export const ltLimb=(a:LTPoint,length:number,angle:number)=>ltPoint(a.x+Math.cos(angle)*length,a.y+Math.sin(angle)*length);
export function solveArm(shoulder:LTPoint,hand:LTPoint,bend=1) {
    const dx=hand.x-shoulder.x,dy=hand.y-shoulder.y,len=Math.hypot(dx,dy)||1;
    const d=Math.min(48,len),a=Math.atan2(dy,dx),offset=Math.acos(ltClamp(d/50,-1,1));
    return {elbow:ltLimb(shoulder,25,a+offset*bend),hand:ltLimb(shoulder,d,a)};
}
export function sampleLaotangPose(time:number,effort:number,land:number,walkPhase:number,walking:number,resting=false):any {
    const e=ltClamp(effort),p=time*2.7,bob=Math.sin(time*.73)*.7*(1-land);
    const pose:any={hip:ltPoint(-24,4+bob),chest:ltPoint(15,-5+bob),neck:ltPoint(32,-5+bob),head:ltPoint(46,-7+bob),
        breath:.5+.5*Math.sin(time*.82),effort:e,reach:0,grip:0,turn:0,turnWidth:1,phase:p,action:land>.5?'walk':e>.1?'swim':'idle'};
    for(const side of ['far','near']) {
        const near=side==='near',phase=p+(near?0:Math.PI),stride=walkPhase*Math.PI*2+(near?0:Math.PI);
        // 股骨先摆，小腿始终沿同一屈膝方向跟随。踝关节保留脚背和脚跟的折角。
        const hipAngle=ltMix(Math.PI-.08-Math.sin(phase)*(.06+e*.23),Math.PI+Math.sin(stride)*walking*.34,land);
        const flex=ltMix(.13+e*(.09+.08*Math.cos(phase)),.10+Math.max(0,Math.cos(stride))*walking*.55,land);
        const origin=ltPoint(pose.hip.x+(near?-1:0),pose.hip.y+(near?3.8:-2.6));
        const knee=ltLimb(origin,30,hipAngle),ankle=ltLimb(knee,ltMix(29,26.3,land),hipAngle+flex);
        const footAngle=ltMix(2.3+Math.cos(phase-.4)*e*.13,Math.PI/2,land);
        pose[side+'Knee']=knee;pose[side+'Ankle']=ankle;pose[side+'FootAngle']=footAngle;pose[side+'Toe']=ltLimb(ankle,14,footAngle);
    }
    pose.nearElbow=ltPoint(29,19+bob+Math.sin(time)*1.2);pose.nearHand=ltPoint(52,10+bob);
    pose.farElbow=ltPoint(-5,-24+bob);pose.farHand=ltPoint(-24,-7+bob);
    if(land>0) {
        const swing=Math.sin(walkPhase*Math.PI*2)*walking;
        pose.nearElbow=ltBlend(pose.nearElbow,ltPoint(-4,14+swing*5),land);
        pose.nearHand=ltBlend(pose.nearHand,ltPoint(-23,17+swing*9),land);
        pose.farElbow=ltBlend(pose.farElbow,ltPoint(-5,-8-swing*5),land);
        pose.farHand=ltBlend(pose.farHand,ltPoint(-25,-5-swing*9),land);
        // 略含胸，抬眼看路；保留试探着行动的老唐。
        pose.chest.y+=land*4;pose.neck.y+=land*7;pose.head.y+=land*10;
    }
    if(resting) {
        pose.action='rest';
        for(const side of ['near','far']) {
            const near=side==='near',origin=ltPoint(pose.hip.x+(near?-1:0),pose.hip.y+(near?3.8:-2.6));
            pose[side+'Knee']=ltLimb(origin,30,Math.PI+.19);
            pose[side+'Ankle']=ltLimb(pose[side+'Knee'],26.3,Math.PI+.35);
            pose[side+'FootAngle']=1.9;pose[side+'Toe']=ltLimb(pose[side+'Ankle'],14,1.9);
        }
        pose.nearHand=ltPoint(-12,13);pose.nearElbow=ltPoint(6,19);pose.farHand=ltPoint(-17,-6);pose.farElbow=ltPoint(4,-13);
        pose.headTurn=.15;
    }
    return pose;
}
