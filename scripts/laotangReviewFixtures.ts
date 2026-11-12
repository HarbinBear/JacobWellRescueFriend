// 老唐三维评审夹具：只进浏览器评审页，不进手机包。
// 模型由 design/art-direction/laotang/build_laotang.py 生成到忽略缓存；这里负责读取、骨骼蒙皮和动作。
// 动作全部由真实玩法状态驱动（朝向、速度、半自动发力），不改移动、碰撞和手电逻辑。
import { CONFIG } from '../src/core/config';
import { state, player, input } from '../src/core/state';
import { world } from '../src/world/continuous/Geometry';
import { snapCameraToPlayer } from '../src/logic/CameraLogic';
import { updateSemiAutoJoystick, releaseSemiAutoDrive } from '../src/logic/SemiAutoDrive';
import { setVolumeActorPassFactory } from '../src/render/RenderKarstVolume';
import type { VolumeActorPass, VolumeActorPrepareContext } from '../src/render/VolumeActorPass';
import { inspectVolumeSite } from './karstReviewFixtures';

interface Skin {
    count: number; position: Float32Array; normal: Float32Array; material: Uint8Array; boneA: Uint8Array; boneB: Uint8Array; weight: Float32Array;
    indices: Uint16Array; joints: number[][]; parents: number[]; palette: number[][]; meta: any;
}
// 相对评审页（node_modules/.cache/karst-review/live/）的路径，经代理或子路径打开时也能取到。
const ASSET = '../../laotang/asset/laotang';
const PELVIS = 0, CHEST = 1, HEAD = 2, LEFT_LEG = 3, RIGHT_LEG = 7;
// 可调参数：scale 是每米多少世界单位；anchor 是模型上与玩法圆心重合的点（米，沿身体轴）。
const tune = { scale: 30, anchor: .30, fill: .55, tilt: .36, matte: 1 };
let skin: Skin | null = null, loading: Promise<Skin> | null = null, active = false, lastError = '', version = 0, uploads = 0;
const saved: Record<string, number> = {};
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function decode(buffer: ArrayBuffer, meta: any): Skin {
    const d = new DataView(buffer);
    if (buffer.byteLength < 20 || d.getUint32(0, true) !== 0x4b53544c || d.getUint16(4, true) !== 1 || d.getUint16(6, true) !== 24) throw Error('老唐模型文件头不对');
    const count = d.getUint32(8, true), indexCount = d.getUint32(12, true), bones = d.getUint32(16, true), start = 20 + count * 24;
    if (!count || count > 65535 || !indexCount || indexCount % 3 || buffer.byteLength !== start + indexCount * 2 || bones !== meta.bones.length) throw Error('老唐模型长度不对');
    const s: Skin = { count, position: new Float32Array(count * 3), normal: new Float32Array(count * 3), material: new Uint8Array(count), boneA: new Uint8Array(count),
        boneB: new Uint8Array(count), weight: new Float32Array(count), indices: new Uint16Array(indexCount), joints: meta.bones.map((b: any) => b.joint),
        parents: meta.bones.map((b: any) => b.parent), palette: meta.materials.map((m: any) => m.linear), meta };
    for (let i = 0; i < count; i++) {
        const o = 20 + i * 24;
        for (let j = 0; j < 3; j++) { s.position[i * 3 + j] = d.getFloat32(o + j * 4, true); s.normal[i * 3 + j] = d.getInt16(o + 12 + j * 2, true) / 32767; }
        s.material[i] = d.getUint8(o + 18); s.boneA[i] = d.getUint8(o + 19); s.boneB[i] = d.getUint8(o + 20); s.weight[i] = d.getUint8(o + 21) / 255;
        if (s.material[i] >= s.palette.length || s.boneA[i] >= bones || s.boneB[i] >= bones) throw Error('老唐模型顶点数据越界');
    }
    for (let i = 0; i < indexCount; i++) { s.indices[i] = d.getUint16(start + i * 2, true); if (s.indices[i] >= count) throw Error('老唐模型索引越界'); }
    return s;
}
async function load() {
    if (skin) return skin;
    if (!loading) loading = (async () => {
        const [bin, json] = await Promise.all([fetch(ASSET + '.bin'), fetch(ASSET + '.json')]);
        if (!bin.ok || !json.ok) throw Error('老唐模型尚未生成：先运行 npm run laotang:model');
        skin = decode(await bin.arrayBuffer(), await json.json()); return skin;
    })().catch(error => { loading = null; lastError = String(error); throw error; });
    return loading;
}

