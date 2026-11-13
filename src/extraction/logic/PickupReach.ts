import { player } from '../../core/state';
import { isLineOfSight, getActiveMapContext } from '../../world/Visibility';
import { rockSegmentClear, hasRockSurface } from '../../world/RockGeometry';
import { activeWorld, world } from '../../world/continuous/Geometry';

export const PICKUP_REACH = 30;
export type PickupReachFailure = 'tooFar' | 'blocked';

export function pickupReachOrigin() {
    const w = activeWorld() ? world() : null;
    return { x: player.x, y: player.y + (w?.grounded && w.landBlend > .6 ? 20 * Math.min(1, w.landBlend) : 0) };
}

export function pickupReachDistance(point: { x: number; y: number }): number {
    const center = pickupReachOrigin();
    return Math.hypot(point.x - center.x, point.y - center.y);
}

/** 查找和真正取走物件必须共用这一判定，保留远处发现半径的独立意义。 */
export function pickupReachFailure(point: { x: number; y: number }): PickupReachFailure | null {
    if (!Number.isFinite(point.x + point.y) || pickupReachDistance(point) > PICKUP_REACH) return 'tooFar';
    const visible = isLineOfSight(player.x, player.y, point.x, point.y, PICKUP_REACH + 24) &&
        (activeWorld() || rockSegmentClear(getActiveMapContext().walls || [], player, point));
    if (!visible) return 'blocked';
    // 旧圆岩壁的可见性采样可能跨过近处薄石；拾取距离短，补一次精确线段圆相交。
    if (!activeWorld()) {
        const dx = point.x - player.x, dy = point.y - player.y, length2 = dx * dx + dy * dy || 1;
        for (const wall of getActiveMapContext().walls || []) {
            if (wall.rockPolygon || hasRockSurface(wall)) continue;
            const t = Math.max(0, Math.min(1, ((wall.x - player.x) * dx + (wall.y - player.y) * dy) / length2));
            if (Math.hypot(player.x + dx * t - wall.x, player.y + dy * t - wall.y) < wall.r) return 'blocked';
        }
    }
    return null;
}

export function pickupReachMessage(reason: PickupReachFailure): string {
    return reason === 'blocked' ? '岩壁挡住了，换个位置再拿' : '再靠近一点，伸手才能拿到';
}

/** 只换面/转向，不挪动身体；手的目标与物件保持同一侧。 */
export function facePickupPoint(point: { x: number; y: number }): void {
    const dx = point.x - player.x, dy = point.y - player.y;
    if (Math.hypot(dx, dy) < .01) return;
    const w = activeWorld() ? world() : null;
    if (w && w.landBlend > .6) { if (Math.abs(dx) > .5) w.facing = dx < 0 ? -1 : 1; }
    else player.angle = player.targetAngle = Math.atan2(dy, dx);
}
