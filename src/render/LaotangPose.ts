// 老唐共用二维骨架：+X朝头，+Y朝腹；所有关节先在局部求解再整体翻面。
export type LTPoint = { x:number; y:number };
export const ltClamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n));
export const ltMix=(a:number,b:number,t:number)=>a+(b-a)*t;
export const ltPoint=(x:number,y:number):LTPoint=>({x,y});
export const ltBlend=(a:LTPoint,b:LTPoint,t:number)=>ltPoint(ltMix(a.x,b.x,t),ltMix(a.y,b.y,t));
export const ltLimb=(a:LTPoint,length:number,angle:number)=>ltPoint(a.x+Math.cos(angle)*length,a.y+Math.sin(angle)*length);
/** 呼吸管、气泡和水面判定共用同一个口部锚点。 */
export function ltMouth(pose:any,land:number):LTPoint {
    const angle=pose.headTurn ?? land*Math.PI/2,c=Math.cos(angle),s=Math.sin(angle);
    return ltPoint(pose.head.x+c*10.5-s*7.5,pose.head.y+s*10.5+c*7.5);
}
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
        // 岸上前后错开半步。迈步时摆动脚从后向前，手臂与同侧腿反相。
        const stance=near ? .19 : -.28;
        const hipAngle=ltMix(Math.PI-.08-Math.sin(phase)*(.06+e*.23),Math.PI+ltMix(stance,Math.cos(stride)*.36-.10,walking),land);
        const flex=ltMix(.13+e*(.09+.08*Math.cos(phase)),.10+Math.max(0,Math.sin(stride))*walking*.5,land);
        const origin=ltPoint(pose.hip.x+(near?-1:0),pose.hip.y+(near?3.8:-2.6));
        const knee=ltLimb(origin,30,hipAngle),ankle=ltLimb(knee,ltMix(29,26.3,land),hipAngle+flex);
        const footAngle=ltMix(2.3+Math.cos(phase-.4)*e*.13,Math.PI/2,land);
        pose[side+'Knee']=knee;pose[side+'Ankle']=ankle;pose[side+'FootAngle']=footAngle;pose[side+'Toe']=ltLimb(ankle,14,footAngle);
    }
    pose.nearElbow=ltPoint(29,18+bob+Math.sin(time)*1.2);pose.nearHand=ltPoint(53,13+bob);
    pose.farElbow=ltPoint(-7,-4+bob);pose.farHand=ltPoint(-30,3+bob+Math.sin(p)*e*3);
    if(land>0) {
        const swing=Math.cos(walkPhase*Math.PI*2)*walking;
        const lift=(pose.breath-.5)*(1-walking);
        // 肩胛收回、胸口提起，脖颈在胯部正上方。站定时仍有轻微呼吸。
        pose.chest.x+=land*lift;
        pose.chest.y+=land*(6+lift);
        pose.neck.y+=land*8;
        pose.head.y+=land*12;
        pose.head.x+=land*(lift*.6-2);
        pose.nearHand=ltBlend(pose.nearHand,ltPoint(-21+lift,19+swing*15-walking*8),land);
        pose.farElbow=ltBlend(pose.farElbow,ltPoint(-6,8-swing*7),land);
        pose.farHand=ltBlend(pose.farHand,ltPoint(-28,14-swing*15),land);
        // 持灯手从身侧摆到前方时，手腕在肩膀正下方经过，肘部保持臂长。
        const shoulder=ltPoint(pose.chest.x-1,pose.chest.y+2.5);
        pose.nearElbow=solveArm(shoulder,pose.nearHand).elbow;
    }
    if(resting) {
        pose.action='rest';
        for(const side of ['near','far']) {
            const near=side==='near',origin=ltPoint(pose.hip.x+(near?-1:0),pose.hip.y+(near?3.8:-2.6));
            pose[side+'Knee']=ltLimb(origin,30,Math.PI-(near ? .64 : .48));
            pose[side+'Ankle']=ltLimb(pose[side+'Knee'],26.3,Math.PI-(near ? .07 : .27));
            pose[side+'FootAngle']=near ? 1.83 : 1.7;
            pose[side+'Toe']=ltLimb(pose[side+'Ankle'],14,pose[side+'FootAngle']);
        }
        pose.nearHand=ltPoint(-21,13);pose.nearElbow=ltPoint(-7,-7);
        pose.farHand=ltPoint(-19,16);pose.farElbow=ltPoint(-9,0);
        pose.headTurn=1.68;
    }
    return pose;
}
