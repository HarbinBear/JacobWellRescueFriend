// 老唐二维水下动作研究。所有尺寸都是角色局部坐标；+X 是头部，-Y 是背部。
// 位移与造型分开：固定镜头可只使用 getPose，交互模式再读取 state.x / state.y。
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (lo, hi, x) => {
    const t = clamp((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
};
const approach = (a, b, rate, dt) => mix(a, b, 1 - Math.exp(-rate * dt));
const point = (x, y) => ({ x, y });
const lerpPoint = (a, b, t) => point(mix(a.x, b.x, t), mix(a.y, b.y, t));
const limb = (origin, length, angle) => point(origin.x + Math.cos(angle) * length, origin.y + Math.sin(angle) * length);

export const ACTIONS = [
    { id: 'idle', label: '悬停', description: '轻扫手掌，屈膝悬浮；毛巾慢半拍。', duration: 6 },
    { id: 'swim', label: '起游 · 踢水', description: '先收腿蓄力，再交替踢水；每次推进之间留一口气。', duration: 6.8 },
    { id: 'glide', label: '收腿 · 滑行', description: '一次发力后收小动作，让惯性把身体送出去。', duration: 6 },
    { id: 'turn', label: '回身', description: '先回头、收手屈膝，再扭肩换向、展开。', duration: 6.2 },
    { id: 'ascend', label: '上浮', description: '头肩先抬，髋部随后，脚蹼向下压水。', duration: 5.8 },
    { id: 'descend', label: '下潜', description: '先探头压肩，再收腹提膝，沿斜线下潜。', duration: 5.8 },
    { id: 'brake', label: '制动', description: '手掌展开兜水，屈膝放大阻力，再回到悬停。', duration: 5.8 },
    { id: 'reach', label: '伸手探取', description: '头肩先到，手臂随后伸出；另一只手稳住身体。', duration: 5.6 },
    { id: 'rescue', label: '双手接应', description: '双手前伸扶住练习环，握紧后收肘，带回身边。', duration: 6.4 },
];

const pointKeys = ['hip', 'chest', 'neck', 'head', 'farElbow', 'farHand', 'nearElbow', 'nearHand',
    'farKnee', 'farAnkle', 'farToe', 'nearKnee', 'nearAnkle', 'nearToe'];

export function createMotion() {
    const state = {
        time: 0, x: 0, y: 0, vx: 0, vy: 0, speed: 0, phase: 0,
        mode: 'free', action: 'idle', actionTime: 0, requestedAction: 'free',
        facing: 1, fromFacing: 1, targetFacing: 1, turning: false, turn: 1,
        angle: 0, effort: 0, reach: 0, stroke: 0, brake: 0, boost: false,
        _pose: null, _lastDrive: false, _settle: 0, _vertical: 0,
    };
    state._pose = targetPose(state);
    return state;
}

export function resetMotion(state) {
    Object.assign(state, createMotion());
    return state;
}

function startTurn(state, facing) {
    if (state.turning || facing === state.facing) return;
    state.fromFacing = state.facing;
    state.targetFacing = facing;
    state.turn = 0;
    state.turning = true;
}

function studyInput(state, id, t) {
    const drive = { x: state.facing, y: 0, strength: 0, brake: 0, reach: 0, vertical: 0 };
    switch (id) {
        case 'swim':
            drive.strength = smooth(.3, 1.2, t) * (1 - .5 * smooth(4.7, 6.6, t));
            break;
        case 'glide':
            drive.strength = smooth(.05, .6, t) * (1 - smooth(1.1, 1.9, t));
            break;
        case 'turn': {
            const desired = t < 1.7 || t > 4.6 ? 1 : -1;
            startTurn(state, desired);
            drive.x = desired;
            drive.strength = state.turning ? .15 : .42;
            break;
        }
        case 'ascend':
            drive.vertical = -smooth(.5, 1.9, t) * (1 - smooth(4.3, 5.8, t));
            drive.y = drive.vertical;
            drive.x = state.facing * .56;
            drive.strength = .65 * smooth(.25, 1.1, t);
            break;
        case 'descend':
            drive.vertical = smooth(.5, 1.9, t) * (1 - smooth(4.3, 5.8, t));
            drive.y = drive.vertical;
            drive.x = state.facing * .56;
            drive.strength = .4 * smooth(.25, 1.1, t);
            break;
        case 'brake':
            drive.strength = smooth(.1, .65, t) * (1 - smooth(1.5, 1.8, t));
            drive.brake = smooth(1.65, 2.25, t) * (1 - smooth(3.1, 4.6, t));
            break;
        case 'reach':
            drive.reach = smooth(.65, 2, t) * (1 - smooth(3.65, 5.2, t));
            break;
        case 'rescue':
            drive.reach = smooth(.45, 1.9, t) * (1 - smooth(4.6, 6.1, t));
            break;
    }
    return drive;
}

export function updateMotion(state, dt, input = {}) {
    // A resumed tab must never integrate several seconds of unobserved motion.
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, .05);
    if (!dt) return state;
    state.time += dt;
    const requested = ACTIONS.some(a => a.id === input.action) ? input.action : 'free';
    if (requested !== state.requestedAction) {
        state.requestedAction = requested;
        state.actionTime = 0;
        state.mode = requested === 'free' ? 'free' : 'study';
        // Keep both pose and velocity at transitions; the new motion blends in.
    }
    state.actionTime += dt;
    const spec = ACTIONS.find(a => a.id === requested);
    if (spec) state.actionTime %= spec.duration;
    let drive;
    if (requested !== 'free') {
        state.action = requested;
        drive = studyInput(state, requested, state.actionTime);
    } else {
        let x = clamp(Number(input.x) || 0, -1, 1), y = clamp(Number(input.y) || 0, -1, 1);
        const length = Math.hypot(x, y), driving = length > .08;
        if (length > 1) { x /= length; y /= length; }
        if (Math.abs(x) > .12) startTurn(state, x < 0 ? -1 : 1);
        state._settle = state._lastDrive && !driving ? .55 : Math.max(0, state._settle - dt);
        state._lastDrive = driving;
        drive = { x, y, strength: driving ? Math.min(1, length) : 0, brake: 0, reach: 0, vertical: y };
        state.action = state.turning ? 'turn' : driving ? (y < -.6 ? 'ascend' : y > .6 ? 'descend' : 'swim') : state.speed > 7 ? 'glide' : 'idle';
    }
    state.boost = !!input.boost;
    if (state.turning) {
        state.turn = Math.min(1, state.turn + dt / .96);
        if (state.turn > .5) state.facing = state.targetFacing;
        if (state.turn >= 1) state.turning = false;
        drive.strength *= .35;
    }
    const targetEffort = drive.strength * (state.boost ? 1.35 : 1);
    state.effort = approach(state.effort, targetEffort, targetEffort > state.effort ? 4.8 : 2.9, dt);
    state.brake = approach(state.brake, drive.brake, 7.5, dt);
    state.reach = approach(state.reach, drive.reach, 6.5, dt);
    state._vertical = approach(state._vertical, drive.vertical, 3.5, dt);
    // Continuous oscillator: changing speed changes its derivative, never its phase.
    state.phase += dt * TAU * (.23 + .8 * Math.min(1.3, state.effort));
    state.stroke = .25 + .75 * Math.pow(Math.max(0, Math.sin(state.phase)), 2);
    const thrust = 96 * state.effort * (.42 + .58 * state.stroke);
    const dlen = Math.max(1, Math.hypot(drive.x, drive.y));
    const drag = .63 + state.brake * 3.3 + (state.turning ? 1.15 : 0);
    const damping = Math.exp(-drag * dt);
    state.vx = (state.vx + drive.x / dlen * thrust * dt) * damping;
    state.vy = (state.vy + drive.y / dlen * thrust * dt) * damping;
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    state.speed = Math.hypot(state.vx, state.vy);
    const desiredAngle = drive.strength > .02
        ? Math.atan2(drive.y, Math.max(.35, Math.abs(drive.x))) * state.facing
        : 0;
    state.angle = approach(state.angle, clamp(desiredAngle, -1.1, 1.1), 2.4, dt);
    const target = targetPose(state);
    const alpha = 1 - Math.exp(-12 * dt);
    for (const key of pointKeys) state._pose[key] = lerpPoint(state._pose[key], target[key], alpha);
    for (const key of ['bodyAngle', 'effort', 'reach', 'breath']) state._pose[key] = approach(state._pose[key], target[key], 8, dt);
    // Projected turn width must cross zero with facing, otherwise a half-turned body jumps.
    for (const key of ['flip', 'turnWidth', 'phase', 'action', 'turn', 'grip']) state._pose[key] = target[key];
    return state;
}

function targetPose(s) {
    const p = s.phase, t = s.time, effort = clamp(s.effort, 0, 1.35);
    const turn = s.turning ? Math.sin(s.turn * Math.PI) : 0;
    const idle = clamp(1 - effort * 1.6 - s.speed / 150, 0, 1);
    const glide = clamp(s.speed / 50, 0, 1) * (1 - Math.min(1, effort));
    const bob = Math.sin(t * 1.4) * (.55 + idle * .4);
    const strokeBend = Math.sin(p - .45) * effort * 1.6;
    const hip = point(-24, 4 + bob + strokeBend);
    const chest = point(15 + s.reach * (s.action === 'rescue' ? 6.5 : 2.5), -5 + bob - strokeBend * .4 - s._vertical * 2.2);
    const neck = point(32 + s.reach * 2, -5 + bob - s._vertical * 3.4);
    const head = point(46 + s.reach * 2, -7 + bob - s._vertical * 4.2 - turn * 2.5);
    const nearShoulder = point(chest.x - 3, chest.y + 6);
    const farShoulder = point(chest.x - 7, chest.y - 5);

    // Arms scull at rest; the near arm presents the light, the far arm counterbalances.
    let nearElbow = limb(nearShoulder, 25, .82 + Math.sin(t * 1.6) * .12 * idle + s.brake * .65);
    let nearHand = limb(nearElbow, 24, -.43 + Math.sin(t * 1.6 - .65) * .16 * idle + s.brake * .26);
    let farElbow = limb(farShoulder, 26, 2.68 - Math.sin(t * 1.6 + .7) * .17 * idle);
    let farHand = limb(farElbow, 24, .55 + Math.sin(t * 1.6) * .12 * idle);
    nearElbow.y += Math.sin(p - .4) * effort * 1.3;
    nearHand.y += Math.sin(p - .7) * effort * 1.7;

    // His relaxed signature: one hand rests behind the waist while the other leads.
    // Keep the open sculling hand when hovering; gather it only once underway.
    if (s.action === 'swim' || s.action === 'glide') {
        const tucked = smooth(.08, .6, effort + glide);
        farElbow = lerpPoint(farElbow, point(hip.x + 13, hip.y - 23), tucked);
        farHand = lerpPoint(farHand, point(hip.x - 3, hip.y - 9), tucked);
    }

    // A real stop opens the silhouette: elbows and knees catch the water.
    farElbow = lerpPoint(farElbow, point(2, -36), s.brake);
    farHand = lerpPoint(farHand, point(29, -42), s.brake);
    nearElbow = lerpPoint(nearElbow, point(13, 30), s.brake);
    nearHand = lerpPoint(nearHand, point(43, 36), s.brake);
    // Turn anticipation gathers the hands toward the chest before the body opens again.
    nearElbow = lerpPoint(nearElbow, point(13, 16), turn);
    nearHand = lerpPoint(nearHand, point(31, 8), turn);
    farElbow = lerpPoint(farElbow, point(4, -21), turn);
    farHand = lerpPoint(farHand, point(27, -19), turn);

    let grip = 0;
    if (s.action === 'rescue') {
        grip = smooth(2.6, 3.7, s.actionTime) * (1 - smooth(4.6, 6.1, s.actionTime));
        nearElbow = lerpPoint(nearElbow, point(mix(47, 38, grip), mix(13, 25, grip)), s.reach);
        nearHand = lerpPoint(nearHand, point(mix(74, 65, grip), mix(17, 20, grip)), s.reach);
        farElbow = lerpPoint(farElbow, point(mix(45, 38, grip), mix(-27, -29, grip)), s.reach);
        farHand = lerpPoint(farHand, point(mix(72, 63, grip), mix(-27, -25, grip)), s.reach);
    } else {
        nearElbow = lerpPoint(nearElbow, point(39, 4), s.reach);
        nearHand = lerpPoint(nearHand, point(65, -1), s.reach);
        farElbow = lerpPoint(farElbow, point(-9, -17), s.reach);
        farHand = lerpPoint(farHand, point(-20, 3), s.reach);
    }

    const leg = (offset, side) => {
        const phase = p + offset;
        // Hips lead, knees soften after the stroke, feet trail. Opposite legs never lock.
        const kick = Math.sin(phase) * .33 * effort;
        const recovery = Math.pow(Math.max(0, Math.sin(phase - .65)), 2) * .43 * effort;
        const floatSweep = Math.sin(t * 1.5 + offset);
        const thighAngle = Math.PI - .10 - kick - .19 * idle - floatSweep * idle * .055 - turn * .68 - s.brake * .47;
        const knee = limb(point(hip.x - 1, hip.y + side * 4), 32, thighAngle);
        const calfAngle = Math.PI + .06 + recovery + .35 * idle + Math.sin(t * 1.5 + offset - .7) * idle * .10 + turn * .95 + s.brake * .53 - glide * .13;
        const ankle = limb(knee, 30, calfAngle);
        const toeAngle = Math.PI + .10 + Math.sin(phase - 1.05) * effort * .22 + .15 * idle;
        const toe = limb(ankle, 12, toeAngle);
        return { knee, ankle, toe };
    };
    const nearLeg = leg(0, 1), farLeg = leg(Math.PI, -1);
    // Slight stagger preserves both legs in the small gameplay silhouette.
    farLeg.knee.x += 3; farLeg.ankle.x += 5; farLeg.toe.x += 5;
    const projected = s.turning ? Math.cos(s.turn * Math.PI) * s.fromFacing : s.facing;
    return {
        hip, chest, neck, head, nearElbow, nearHand, farElbow, farHand,
        nearKnee: nearLeg.knee, nearAnkle: nearLeg.ankle, nearToe: nearLeg.toe,
        farKnee: farLeg.knee, farAnkle: farLeg.ankle, farToe: farLeg.toe,
        bodyAngle: s.angle + Math.sin(p - .35) * effort * .012 - turn * .09 * s.facing,
        flip: projected < 0 ? -1 : 1,
        turnWidth: Math.abs(projected), turn, effort, phase: p, action: s.action,
        reach: s.reach, grip, breath: .5 + .5 * Math.sin(t * 1.65),
    };
}

export function getPose(state) {
    // Return a detached pose: renderers may transform points without feeding errors back.
    const pose = { ...state._pose };
    for (const key of pointKeys) pose[key] = { ...pose[key] };
    return pose;
}
