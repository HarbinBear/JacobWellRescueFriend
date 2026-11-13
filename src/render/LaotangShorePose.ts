// 岸上作业姿势：局部 +X 向头、+Y 向前；纯骨架修正，不读世界或动画时钟。
type ShorePoint = { x: number; y: number };
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const point = (x: number, y: number): ShorePoint => ({ x, y });
const distance = (a: ShorePoint, b: ShorePoint) => Math.hypot(a.x - b.x, a.y - b.y);
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const hipFor = (hip: ShorePoint, side: string) => point(hip.x + (side === 'near' ? -1 : 0), hip.y + (side === 'near' ? 3.8 : -2.6));
const shoulderFor = (chest: ShorePoint, side: string) => point(chest.x + (side === 'near' ? -1 : 1), chest.y + (side === 'near' ? 2.5 : -5));
const rotateFrom = (p: ShorePoint, origin: ShorePoint, destination: ShorePoint, angle: number) => {
    const x = p.x - origin.x, y = p.y - origin.y, c = Math.cos(angle), s = Math.sin(angle);
    return point(destination.x + x * c - y * s, destination.y + x * s + y * c);
};

/** 绘制和装备世界锚点共用同一躯干转角；不会改写传入姿态。 */
export function getLaotangBodyFrame(pose: any, landBlend = 0, bcdInflation = 0, time = 0) {
    const h = pose.hip, c = pose.chest;
    const reference = Math.atan2(-9 + clamp(landBlend) * 4, 39);
    const angle = Math.atan2(c.y - h.y, c.x - h.x) - reference;
    const offsetAt = (p: ShorePoint, x: number, y: number) => point(p.x + x * Math.cos(angle) - y * Math.sin(angle), p.y + x * Math.sin(angle) + y * Math.cos(angle));
    return { angle, coil: offsetAt(h, -3, 10), vent: offsetAt(c, -3, -15 - clamp(bcdInflation) * 5),
        tape: offsetAt(c, -8, 13 + Math.sin(time * 1.9) * .5), tapeAngle: angle + .1 + Math.sin(time * 1.9) * .04,
        stowedLight: offsetAt(c, 6, 8) };
}

export const getLaotangAttachments = getLaotangBodyFrame;

/**
 * 保留两只脚的位置，挪髋、屈膝、弯腰后把肩送近作业点。
 * 返回完整工作姿势下仍超出 40 local 单位的距离（世界距离乘 0.5）。
 * 这是目标中心的可达性；手绕绳圈的最终端点仍须调用方用手臂 IK 约束。
 * 开始时渐入，最后保持接触。退出工作后的回身应由调用方的动作过渡处理。
 */
export function applyShoreWorkPose(pose: any, targetLocal: ShorePoint, landBlend: number, progress: number): number {
    if (!pose || !targetLocal || !Number.isFinite(targetLocal.x + targetLocal.y) || landBlend <= .6) return 0;
    const hip = pose.hip, chest = pose.chest;
    const trunkLength = distance(hip, chest), baseAngle = Math.atan2(chest.y - hip.y, chest.x - hip.x);
    if (trunkLength < 1) return 0;
    const sides = ['near', 'far'];
    const legs = sides.map(side => ({
        side, ankle: point(pose[side + 'Ankle'].x, pose[side + 'Ankle'].y),
        upper: distance(hipFor(hip, side), pose[side + 'Knee']),
        lower: distance(pose[side + 'Knee'], pose[side + 'Ankle'])
    }));
    const maxShoulderDistance = (c: ShorePoint) => Math.max(distance(shoulderFor(c, 'near'), targetLocal), distance(shoulderFor(c, 'far'), targetLocal));
    let bestHip = point(hip.x, hip.y), bestAngle = baseAngle, bestDistance = maxShoulderDistance(chest);
    let bestScore = Math.pow(Math.max(0, bestDistance - 31), 2) * 12;
    // 小范围求解骨架的可达姿势；脚不移动、腿不拉长，深蹲也保留小腿轮廓。
    for (let sink = 0; sink <= 38; sink += 2) {
        for (let advance = -16; advance <= 16; advance += 4) {
            const candidate = point(hip.x - sink, hip.y + advance);
            let valid = true;
            for (const leg of legs) {
                const d = distance(hipFor(candidate, leg.side), leg.ankle);
                if (d > leg.upper + leg.lower - .05 || d < Math.max(24, Math.abs(leg.upper - leg.lower) + .1)) valid = false;
            }
            if (!valid) continue;
            const aim = Math.atan2(targetLocal.y - candidate.y, targetLocal.x - candidate.x);
            const angle = clamp(aim, -.35, 1.45);
            const candidateChest = point(candidate.x + Math.cos(angle) * trunkLength, candidate.y + Math.sin(angle) * trunkLength);
            const reach = maxShoulderDistance(candidateChest), deficit = Math.max(0, reach - 31);
            const score = deficit * deficit * 12 + sink * sink * .035 + advance * advance * .07 + Math.pow(angle - baseAngle, 2) * 18;
            if (score < bestScore) { bestScore = score; bestHip = candidate; bestAngle = angle; bestDistance = reach; }
        }
    }
    const weight = ease((landBlend - .6) / .35) * ease(progress / .16);
    const solvedHip = point(hip.x + (bestHip.x - hip.x) * weight, hip.y + (bestHip.y - hip.y) * weight);
    const rotation = (bestAngle - baseAngle) * weight;
    // 一个刚性躯干变换同时移动胸、颈和头，不独立拉长脖子或工装上身。
    pose.chest = rotateFrom(pose.chest, hip, solvedHip, rotation);
    pose.neck = rotateFrom(pose.neck, hip, solvedHip, rotation);
    pose.head = rotateFrom(pose.head, hip, solvedHip, rotation);
    pose.hip = solvedHip;
    for (const leg of legs) {
        const origin = hipFor(solvedHip, leg.side), dx = leg.ankle.x - origin.x, dy = leg.ankle.y - origin.y;
        const d = Math.max(.001, Math.hypot(dx, dy)), angle = Math.atan2(dy, dx);
        const bend = Math.acos(clamp((leg.upper * leg.upper + d * d - leg.lower * leg.lower) / (2 * leg.upper * d), -1, 1));
        pose[leg.side + 'Knee'] = point(origin.x + Math.cos(angle - bend) * leg.upper, origin.y + Math.sin(angle - bend) * leg.upper);
        pose[leg.side + 'Ankle'] = leg.ankle;
        const footAngle = pose[leg.side + 'FootAngle'];
        pose[leg.side + 'Toe'] = point(leg.ankle.x + Math.cos(footAngle) * 14, leg.ankle.y + Math.sin(footAngle) * 14);
    }
    return Math.max(0, bestDistance - 40);
}