class LaotangPass implements VolumeActorPass {
    revision = 0; count = 0; triangles: number; bytes: number;
    get matte() { return tune.matte; } get fill() { return tune.fill; }
    private buffers: WebGLBuffer[] = []; private positions: Float32Array; private normals: Float32Array; private colors: Float32Array;
    private bones = new Float32Array(11 * 12); private local = new Float32Array(9);
    private key = ''; private lastElapsed = -1; private lastAngle = 0; private phase = 0; private turn = 0; private look = 0; private roll = tune.tilt; private facing = 1; private effort = 0;
    pose = { effort: 0, speed: 0, turn: 0, roll: 0, phase: 0 };
    constructor(private gl: WebGLRenderingContext, private source: Skin) {
        const n = source.count; this.positions = new Float32Array(n * 3); this.normals = new Float32Array(n * 3); this.colors = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) this.colors.set(source.palette[source.material[i]], i * 3);
        this.triangles = source.indices.length / 3; this.bytes = n * 36 + source.indices.byteLength;
        try {
            for (let i = 0; i < 4; i++) { const b = gl.createBuffer(); if (!b) throw Error('老唐缓冲区申请失败'); this.buffers.push(b); }
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[2]); gl.bufferData(gl.ARRAY_BUFFER, this.colors, gl.STATIC_DRAW);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers[3]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, source.indices, gl.STATIC_DRAW);
        } catch (error) { this.dispose(); throw error; }
    }
    /** 关节处绕 X（滚）、Y（俯仰）、Z（偏）依次旋转，并接到父骨骼上。 */
    private bone(i: number, rx = 0, ry = 0, rz = 0) {
        const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz), L = this.local, M = this.bones;
        L[0] = cz * cy; L[1] = cz * sy * sx - sz * cx; L[2] = cz * sy * cx + sz * sx;
        L[3] = sz * cy; L[4] = sz * sy * sx + cz * cx; L[5] = sz * sy * cx - cz * sx;
        L[6] = -sy; L[7] = cy * sx; L[8] = cy * cx;
        const j = this.source.joints[i], tx = j[0] - (L[0] * j[0] + L[1] * j[1] + L[2] * j[2]), ty = j[1] - (L[3] * j[0] + L[4] * j[1] + L[5] * j[2]), tz = j[2] - (L[6] * j[0] + L[7] * j[1] + L[8] * j[2]);
        const o = i * 12, p = this.source.parents[i] * 12;
        if (p < 0) { for (let k = 0; k < 9; k++) M[o + k] = L[k]; M[o + 9] = tx; M[o + 10] = ty; M[o + 11] = tz; return; }
        for (let r = 0; r < 3; r++) {
            const a = M[p + r * 3], b = M[p + r * 3 + 1], c = M[p + r * 3 + 2];
            M[o + r * 3] = a * L[0] + b * L[3] + c * L[6]; M[o + r * 3 + 1] = a * L[1] + b * L[4] + c * L[7]; M[o + r * 3 + 2] = a * L[2] + b * L[5] + c * L[8];
            M[o + 9 + r] = a * tx + b * ty + c * tz + M[p + 9 + r];
        }
    }
    prepare(c: VolumeActorPrepareContext) {
        const w = world(), enabled = active && c.enabled && !!w?.headWet && (w?.landBlend || 0) < .2;
        const next = [enabled, c.x, c.y, c.angle, c.elapsed, tune.scale, tune.anchor, tune.fill, tune.tilt].join('/');
        if (next === this.key) return;
        this.key = next; this.revision++; this.count = enabled ? 1 : 0;
        if (!enabled) { this.lastElapsed = -1; return; }
        const first = this.lastElapsed < 0, dt = first ? 0 : clamp(c.elapsed - this.lastElapsed, 0, .05); this.lastElapsed = c.elapsed;
        const speed = Math.hypot(player.vx, player.vy), glide = clamp(speed / 3), t = c.elapsed;
        const drive = CONFIG.driveMode === 'semiAuto' ? clamp(state.semiAutoDrive.effort) : clamp(speed / 5);
        const ease = (seconds: number) => dt > 0 ? 1 - Math.exp(-dt / seconds) : 0;
        if (first) { this.lastAngle = c.angle; this.facing = Math.cos(c.angle) >= 0 ? 1 : -1; this.roll = this.facing > 0 ? tune.tilt : Math.PI - tune.tilt; }
        this.effort += (drive - this.effort) * ease(.12); const e = this.effort;
        if (dt > 0) this.turn += (clamp(wrap(c.angle - this.lastAngle) / dt, -6, 6) - this.turn) * ease(.16);
        this.lastAngle = c.angle;
        const intent = input.move > 0 ? clamp(wrap(input.targetAngle - c.angle), -1.2, 1.2) : 0; this.look += (intent - this.look) * ease(.14);
        // 身体始终背朝上：朝向越过竖直方向后，绕身体轴翻过去，中途背对镜头。
        const heading = Math.cos(c.angle); if (heading > .25) this.facing = 1; else if (heading < -.25) this.facing = -1;
        // 定格或瞬移（时间没走）时直接摆正，不留在翻了一半的姿态。
        const rest = this.facing > 0 ? tune.tilt : Math.PI - tune.tilt; this.roll = dt > 0 ? this.roll + (rest - this.roll) * ease(.24) : rest;
        const roll = this.roll + .05 * Math.sin(t * .8) * (1 - glide), cr = Math.cos(roll), sr = Math.sin(roll);
        // 踢水：慢而重。发力越大频率和幅度越高；松手后腿收拢、微屈膝滑行；停住时屈膝悬停。
        this.phase += dt * Math.PI * 2 * (.5 + 1.05 * e); const phase = this.phase, amp = .27 * e + .03 * (1 - e);
        const bend = clamp(this.turn * .15, -.5, .5), lookBend = clamp(this.look * .45, -.45, .45);
        // 屏幕内朝转向一侧弯：身体侧滚不同，俯仰与偏转的分配也不同。
        const sway = Math.sin(phase);
        this.bone(PELVIS, .09 * e * sway, .035 * e * Math.sin(phase * 2 + .6));
        this.bone(CHEST, -.16 * e * sway, .45 * bend * cr + .02 * Math.sin(t * 1.3) * (1 - e), -.45 * bend * sr);
        this.bone(HEAD, .07 * e * sway, (.5 * bend + lookBend) * cr - .04 * (1 - glide), -(.5 * bend + lookBend) * sr + .10 * Math.sin(t * .47) * (1 - glide) * (1 - e));
        const kneeRest = (1 - e) * (.62 - .40 * glide) + e * .10, hipRest = (1 - e) * (.10 - .07 * glide), footRest = -(1 - e) * (.36 - .30 * glide), spread = .04 + .09 * (1 - glide) * (1 - e);
        for (let side = 0; side < 2; side++) {
            const base = side ? RIGHT_LEG : LEFT_LEG, p = phase + side * Math.PI, sign = side ? 1 : -1, whip = .5 + .5 * Math.sin(p - .5);
            const scull = .07 * Math.sin(t * 1.6 + side * 2.4) * (1 - e) * (1 - glide);
            this.bone(base, 0, hipRest + amp * Math.sin(p) - .5 * bend * cr, sign * spread + .5 * bend * sr);
            this.bone(base + 1, 0, kneeRest + amp * 1.5 * whip * whip);
            this.bone(base + 2, 0, footRest + amp * .55 * Math.sin(p - 1.4) + scull);
            this.bone(base + 3, 0, amp * Math.sin(p - 2.3) + .05 * (1 - e));
        }
        // 模型坐标（头 +X、左 +Y、背 +Z）到世界：前进方向在游戏平面内，背朝屏幕上方并略朝镜头。
        const ca = Math.cos(c.angle), sa = Math.sin(c.angle), S = tune.scale, bob = Math.sin(t * 1.3) * 1.1 * (1 - glide);
        const dx = ca, dy = sa, lx = sr * sa, ly = -sr * ca, lz = cr, bx = cr * sa, by = -cr * ca, bz = -sr;
        const src = this.source, P = src.position, N = src.normal, M = this.bones, out = this.positions, outN = this.normals;
        for (let i = 0; i < src.count; i++) {
            const k = i * 3, a = src.boneA[i] * 12, b = src.boneB[i] * 12, wa = src.weight[i], wb = 1 - wa, x = P[k], y = P[k + 1], z = P[k + 2], nx = N[k], ny = N[k + 1], nz = N[k + 2];
            let mx = M[a] * x + M[a + 1] * y + M[a + 2] * z + M[a + 9], my = M[a + 3] * x + M[a + 4] * y + M[a + 5] * z + M[a + 10], mz = M[a + 6] * x + M[a + 7] * y + M[a + 8] * z + M[a + 11];
            let ux = M[a] * nx + M[a + 1] * ny + M[a + 2] * nz, uy = M[a + 3] * nx + M[a + 4] * ny + M[a + 5] * nz, uz = M[a + 6] * nx + M[a + 7] * ny + M[a + 8] * nz;
            if (wb > 0) {
                mx = mx * wa + (M[b] * x + M[b + 1] * y + M[b + 2] * z + M[b + 9]) * wb; my = my * wa + (M[b + 3] * x + M[b + 4] * y + M[b + 5] * z + M[b + 10]) * wb; mz = mz * wa + (M[b + 6] * x + M[b + 7] * y + M[b + 8] * z + M[b + 11]) * wb;
                ux = ux * wa + (M[b] * nx + M[b + 1] * ny + M[b + 2] * nz) * wb; uy = uy * wa + (M[b + 3] * nx + M[b + 4] * ny + M[b + 5] * nz) * wb; uz = uz * wa + (M[b + 6] * nx + M[b + 7] * ny + M[b + 8] * nz) * wb;
                const length = Math.hypot(ux, uy, uz) || 1; ux /= length; uy /= length; uz /= length;
            }
            mx = (mx - tune.anchor) * S; my *= S; mz *= S;
            out[k] = c.x + dx * mx + lx * my + bx * mz; out[k + 1] = c.y + bob + dy * mx + ly * my + by * mz; out[k + 2] = lz * my + bz * mz;
            outN[k] = dx * ux + lx * uy + bx * uz; outN[k + 1] = dy * ux + ly * uy + by * uz; outN[k + 2] = lz * uy + bz * uz;
        }
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]); gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[1]); gl.bufferData(gl.ARRAY_BUFFER, outN, gl.DYNAMIC_DRAW); uploads++;
        this.pose = { effort: e, speed, turn: this.turn, roll, phase };
    }
    draw(shadow: boolean) {
        // 手电在老唐自己手里，身体不往自己的光里投影。
        if (!this.count || shadow) return false;
        const gl = this.gl;
        for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i]); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers[3]); gl.drawElements(gl.TRIANGLES, this.source.indices.length, gl.UNSIGNED_SHORT, 0);
        gl.disableVertexAttribArray(2); return true;
    }
    dispose() { for (const b of this.buffers) this.gl.deleteBuffer(b); this.buffers = []; }
}
let current: LaotangPass | null = null;

