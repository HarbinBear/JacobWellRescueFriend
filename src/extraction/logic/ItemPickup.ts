// 靠近战利品时，补给按钮显示「拾取」。确认后入包，物件在下次下潜按种子重刷。

import { state, player } from '../../core/state';
import { getTreasureByRelicKind, getItemDef } from '../core/ExtractionRegistry';
import { rollCondition, getItemDisplayName, computeItemPrice } from './Economy';
import { addToBag, canFitInBag } from './Inventory';
import { getExtractionState, ensureExtractionState } from '../core/ExtractionState';
import type { Relic } from '../../logic/Relic';
import { PICKUP_REACH, pickupReachFailure, pickupReachMessage, pickupReachDistance, facePickupPoint } from './PickupReach';
import {
    findNearbyDroppedItem,
    pickupDroppedItem,
    findDroppedItemById,
    dropItemAtPlayer,
    DroppedItem,
    resetDroppedItems,
} from './DroppedItem';

// =============================================
// 拾取目标统一抽象（Relic + DroppedItem）
// =============================================

export type PickupTargetKind = 'relic' | 'dropped';

export interface PickupTarget {
    kind: PickupTargetKind;
    /** Relic id 或 DroppedItem id */
    id: number;
    /** 显示名（轮盘 label 用） */
    label: string;
    /** 世界坐标（飘字用） */
    x: number;
    y: number;
}

/**
 * 找玩家附近最近的可拾取目标（先 Relic 后 DroppedItem，距离最近优先）
 */
export function findNearbyPickupTarget(): PickupTarget | null {
    const relic = findNearbyPickupRelic();
    const dropped = findNearbyDroppedItem();

    // 都没有
    if (!relic && !dropped) return null;

    // 只有一个
    if (relic && !dropped) {
        const def = getTreasureByRelicKind(relic.kind);
        return {
            kind: 'relic',
            id: relic.id,
            label: def ? '拾取 · ' + def.name : '拾取',
            x: relic.x,
            y: relic.y,
        };
    }
    if (!relic && dropped) {
        const def = getItemDef(dropped.itemId);
        return {
            kind: 'dropped',
            id: dropped.id,
            label: def ? '拾起 · ' + def.name : '拾起',
            x: dropped.x,
            y: dropped.y,
        };
    }

    // 两个都有：选距离更近的
    const r = relic!;
    const d = dropped!;
    const dr = Math.hypot(player.x - r.x, player.y - r.y);
    const dd = Math.hypot(player.x - d.x, player.y - d.y);
    if (dd <= dr) {
        const def = getItemDef(d.itemId);
        return {
            kind: 'dropped',
            id: d.id,
            label: def ? '拾起 · ' + def.name : '拾起',
            x: d.x,
            y: d.y,
        };
    } else {
        const def = getTreasureByRelicKind(r.kind);
        return {
            kind: 'relic',
            id: r.id,
            label: def ? '拾取 · ' + def.name : '拾取',
            x: r.x,
            y: r.y,
        };
    }
}

/** 统一的拾取入口（Relic 走 performPickup；DroppedItem 走 performPickupDropped） */
export function performPickupTarget(target: PickupTarget): PickupResult {
    if (target.kind === 'relic') {
        return performPickup(target.id);
    } else {
        return performPickupDropped(target.id);
    }
}

/** 拾起一个丢弃物 */
export function performPickupDropped(droppedId: number): PickupResult {
    const it = findDroppedItemById(droppedId);
    if (!it) return { ok: false, reason: 'noRelic' };
    const reachFailure = pickupReachFailure(it);
    if (reachFailure) { pushPickupHint(pickupReachMessage(reachFailure), it.x, it.y); return { ok: false, reason: reachFailure }; }

    const def = getItemDef(it.itemId);
    if (!def) return { ok: false, reason: 'unknownItem' };

    if (!canFitInBag(it.slots)) {
        pushPickupHint('背包已满 (' + it.slots + ' 格)', it.x, it.y);
        return { ok: false, reason: 'bagFull' };
    }

    const r = pickupDroppedItem(droppedId);
    if (!r.ok) {
        if (r.reason === 'bagFull') pushPickupHint('背包已满', it.x, it.y);
        return { ok: false, reason: r.reason };
    }

    // 飘字反馈："拾起 完美的怀表"（不显示金额，因为已经在仓库估算过了）
    const display = getItemDisplayName(def.id, it.condition);
    pushPickupHint('✓ ' + display, it.x, it.y);

    // 启动"双手抱物品"动画：itemId 与 RelicKind 同字符串，可直接用作图标 kind
    startCarryItemAnim(it.itemId, it.x, it.y);

    return {
        ok: true,
        displayName: display,
        fromX: it.x,
        fromY: it.y,
    };
}

