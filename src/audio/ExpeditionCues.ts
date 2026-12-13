import { playSynthEffect } from './AdaptiveMusic';
import { SCORE } from './AdaptiveScore';

const seconds = {
    sample: .32, core: .90, trade: .46, upgrade: .72,
    depart: .85, complete: 1.68, lost: 1.08, supply: .66,
};
export type ExpeditionCue = keyof typeof seconds;

export function playExpeditionCue(cue: ExpeditionCue): void {
    playSynthEffect(cue, () => renderExpeditionCue(cue));
}

// 水下以气泡和石英共振为主，岸上用箱扣和金属碰击。旋律取自随身听的 D 小调与 F 大调。
export function renderExpeditionCue(cue: ExpeditionCue): Float32Array {
    const rate = SCORE.sampleRate, out = new Float32Array(Math.round(rate * seconds[cue]));
    let seed = 93781;

    // 一条衰减的共振峰，可向上滑出水泡，或在遇险时沉下去。时间单位均为秒。
    function ring(at: number, hz: number, gain: number, decay: number, bend = 0, attack = .002) {
        const start = Math.round(at * rate), length = Math.min(out.length - start, Math.ceil(decay * 8 * rate));
        const step = 2 * Math.PI * hz / rate, damp = Math.exp(-1 / (decay * rate));
        let phase = 0;
        for (let i = 0; i < length; i++) {
            out[start + i] += Math.sin(phase) * gain * Math.min(1, i / (attack * rate));
            phase += step * (1 + bend * i / length);
            gain *= damp;
        }
    }
    // 两个平滑时间不同的低通相减，保留一段噪声频带。
    function rush(at: number, span: number, gain: number, brightness: number, rise = .04) {
        const start = Math.round(at * rate), length = Math.round(span * rate);
        let fast = 0, slow = 0;
        for (let i = 0; i < length && start + i < out.length; i++) {
            seed = (Math.imul(1664525, seed) + 1013904223) | 0;
            const white = seed / 2147483648;
            fast += (white - fast) * brightness;
            slow += (white - slow) * brightness * .2;
            const t = i / length;
            out[start + i] += (fast - slow) * gain * Math.min(t / rise, 1) * (1 - t) * (1 - t);
        }
    }
    function latch(at: number, hz: number, gain: number) {
        rush(at, .043, gain, .96);
        ring(at, hz, gain, .016, -.25, .0008);
        ring(at, hz * 3.21, gain * .48, .009);
    }
    function chime(at: number, hz: number, gain: number, decay: number) {
        ring(at, hz, gain, decay, 0, .005);
        ring(at, hz * 2.004, gain * .36, decay * .65);
        ring(at, hz * 4.15, gain * .18, decay * .18);
    }

    switch (cue) {
        case 'sample':
        case 'core':
            rush(0, .095, .24, .25);
            ring(0, 336, .21, .022, 1.8);
            chime(.016, 587.33, .15, .064);
            ring(.055, 880, .095, .049);
            if (cue === 'core') {
                chime(.095, 440, .16, .17);
                chime(.18, 1174.66, .085, .135);
                ring(.11, 293.66, .14, .19, 0, .04);
            }
            break;
        case 'trade':
            latch(0, 207, .30);
            [0, .061, .103].forEach((delay, n) => {
                const hz = [1318.5, 1760, 2093][n];
                ring(.074 + delay, hz, .135 - .029 * n, .048);
                ring(.074 + delay, hz * 2.42, .054, .019);
            });
            break;
        case 'upgrade':
            [0, .046, .087, .12].forEach((at, n) => latch(at, 455 + 75 * n, .09 + .02 * n));
            latch(.19, 240, .30);
            chime(.19, 440, .16, .102);
            chime(.265, 659.25, .115, .099);
            break;
        case 'depart':
            rush(0, .68, .39, .15, .16);
            ring(.024, 157, .19, .085, -.74);
            chime(.064, 293.66, .18, .16);
            ring(.22, 587.33, .095, .101, 0, .019);
            break;
        case 'complete':
            // 交付岩芯，F 大调答句。低音晚半拍落稳，留下短促的岩壁反射。
            [440, 523.25, 698.46, 1046.5].forEach((hz, i) => {
                chime(i * .125, hz, .17 - .022 * i, .26);
                ring(i * .125 + .081, hz * .998, .034, .25, 0, .028);
            });
            chime(.25, 174.61, .18, .32);
            ring(.25, 349.23, .094, .32, 0, .049);
            break;
        case 'lost':
            rush(0, .85, .55, .105, .09);
            ring(0, 221, .29, .18, -.7);
            ring(0, 442, .12, .081, -.42);
            ring(.13, 146.83, .16, .236, -.49, .058);
            break;
        case 'supply':
            latch(0, 465, .20);
            rush(.017, .52, .32, .78, .08);
            rush(.038, .56, .32, .17, .20);
            ring(.043, 248, .125, .15, .42, .028);
            latch(.392, 296, .21);
            ring(.412, 414, .136, .025, 1.95);
            ring(.467, 691, .092, .017, 1.17);
            break;
    }
    // 只让尾部最后 50 ms 淡出，保留瞬态的力度。
    for (let i = 0; i < rate * .05; i++) out[out.length - i - 1] *= i / (rate * .05);
    return out;
}