export async function enableLaotang(enabled = true) {
    const mine = ++version;
    if (!enabled) { active = false; current = null; setVolumeActorPassFactory(null); restore('mouth'); return laotangStats(); }
    const source = await load(); if (mine !== version) return laotangStats();
    active = true; lastError = '';
    // 气泡从面镜下的呼吸器冒出；只在评审页改，离开时还原。
    keep('mouth', CONFIG.breath.mouthOffsetForward); CONFIG.breath.mouthOffsetForward = (source.meta.anchors.mouth[0] - tune.anchor) * tune.scale;
    setVolumeActorPassFactory(gl => current = new LaotangPass(gl, source)); return laotangStats();
}
function keep(name: string, value: number) { if (!(name in saved)) saved[name] = value; }
function restore(name: string) {
    if (!(name in saved)) return;
    if (name === 'mouth') CONFIG.breath.mouthOffsetForward = saved[name];
    delete saved[name];
}
/** 进入一处真实洞室并换上三维老唐。0 大厅、1 窄道、2 井底、3 第二个大厅。 */
export function inspectLaotang(site = 0) {
    if (!inspectVolumeSite(site)) return false;
    CONFIG.quality.auto = false; CONFIG.quality.scale = 1; state.flashlightOn = true;
    enableLaotang(true).catch(error => { lastError = String(error); });
    return true;
}
/** 评审镜头：null 恢复游戏自己的远近缩放；数值则固定缩放倍率。 */
export function frameLaotang(zoom: number | null = null) {
    const cam: any = CONFIG.camera, c = state.camera;
    if (zoom === null) {
        for (const k of ['azZoomNarrow', 'azZoomWide', 'azSmoothSpeed']) if (k in saved) { cam[k] = saved[k]; delete saved[k]; }
        return;
    }
    for (const k of ['azZoomNarrow', 'azZoomWide', 'azSmoothSpeed']) keep(k, cam[k]);
    cam.azZoomNarrow = cam.azZoomWide = zoom; cam.azSmoothSpeed = 1; c.zoom = c.targetZoom = zoom; snapCameraToPlayer(); c.zoom = c.targetZoom = zoom;
}
export function tuneLaotang(values: Partial<typeof tune> = {}) {
    for (const k of Object.keys(values) as (keyof typeof tune)[]) if (Number.isFinite(values[k])) tune[k] = values[k] as number;
    if (active && skin) CONFIG.breath.mouthOffsetForward = (skin.meta.anchors.mouth[0] - tune.anchor) * tune.scale;
    return { ...tune };
}
/** 纵深水雾小样：0 为现有画面。 */
export function setDepthHaze(strength = 0) { (CONFIG.karst as any).depthHaze = clamp(Number(strength) || 0, 0, 2); return (CONFIG.karst as any).depthHaze; }

