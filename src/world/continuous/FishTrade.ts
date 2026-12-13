import { player, state } from '../../core/state';
import type { FishEnemy, FishKind } from '../../logic/FishEnemy';
import { fishName } from '../../logic/FishGeometry';
import type { ActionTarget, TetherLine } from '../../logic/InteractionTypes';
import { addRopeFade, cancelRopePlacement, getPlayerRopeEnds, releaseRopeContact } from '../../logic/Rope';
import { isFishWorldId } from './FishIdentity';
import { activeWorld, world } from './Geometry';

const priceByKind: Record<FishKind, number> = { shoal: 30, curious: 45, piranha: 65, rammer: 85, provoked: 110 };
const maxDistance = 200, maxDepth = 46;
export interface CatchQuote { id: string; name: string; price: number }

// 读档和换图会复用数字 ID。报价另绑本次腰绳的实体，解绳重绑也须重新报价。
const tickets = new WeakMap<TetherLine, number>();
let nextTicket = 1;

function currentOffer(): { fish: FishEnemy; quote: CatchQuote } | null {
    const w = world();
    if (!activeWorld() || !w || !w.grounded || w.headWet || w.landBlend <= .5 || player.y > w.surfaceY) return null;
    for (const { link, end } of getPlayerRopeEnds()) {
        const other = end === 'start' ? link.end : link.start, fish = other.fish;
        if (other.kind !== 'fish' || !fish?.bound || fish.dead || fish.state === 'dying' ||
            !isFishWorldId(fish.worldId) || !state.fishEnemies.includes(fish)) continue;
        const price = priceByKind[fish.kind], distance = Math.hypot(fish.x - player.x, fish.y - player.y);
        if (!Number.isFinite(price) || !Number.isFinite(distance) || distance > maxDistance || fish.y > w.surfaceY + maxDepth) continue;
        if (!tickets.has(link)) tickets.set(link, nextTicket++);
        const id = `${tickets.get(link)}-${fish.worldId}-${fish.kind}`;
        return { fish, quote: { id, name: fishName(fish), price } };
    }
    return null;
}

export function quoteCatch(): CatchQuote | null {
    return currentOffer()?.quote ?? null;
}

/** commit 同步结算金币并保存同一份世界快照。若写入失败，调用方复原钱包并返回 false。 */
export function deliverCatch(id: string, commit: (price: number) => boolean): boolean {
    const offer = currentOffer();
    if (!offer || offer.quote.id !== id) return false;
    const { fish, quote } = offer;
    const { rope, fishEnemies, interaction } = state;
    const { active, current, links } = rope;
    const removed = links.filter(link => link.start.fish === fish || link.end.fish === fish);

    // 保存器只采样仍在 fishEnemies 中的鱼。成功后才释放这条鱼的网兜，
    // 这样失败时不用重建鱼、绳、网或重新计算挣脱进度。
    state.fishEnemies = fishEnemies.filter(item => item !== fish);
    rope.links = links.filter(link => !removed.includes(link));
    if (current.startAttachment?.fish === fish) cancelRopePlacement();
    let saved = false;
    try {
        saved = commit(quote.price);
    } finally {
        if (!saved) {
            state.fishEnemies = fishEnemies;
            Object.assign(rope, { active, current, links });
        }
    }
    if (!saved) return false;

    releaseRopeContact(fish);
    for (const link of removed) addRopeFade(link.path);
    const involved = (target?: ActionTarget) => target?.fish === fish || (target?.link && removed.includes(target.link));
    if (involved(interaction.aim?.target)) {
        interaction.aim = null;
        interaction.gesture = null;
    }
    const task = interaction.task;
    if (task && (task.anchor?.fish === fish || involved(task.target) || task.source === current && rope.current !== current)) {
        interaction.task = null;
    }
    return true;
}