// =============================================
// 配置（默认值，未来可走 CONFIG.extraction.*）
// =============================================

function pickupRange(): number {
    return PICKUP_REACH;
}

/** 取拾取范围（导出供 UI 渲染调试圆圈） */
export function getPickupRange(): number {
    return pickupRange();
}

// =============================================
// 找玩家附近最近的可拾取 relic
// =============================================

/**
 * 返回玩家附近最近的可拾取 relic（未在本次下潜被拾取的）；
 * 如果没找到返回 null。
 */
export function findNearbyPickupRelic(): Relic | null {
    const maze = state.mazeRescue;
    if (!maze) return null;
    const relics: Relic[] = (maze as any).relics || [];
    if (relics.length === 0) return null;

    const ex = getExtractionState();
    const picked = ex ? ex.diveSession.pickedRelicIds : [];
    const pickedSet = new Set(picked);

    const range = pickupRange();
    let best: Relic | null = null;
    let bestD = range;
    for (const r of relics) {
        if (pickedSet.has(r.id)) continue;
        const d = pickupReachDistance(r);
        if (d <= bestD && !pickupReachFailure(r)) { bestD = d; best = r; }
    }
    return best;
}

/**
 * 给定 relic id 查找具体 relic 对象（轮盘上下文执行时用）
 */
function findRelicByIdInMaze(id: number): Relic | null {
    const maze = state.mazeRescue;
    if (!maze) return null;
    const relics: Relic[] = (maze as any).relics || [];
    for (const r of relics) {
        if (r.id === id) return r;
    }
    return null;
}

// =============================================
// 执行拾取动作（轮盘选中"拾取"扇区时调用）
// =============================================

export interface PickupResult {
    /** 是否成功拾取 */
    ok: boolean;
    /** 失败原因（'bagFull' / 'unknownItem' / 'noRelic'） */
    reason?: string;
    /** 成功时的物品展示名（含品相前缀）；UI 用 */
    displayName?: string;
    /** 成功时的世界坐标（飞入背包动画用） */
    fromX?: number;
    fromY?: number;
}

export function performPickup(relicId: number): PickupResult {
    const relic = findRelicByIdInMaze(relicId);
    if (!relic) return { ok: false, reason: 'noRelic' };
    if (getExtractionState()?.diveSession.pickedRelicIds.indexOf(relic.id) >= 0) return { ok: false, reason: 'noRelic' };
    const reachFailure = pickupReachFailure(relic);
    if (reachFailure) { pushPickupHint(pickupReachMessage(reachFailure), relic.x, relic.y); return { ok: false, reason: reachFailure }; }

    // 用 relic.kind 查物品定义（kind 与 itemId 同名）
    const def = getTreasureByRelicKind(relic.kind);
    if (!def) return { ok: false, reason: 'unknownItem' };

    // 容量检查
    if (!canFitInBag(def.slots)) {
        // 飘字提示"背包已满"
        pushPickupHint('背包已满 (' + def.slots + ' 格)', relic.x, relic.y);
        return { ok: false, reason: 'bagFull' };
    }

    // 品相 roll（拾取瞬间确定）
    const condition = rollCondition(def.conditionPool);

    // 入背包
    const item = addToBag(def.id, condition);
    if (!item) {
        pushPickupHint('背包已满', relic.x, relic.y);
        return { ok: false, reason: 'bagFull' };
    }

    // 标记本次下潜已拾取
    const ex = ensureExtractionState();
    if (ex.diveSession.pickedRelicIds.indexOf(relic.id) < 0) {
        ex.diveSession.pickedRelicIds.push(relic.id);
    }

    // 拾取成功飘字："✓ 完美的怀表 +600 金"
    const display = getItemDisplayName(def.id, condition);
    const price = computeItemPrice(def.id, condition);
    pushPickupHint('✓ ' + display + '  +' + price + ' 金', relic.x, relic.y);

    // 启动"双手抱物品"动画（relic.kind 与 RelicKind 同字符串）
    startCarryItemAnim(relic.kind as string, relic.x, relic.y);

    return {
        ok: true,
        displayName: display,
        fromX: relic.x,
        fromY: relic.y,
    };
}

// =============================================
// 提示文字工具
// =============================================

/** 轮盘扇区显示的标签："拾取 · 物品名" */
export function getRelicPickupLabel(relicId: number): string {
    const relic = findRelicByIdInMaze(relicId);
    if (!relic) return '拾取';
    const def = getTreasureByRelicKind(relic.kind);
    if (!def) return '拾取';
    return '拾取 · ' + def.name;
}

