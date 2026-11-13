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
    { id: 'swim', label: '起游 · 踢水', description: '髋部带动小幅交替踢水，脚蹼压水后放松回收。', duration: 6.8 },
    { id: 'glide', label: '伸展 · 滑行', description: '停止踢水，双腿舒展，让惯性把身体送出去。', duration: 6 },
    { id: 'turn', label: '侧身换向', description: '稍稍收势减速，侧面顺切换向，再重新发力。', duration: 6.2 },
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
        state.turn = Math.min(1, state.turn + dt / .56);
        if (state.turn >= .5 && state.facing !== state.targetFacing) {
            state.facing = state.targetFacing;
            // Mirroring a pitched side view also mirrors its pitch. Preserve the
            // existing vertical aim at the cut instead of pitching through camera.
            state.angle = -state.angle;
            state._pose.bodyAngle = -state._pose.bodyAngle;
        }
        if (state.turn >= 1) state.turning = false;
        drive.strength *= state.turn < .5 ? 0 : .65;
    }
    const targetEffort = drive.strength * (state.boost ? 1.35 : 1);
    state.effort = approach(state.effort, targetEffort, targetEffort > state.effort ? 4.2 : 5.2, dt);
    state.brake = approach(state.brake, drive.brake, 7.5, dt);
    state.reach = approach(state.reach, drive.reach, 6.5, dt);
    state._vertical = approach(state._vertical, drive.vertical, 3.5, dt);
    // Continuous oscillator: changing speed changes its derivative, never its phase.
    state.phase += dt * TAU * (.18 + .52 * Math.min(1.3, state.effort));
    // Each downstroke contributes a pulse. Reuse the previous solved ankle sweep
    // (one simulation step old), rather than inventing an unrelated propulsion sine.
    state.stroke = clamp(state._pose.kick.near.power + state._pose.kick.far.power, 0, 1);
    const preparingCut = state.turning && state.turn < .5;
    const thrust = preparingCut ? 0 : 116 * state.effort * (.12 + .88 * state.stroke);
    const dlen = Math.max(1, Math.hypot(drive.x, drive.y));
    // Lose the old forward drift before the side-view cut; do not reverse or
    // teleport velocity when the facing bit changes.
    const drag = .63 + state.brake * 3.3 + (preparingCut ? 12 : state.turning ? 2 : 0);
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
    const legPoints = new Set(['nearKnee', 'nearAnkle', 'nearToe', 'farKnee', 'farAnkle', 'farToe']);
    for (const key of pointKeys) if (!legPoints.has(key)) state._pose[key] = lerpPoint(state._pose[key], target[key], alpha);
    for (const key of ['bodyAngle', 'effort', 'reach', 'breath']) state._pose[key] = approach(state._pose[key], target[key], 8, dt);
    // Smooth joint angles before forward kinematics. Independently smoothing the
    // knee and ankle positions can invert a nearly straight knee during a blend.
    for (const side of ['near', 'far']) {
        const oldAnkle = state._pose[side + 'Ankle'];
        const oldHip = state._pose._legHip[side];
        const k = state._pose.kick[side], desired = target.kick[side];
        for (const name of ['hipAngle', 'kneeFlex', 'finAngle']) k[name] = approach(k[name], desired[name], 14, dt);
        const chain = solveLeg(state._pose.hip, side, k);
        state._pose[side + 'Knee'] = chain.knee;
        state._pose[side + 'Ankle'] = chain.ankle;
        state._pose[side + 'Toe'] = chain.toe;
        // Relative-to-hip velocity excludes body bobbing and world translation.
        const vx = ((chain.ankle.x - chain.origin.x) - (oldAnkle.x - oldHip.x)) / dt;
        const vy = ((chain.ankle.y - chain.origin.y) - (oldAnkle.y - oldHip.y)) / dt;
        state._pose._legHip[side] = chain.origin;
        k.ankleSweep = vy;
        k.power = clamp(vy / 48, 0, 1);
        const finNormal = { x: -Math.sin(k.finAngle), y: Math.cos(k.finAngle) };
        const bending = clamp(-(vx * finNormal.x + vy * finNormal.y) / 58, -1, 1);
        state._pose[side + 'FinBend'] = approach(state._pose[side + 'FinBend'], bending, 13, dt);
    }
    // Deliberate side-view match cut: no horizontal collapse and no front view.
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
    nearElbow = lerpPoint(nearElbow, point(19, 18), turn * .65);
    nearHand = lerpPoint(nearHand, point(40, 10), turn * .65);
    farElbow = lerpPoint(farElbow, point(-4, -14), turn * .45);
    farHand = lerpPoint(farHand, point(-17, -2), turn * .45);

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
        const e = Math.min(1.25, effort), amplitude = .22 * e;
        // Compact standard flutter kick, not a cycling/modified-flutter hybrid.
        // The thigh starts the downstroke. Small positive knee flexion lets the
        // heel trail, then releases into extension as that stroke completes.
        const hipAngle = Math.PI - .03 - Math.sin(phase) * amplitude
            - idle * .08 + Math.sin(t * 1.3 + offset) * idle * .018
            - turn * .10 - s.brake * .20;
        const kneeFlex = .075 + e * (.08 + .08 * Math.cos(phase))
            + idle * .10 + turn * .18 + s.brake * .30;
        const calfAngle = hipAngle + kneeFlex;
        // Extended ankle, with a small change of pitch at stroke reversal. The
        // tip's flexible bend is solved later from actual ankle sweep velocity.
        const drivingFinAngle = Math.PI + .17 * e * Math.cos(phase - .18);
        const finAngle = mix(calfAngle + .025, drivingFinAngle, Math.min(1, e * 2));
        const data = { hipAngle, kneeFlex, finAngle, power: 0, ankleSweep: 0 };
        return { ...solveLeg(hip, side, data), data };
    };
    const nearLeg = leg(0, 'near'), farLeg = leg(Math.PI, 'far');
    return {
        hip, chest, neck, head, nearElbow, nearHand, farElbow, farHand,
        nearKnee: nearLeg.knee, nearAnkle: nearLeg.ankle, nearToe: nearLeg.toe,
        farKnee: farLeg.knee, farAnkle: farLeg.ankle, farToe: farLeg.toe,
        bodyAngle: s.angle + Math.sin(p - .35) * effort * .009,
        flip: s.facing,
        turnWidth: 1, turn, effort, phase: p, action: s.action,
        reach: s.reach, grip, breath: .5 + .5 * Math.sin(t * 1.65),
        nearFinBend: 0, farFinBend: 0,
        kick: { near: nearLeg.data, far: farLeg.data },
        _legHip: { near: nearLeg.origin, far: farLeg.origin },
    };
}

function solveLeg(hip, side, angles) {
    // These are also the renderer's two hip anchors; do not nudge individual joints.
    const origin = point(hip.x + (side === 'near' ? -1 : 0), hip.y + (side === 'near' ? 3.8 : -2.6));
    const knee = limb(origin, 32, angles.hipAngle);
    const ankle = limb(knee, 30, angles.hipAngle + angles.kneeFlex);
    const toe = limb(ankle, 12, angles.finAngle);
    return { origin, knee, ankle, toe };
}

export function getPose(state) {
    // Return a detached pose: renderers may transform points without feeding errors back.
    const pose = { ...state._pose };
    for (const key of pointKeys) pose[key] = { ...pose[key] };
    pose.kick = { near: { ...pose.kick.near }, far: { ...pose.kick.far } };
    delete pose._legHip;
    return pose;
}