// 一段固定的摇杆输入，走真实的半自动驾驶、移动和碰撞；只用于看动作和录像，不是自动寻路。
const SCRIPT: [number, number, number, string][] = [[0, 0, 0, '悬停'], [2, 1, 0, '起游 · 向右'], [6, 0, 0, '松手滑行'], [8.5, .9, -.4, '向右上'], [10, -1, 0, '掉头 · 向左'],
    [14.5, 0, 0, '松手滑行'], [16.5, -.9, .4, '向左下'], [18, 1, 0, '掉头 · 向右'], [21, 0, 0, '悬停'], [25, 0, 0, '结束']];
let study: { start: number; label: string; time: number; done: boolean } | null = null;
export function playLaotangStudy(power = 26) {
    stopLaotangStudy(); const w = world(); if (!w) return false; w.hidden = false;
    const mine: NonNullable<typeof study> = { start: performance.now(), label: '', time: 0, done: false }; study = mine;
    const frame = () => {
        if (study !== mine) return;
        mine.time = (performance.now() - mine.start) / 1000;
        let step = SCRIPT[0]; for (const s of SCRIPT) if (mine.time >= s[0]) step = s;
        mine.label = step[3];
        if (mine.time >= 25) { mine.done = true; releaseSemiAutoDrive(); study = null; return; }
        if (step[1] || step[2]) { const l = Math.hypot(step[1], step[2]); updateSemiAutoJoystick(step[1] / l * power, step[2] / l * power); } else releaseSemiAutoDrive();
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame); return true;
}
export function stopLaotangStudy() { if (study) { study = null; releaseSemiAutoDrive(); } }
export function laotangStudyStatus() { return study ? { time: study.time, label: study.label, done: study.done } : null; }
export function laotangStats() {
    return { active, loaded: !!skin, error: lastError, vertices: skin?.count || 0, triangles: skin ? skin.indices.length / 3 : 0, uploads, tune: { ...tune },
        haze: (CONFIG.karst as any).depthHaze || 0, pose: current?.pose || null, player: { x: player.x, y: player.y, angle: player.angle, vx: player.vx, vy: player.vy },
        scope: '桌面浏览器评审；水下姿态；手臂为固定姿态；岸上仍是原二维人物' };
}