// =============================================
// 下潜钩子
// =============================================

/** 每次下潜开始/结束：清空本次拾取记录 + 清空飘字 + 清空丢弃物 + 关闭双手动画 */
export function resetPickupForDive(): void {
    const ex = ensureExtractionState();
    ex.diveSession.pickedRelicIds = [];
    _pickupHints = [];
    resetDroppedItems();
    // 同步清掉残留的双手抱物品动画（避免跨场景/读档时有残影）
    if (player.carryItemAnim) {
        player.carryItemAnim.active = false;
        player.carryItemAnim.timer = 0;
        player.carryItemAnim.itemKind = '';
    }
}

// =============================================
// 双手抱拾取物动画启动 / 推进
// =============================================

/**
 * 启动"双手伸向物品 → 抱回胸前 → 收入背包"动画。
 * 由 performPickup / performPickupDropped 在拾取成功瞬间调用。
 *   itemKind: 用于 drawRelicIconAt 渲染的图形 kind（与 RelicKind 同字符串；
 *             非 RelicKind 时只播放双手动画、不显示物品图标）。
 *   fromX/fromY: 物品在世界中的起点，用于"从地面飘到双手"的过渡。
 */
export function startCarryItemAnim(itemKind: string, fromX: number, fromY: number): void {
    const ca = player.carryItemAnim;
    if (!ca) return;
    facePickupPoint({ x: fromX, y: fromY });
    ca.active = true;
    ca.timer = 0;
    // 75 帧 ≈ 1.25s（A 0.31s + B 0.38s + C 0.38s + D 0.19s）
    ca.duration = 75;
    ca.itemKind = itemKind;
    ca.fromX = fromX;
    ca.fromY = fromY;
}

/** 每帧推进双手抱物品动画；由 Logic.update / MazeLogic.updateMaze 调用。 */
export function updateCarryItemAnim(): void {
    const ca = player.carryItemAnim;
    if (!ca || !ca.active) return;
    ca.timer += 1;
    if (ca.timer >= ca.duration) {
        ca.active = false;
        ca.timer = 0;
        ca.itemKind = '';
    }
}

// =============================================
// 丢弃物品（背包 → 水底丢弃物）
// =============================================

/** 把背包某件物品丢到水底（玩家身边落下，可重新拾起） */
export function discardBagItemAtPlayer(itemUniqueId: number): {
    ok: boolean;
    reason?: string;
} {
    const ex = ensureExtractionState();
    // 稀疏槽位数组：通过 id 找到槽位索引（注意 null 跳过）
    let idx = -1;
    for (let i = 0; i < ex.bag.items.length; i++) {
        const b = ex.bag.items[i];
        if (b && b.id === itemUniqueId) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, reason: 'notFound' };

    const it = ex.bag.items[idx]!;
    const def = getItemDef(it.itemId);
    if (!def) return { ok: false, reason: 'unknownItem' };

    // 落到玩家身边
    const dropped = dropItemAtPlayer(it.itemId, it.condition, it.slots);
    if (!dropped) return { ok: false, reason: 'dropFailed' };

    // 从背包移除（保留槽位结构：置 null 而非 splice）
    ex.bag.items[idx] = null;

    // 飘字提示
    pushPickupHint('丢弃 ' + getItemDisplayName(it.itemId, it.condition), dropped.x, dropped.y);

    return { ok: true };
}

// =============================================
// 拾取飘字（世界层米色小字 + 上浮淡出，类似 Relic 的发现 hint）
// =============================================

export interface PickupHint {
    text: string;
    x: number;
    y: number;
    life: number;        // 已存活帧数
    maxLife: number;     // 总帧数
}

let _pickupHints: PickupHint[] = [];

/** 推一条飘字（世界坐标） */
function pushPickupHint(text: string, x: number, y: number): void {
    _pickupHints.push({
        text,
        x,
        y: y - 36,
        life: 0,
        maxLife: 90,
    });
    // 限制最多 6 条
    if (_pickupHints.length > 6) _pickupHints.shift();
}

/** 每帧推进飘字（由 ExtractionDive 钩子或 RenderRelic 调用） */
export function updatePickupHints(): void {
    if (_pickupHints.length === 0) return;
    const kept: PickupHint[] = [];
    for (const h of _pickupHints) {
        h.life += 1;
        h.y -= 0.6;
        if (h.life < h.maxLife) kept.push(h);
    }
    _pickupHints = kept;
}

/** 取所有飘字（渲染层用） */
export function getPickupHints(): PickupHint[] {
    return _pickupHints;
}

