import { stepAirFish, moveContinuousFish } from '../world/continuous/Runtime';
import { activeWorld, circleCollision, world } from '../world/continuous/Geometry';
import { CONFIG } from '../core/config';
import { rayHitsRock, rockTrialCollision } from '../world/RockGeometry';
import type { RockPoint } from '../world/RockGeometry';
import { state, player } from '../core/state';
import { getPlayerTorch } from '../render/LaotangPlayer';
import { srand } from '../core/SeededRandom';
import { getKarstTerrain, karstRay } from '../world/KarstTerrain';
import { playSFX } from '../audio/AudioManager';
import { stepFishBump, tryFishBump } from './FishBump';
import { keepFishDistance, stepFishCaptivity, stunFish } from './FishHandling';
import { triggerQuickAction } from './ActionWheel';
import { updateRopeTethers } from './RopeTether';
import { getActiveMapContext, isLineOfSight } from '../world/Visibility';
import { getRopeContact, getRopeResponseAlong, resolveWovenRopeContact, steadyRopeContact } from './Rope';
import { beginFishSwimStep, finishFishSwimStep, steerFishSwim } from './FishSwimMotion';

// =============================================
// 判断当前是否处于迷宫模式
// =============================================
function isMazeMode(): boolean {
    return state.screen === 'mazeRescue' && !!state.mazeRescue;
}

// =============================================
// 内联碰撞检测（避免与 Logic.ts 循环导入）
// 自动适配主线地图和迷宫地图
// =============================================
function checkCollisionLocal(x: number, y: number): boolean {
    if (isMazeMode()) {
        return checkCollisionMazeLocal(x, y);
    }
    const { tileSize, playerRadius } = CONFIG;
    const r = Math.floor(y / tileSize);
    const c = Math.floor(x / tileSize);
    for (let ry = r - 1; ry <= r + 1; ry++) {
        for (let rc = c - 1; rc <= c + 1; rc++) {
            if (!state.map[ry]) continue;
            const cell = state.map[ry][rc];
            if (!cell) continue;
            if (typeof cell === 'object') {
                if (Math.hypot(x - cell.x, y - cell.y) < cell.r + playerRadius) return true;
            } else if (cell === 2) {
                const cx = rc * tileSize + tileSize / 2;
                const cy = ry * tileSize + tileSize / 2;
                if (Math.abs(x - cx) < tileSize / 2 + playerRadius && Math.abs(y - cy) < tileSize / 2 + playerRadius) return true;
            }
        }
    }
    return false;
}

// =============================================
// 迷宫模式碰撞检测（读取 mazeRescue 地图数据）
// =============================================
function checkCollisionMazeLocal(x: number, y: number): boolean {
    if (activeWorld()) return circleCollision(x,y,CONFIG.maze.playerRadius);
    const maze = state.mazeRescue;
    if (!maze) return false;
    if(maze.caveRockRoom)return rockTrialCollision(maze,x,y,CONFIG.maze.playerRadius);
    const ts = maze.mazeTileSize;
    const pr = CONFIG.maze.playerRadius || CONFIG.playerRadius;
    const r = Math.floor(y / ts);
    const c = Math.floor(x / ts);
    for (let ry = r - 1; ry <= r + 1; ry++) {
        for (let rc = c - 1; rc <= c + 1; rc++) {
            if (!maze.mazeMap[ry]) continue;
            const cell = maze.mazeMap[ry][rc];
            if (!cell) continue;
            if (typeof cell === 'object') {
                const w = cell as any;
                if (Math.hypot(x - w.x, y - w.y) < w.r + pr) return true;
                // 检查额外装饰圆
                if (w.extras) {
                    for (const ex of w.extras) {
                        if (Math.hypot(x - ex.x, y - ex.y) < ex.r + pr) return true;
                    }
                }
            } else if (cell === 2) {
                const cx = rc * ts + ts / 2;
                const cy = ry * ts + ts / 2;
                if (Math.abs(x - cx) < ts / 2 + pr && Math.abs(y - cy) < ts / 2 + pr) return true;
            }
        }
    }
    return false;
}

// =============================================
// 凶猛鱼敌人状态枚举
// =============================================
export type FishKind = 'piranha' | 'curious' | 'provoked' | 'rammer' | 'shoal';

export type FishEnemyState =
    | 'roam'        // 自由游弋
    | 'inspect'     // 好奇鱼转头观察
    | 'approach'    // 好奇鱼追随光源
    | 'detect'      // 发现目标（短暂停顿）
    | 'stalk'       // 悄悄靠近
    | 'circle'      // 在目标附近徘徊
    | 'lunge'       // 扑向目标（含蓄力起手）
    | 'bite'        // 撕咬
    | 'devour'      // 吞食
    | 'retreat'     // 慢慢撤退
    | 'flee'        // 迅速撤退（被光驱赶）
    | 'fear'        // 怕光后退（过渡状态）
    | 'hit'         // 被打中后逃跑
    | 'returning'   // 脱离仇恨后返回聚集点
    | 'stunned'     // 暂时眩晕，不会死亡
    | 'bound'       // 已绑但醒着，只能在绳长范围内挣扎
    | 'dying';      // 死亡动画（翻肚皮淘出）
// =============================================
// 凶猛鱼实体数据结构
// =============================================
export interface FishEnemy {
    /** Stable identity within a continuous chapter, used by saved rope references. */
    worldId?: number;
    kind: FishKind;
    stunFrames: number;
    stunUntil: number;
    bound: boolean;
    netGraceFrames: number;
    lightFrames: number;
    lightTargetX: number;
    lightTargetY: number;
    lightInterest?: 'rock' | 'diver';
    awareness?: number;
    schoolId?: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;          // 当前朝向角度
    targetAngle: number;    // 目标朝向角度
    state: FishEnemyState;
    stateTimer: number;     // 当前状态已持续帧数
    animTime: number;       // 动画时间（用于身体摆动）
    // 游弋相关
    roamTargetX: number;
    roamTargetY: number;
    roamTimer: number;
    // 徘徊相关
    circleAngle: number;    // 绕目标的当前角度
    circleRadius: number;   // 徘徊半径
    // 扑击相关
    lungeCharge: number;    // 蓄力进度 0~1
    // 撕咬相关
    biteCount: number;      // 已撕咬次数
    // 怕光相关
    fearTimer: number;      // 怕光持续计时
    fearDir: number;        // 逃跑方向角度
    // 被打相关
    hitFleeTimer: number;   // 被打后逃跑计时
    hitFleeDir: number;     // 被打后逃跑方向
    hitFleePhase: number;   // 逃跑路径阶段（用于多段折线躲避）
    hitFleeNextDirTimer: number; // 下次改变方向的计时
    // 死亡动画相关
    dyingTimer: number;     // 死亡动画计时
    dyingAlpha: number;     // 死亡淡出透明度（1→0）
    dyingRoll: number;      // 翻肚皮旋转角度（0→π）
    // 死亡/移除标记
    dead: boolean;
    // 状态变化提示图标（问号/感叹号）
    alertIcon: string;      // 图标内容：'?' | '!' | ''
    alertIconColor: string; // 图标颜色
    alertTimer: number;     // 图标显示剩余帧数
    // 聚集点归属（迷宫模式下有效；主线/竞技场默认为鱼自己的出生点）
    denX: number;           // 聚集点中心X
    denY: number;           // 聚集点中心Y
    denRadius: number;      // 聚集点活动半径
}

// =============================================
// 前方障碍物预判：检测前方一小段路径是否有墙
// =============================================
function hasWallAhead(fish: FishEnemy, angle: number, lookAhead: number): boolean {
    const steps = 4;
    for (let i = 1; i <= steps; i++) {
        const dist = (i / steps) * lookAhead;
        const nx = fish.x + Math.cos(angle) * dist;
        const ny = fish.y + Math.sin(angle) * dist;
        if (checkCollisionLocal(nx, ny)) return true;
    }
    return false;
}

// =============================================
// 凶猛鱼配置常量（从 CONFIG 读取）
// =============================================
const CFG = () => CONFIG.fishEnemy;

// =============================================
// 工厂函数：创建一条凶猛鱼
// =============================================
export function createFishEnemy(x: number, y: number, denX?: number, denY?: number, denRadius?: number, kind: FishKind = 'piranha'): FishEnemy {
    const angle = Math.random() * Math.PI * 2;
    return {
        kind, lightFrames: 0, lightTargetX: x, lightTargetY: y,
        stunFrames: 0, stunUntil: 0, bound: false, netGraceFrames: 0,
        x, y,
        vx: Math.cos(angle) * 0.5,
        vy: Math.sin(angle) * 0.5,
        angle,
        targetAngle: angle,
        state: 'roam',
        stateTimer: 0,
        animTime: Math.random() * Math.PI * 2,
        roamTargetX: x,
        roamTargetY: y,
        roamTimer: 0,
        circleAngle: Math.random() * Math.PI * 2,
        circleRadius: CFG().circleRadius,
        lungeCharge: 0,
        biteCount: 0,
        fearTimer: 0,
        fearDir: 0,
        hitFleeTimer: 0,
        hitFleeDir: 0,
        hitFleePhase: 0,
        hitFleeNextDirTimer: 0,
        dyingTimer: 0,
        dyingAlpha: 1,
        dyingRoll: 0,
        dead: false,
        alertIcon: '',
        alertIconColor: '#fff',
        alertTimer: 0,
        denX: denX !== undefined ? denX : x,
        denY: denY !== undefined ? denY : y,
        denRadius: denRadius !== undefined ? denRadius : (CONFIG.maze.denRadius || 600),
    };
}

let nextSchoolId = 1;

export function createFishSchool(x: number, y: number, count = 7): FishEnemy[] {
    const schoolId = nextSchoolId++;
    const fishes: FishEnemy[] = [];
    for (let i = 0; i < Math.min(12, count); i++) {
        const angle = i * 2.39996;
        const radius = 7 + Math.sqrt(i) * 13;
        const px = x + Math.cos(angle) * radius, py = y + Math.sin(angle) * radius;
        if (checkCollisionLocal(px, py)) continue;
        const fish = createFishEnemy(px, py, x, y, 220, 'shoal');
        fish.schoolId = schoolId;
        fish.angle = fish.targetAngle = -.2 + i * .06;
        fishes.push(fish);
    }
    return fishes;
}

// =============================================
// 安全生成位置：在玩家周围找一个不在墙里的水中位置
// =============================================
export function findSafeSpawnPosition(centerX: number, centerY: number): { x: number; y: number } {
    const minDist = 200;
    const maxDist = 400;
    // 最多尝试 30 次，找到不碰墙的位置
    for (let attempt = 0; attempt < 30; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = minDist + Math.random() * (maxDist - minDist);
        const x = centerX + Math.cos(angle) * dist;
        const y = centerY + Math.sin(angle) * dist;
        // 迷宫模式不需要 y > 60 的限制
        const yOk = isMazeMode() ? true : y > 60;
        if (yOk && !checkCollisionLocal(x, y)) {
            return { x, y };
        }
    }
    // 兜底：直接在玩家正右方 300px
    return { x: centerX + 300, y: centerY };
}

/** Spawn a test fish in reachable water, including the polygonal rock trial. */
export function findVisibleFishSpawnPosition(): { x: number; y: number } | null {
    for (const distance of [145, 205, 95, 55]) {
        for (const offset of [0, .24, -.24, .5, -.5, .9, -.9, 1.5, -1.5, Math.PI]) {
            const angle = player.angle + offset;
            const x = player.x + Math.cos(angle) * distance, y = player.y + Math.sin(angle) * distance;
            if (!checkCollisionLocal(x, y) && isLineOfSight(player.x, player.y, x, y, distance + 1) &&
                !state.fishEnemies.some(fish => Math.hypot(x - fish.x, y - fish.y) < 36)) return { x, y };
        }
    }
    return null;
}

// =============================================
// 迷宫模式专用：在指定聚集点附近找一个安全出生点
// =============================================
export function findMazeFishSpawnPosition(denX?: number, denY?: number, denRadius?: number): { x: number; y: number } {
    const maze = state.mazeRescue;
    if (!maze) return { x: 0, y: 0 };
    const ts = maze.mazeTileSize;
    const wallThick = CONFIG.maze.wallThickness || 5;

    // 指定了聚集点：在聚集点半径内找一个不碰墙的通道格
    if (denX !== undefined && denY !== undefined && denRadius !== undefined) {
        for (let attempt = 0; attempt < 50; attempt++) {
            const ang = Math.random() * Math.PI * 2;
            const dist = Math.random() * denRadius;
            const x = denX + Math.cos(ang) * dist;
            const y = denY + Math.sin(ang) * dist;
            const r = Math.floor(y / ts);
            const c = Math.floor(x / ts);
            if (r < wallThick || r >= maze.mazeRows - wallThick) continue;
            if (c < wallThick || c >= maze.mazeCols - wallThick) continue;
            if (maze.mazeMap[r] && !maze.mazeMap[r][c] && !checkCollisionMazeLocal(x, y)) {
                return { x, y };
            }
        }
        // 兑底：就在聚集点中心
        return { x: denX, y: denY };
    }

    // 未指定聚集点（兼容旧逻辑）：在地图中下部区域随机找位置
    const minRow = Math.floor(maze.mazeRows * 0.3);
    const maxRow = maze.mazeRows - wallThick - 1;
    const minCol = wallThick + 1;
    const maxCol = maze.mazeCols - wallThick - 1;
    for (let attempt = 0; attempt < 50; attempt++) {
        const r = minRow + Math.floor(Math.random() * (maxRow - minRow));
        const c = minCol + Math.floor(Math.random() * (maxCol - minCol));
        if (maze.mazeMap[r] && !maze.mazeMap[r][c]) {
            const x = c * ts + ts / 2;
            const y = r * ts + ts / 2;
            const distToSpawn = Math.hypot(x - maze.exitX, y - (wallThick + 1) * ts);
            if (distToSpawn > ts * 8) {
                return { x, y };
            }
        }
    }
    return { x: maze.npcInitX + 200, y: maze.npcInitY };
}

// =============================================
// 迷宫模式专用：为当前局迷宫生成食人鱼聚集点列表
// 每个聚集点：一个洞室中心 + 活动半径 + 附近的骷髅装饰
// =============================================
export function generateFishDens(): { x: number; y: number; radius: number; skulls: any[] }[] {
    const maze = state.mazeRescue;
    if (!maze) return [];
    const mazeCfg = CONFIG.maze;
    const ts = maze.mazeTileSize;
    const wallThick = mazeCfg.wallThickness || 5;

    const denCountMin = mazeCfg.denCountMin || 2;
    const denCountMax = mazeCfg.denCountMax || 3;
    const denCount = denCountMin + Math.floor(srand() * (denCountMax - denCountMin + 1));
    const denRadius = mazeCfg.denRadius || 600;
    const minDistToSpawn = mazeCfg.denMinDistToSpawn || 2000;
    const minDistBetween = mazeCfg.denMinDistBetween || 1800;
    const mustCoverCritical = mazeCfg.denMustCoverCriticalPath !== false;

    // 玩家出生点：迷宫顶部洞口内侧
    const spawnX = maze.exitX;
    const spawnY = (wallThick + 1) * ts + ts / 2;

    const dens: { x: number; y: number; radius: number; skulls: any[] }[] = [];

    // === 策略：先尝试在“关键路径”（出生点→NPC）附近放一个，再随机擒其它 ===
    if (mustCoverCritical && denCount > 0) {
        // 在出生点→NPC的连线上取 0.45~0.75 区间的一个点，偏离一点
        const t = 0.45 + srand() * 0.3;
        const mx = spawnX + (maze.npcInitX - spawnX) * t;
        const my = spawnY + (maze.npcInitY - spawnY) * t;
        const pos = findNearbyOpenCell(maze, mx, my, 600);
        if (pos && Math.hypot(pos.x - spawnX, pos.y - spawnY) > minDistToSpawn) {
            dens.push({ x: pos.x, y: pos.y, radius: denRadius, skulls: [] });
        }
    }

    // === 填充剩余聚集点：随机选取，确保离出生点和其它聚集点都有足够距离 ===
    const maxRow = maze.mazeRows - wallThick - 1;
    const minRow = wallThick + 1;
    const maxCol = maze.mazeCols - wallThick - 1;
    const minCol = wallThick + 1;
    let outerAttempts = 0;
    while (dens.length < denCount && outerAttempts < 200) {
        outerAttempts++;
        const r = minRow + Math.floor(srand() * (maxRow - minRow));
        const c = minCol + Math.floor(srand() * (maxCol - minCol));
        if (!maze.mazeMap[r] || maze.mazeMap[r][c]) continue;
        const x = c * ts + ts / 2;
        const y = r * ts + ts / 2;
        if (Math.hypot(x - spawnX, y - spawnY) < minDistToSpawn) continue;
        let tooClose = false;
        for (const d of dens) {
            if (Math.hypot(x - d.x, y - d.y) < minDistBetween) { tooClose = true; break; }
        }
        if (tooClose) continue;
        dens.push({ x, y, radius: denRadius, skulls: [] });
    }

    // === 为每个聚集点生成骷髅装饰 ===
    const skullMin = mazeCfg.denSkullCountMin || 4;
    const skullMax = mazeCfg.denSkullCountMax || 8;
    const skullSearchRatio = mazeCfg.denSkullSearchRadiusRatio || 0.9;
    for (const den of dens) {
        const skullCount = skullMin + Math.floor(srand() * (skullMax - skullMin + 1));
        const searchR = den.radius * skullSearchRatio;
        // 从聚集点附近的 mazeWalls 中随机选 skullCount 块岩石，把骷髅贴在岩石外缘
        const candidates: any[] = [];
        for (const w of maze.mazeWalls) {
            if (!w) continue;
            const d = Math.hypot(w.x - den.x, w.y - den.y);
            if (d <= searchR && d > 40) candidates.push(w);
        }
        // 打乱
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(srand() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        const pick = candidates.slice(0, Math.min(skullCount, candidates.length));
        for (const w of pick) {
            // 骷髅位置：岩石外缘，沿“从岩石中心指向聚集点外侧”的方向（暴露在聚集点这一侧，以便玩家能看见）
            const dx = den.x - w.x;
            const dy = den.y - w.y;
            const dLen = Math.hypot(dx, dy) || 1;
            // 将骷髅放在岩石边缘、面向聚集点一侧，加一点角度扰动
            const jitter = (srand() - 0.5) * 0.6;
            const angleOnRock = Math.atan2(dy, dx) + jitter;
            const offsetR = (w.r || 30) * 0.85;
            const skX = w.x + Math.cos(angleOnRock) * offsetR;
            const skY = w.y + Math.sin(angleOnRock) * offsetR;
            den.skulls.push({
                x: skX,
                y: skY,
                angle: angleOnRock,
                size: 12 + srand() * 8,
                seed: srand() * 1000,
            });
        }
    }

    return dens;
}

// 辅助：从给定点出发，找最近的一个通道格子
// =============================================
function findNearbyOpenCell(maze: any, cx: number, cy: number, maxDist: number): { x: number; y: number } | null {
    const ts = maze.mazeTileSize;
    const wallThick = CONFIG.maze.wallThickness || 5;
    const startR = Math.floor(cy / ts);
    const startC = Math.floor(cx / ts);
    const maxSteps = Math.ceil(maxDist / ts);
    for (let radius = 0; radius <= maxSteps; radius++) {
        for (let dr = -radius; dr <= radius; dr++) {
            for (let dc = -radius; dc <= radius; dc++) {
                if (Math.abs(dr) !== radius && Math.abs(dc) !== radius) continue;
                const r = startR + dr;
                const c = startC + dc;
                if (r < wallThick || r >= maze.mazeRows - wallThick) continue;
                if (c < wallThick || c >= maze.mazeCols - wallThick) continue;
                if (maze.mazeMap[r] && !maze.mazeMap[r][c]) {
                    return { x: c * ts + ts / 2, y: r * ts + ts / 2 };
                }
            }
        }
    }
    return null;
}
// =============================================
// 平滑角度插值（最短路径）
// =============================================
function lerpAngle(current: number, target: number, factor: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * factor;
}

function isLampActive() {
    return state.flashlightOn && (activeWorld() ? (world()?.wet || 0) > .3 : isMazeMode() || state.screen === 'fishArena' || player.y > 600);
}

function flashlightExposure(fish: FishEnemy, threshold: number, maxDistance = CONFIG.lightRange): number {
    if (!isLampActive()) return 0;
    const torch = getPlayerTorch();
    const dx = fish.x - torch.x, dy = fish.y - torch.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= CONFIG.lightRange || dist > maxDistance) return 0;
    const halfFov = CONFIG.fov * Math.PI / 360;
    const angle = Math.atan2(dy, dx) - torch.angle;
    const diff = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    if (diff >= halfFov) return 0;
    const brightness = (1 - dist / CONFIG.lightRange) * (1 - diff / halfFov);
    return brightness >= threshold && isLineOfSight(torch.x, torch.y, fish.x, fish.y, maxDistance) ? brightness : 0;
}

function isFlashlightHittingFish(fish: FishEnemy): boolean {
    const { lightFearThreshold, lightFearMaxDistance } = CFG();
    return flashlightExposure(fish, lightFearThreshold, lightFearMaxDistance || CONFIG.lightRange) > 0;
}

/** The centre of the beam can light a surface even while the fish is outside the cone. */
function illuminatedRockSpot(): RockPoint | null {
    if (!isLampActive()) return null;
    const torch = getPlayerTorch();
    const ux = Math.cos(torch.angle), uy = Math.sin(torch.angle);
    const range = Math.min(CONFIG.lightRange * .76, CFG().curious.glowRange);
    const maze = state.mazeRescue;
    let hit = range;
    const terrain=getKarstTerrain(isMazeMode()?maze:null);
    if(terrain)hit=karstRay(terrain,torch.x,torch.y,ux,uy,range).distance;
    else if (isMazeMode() && maze?.caveRockRoom) {
        for (const wall of maze.mazeWalls) hit = rayHitsRock(wall, torch.x, torch.y, ux, uy, hit);
    } else {
        const { map, tileSize } = getActiveMapContext();
        // Test actual beam contact along the ray without the fish collision radius.
        // The scan is shared by fish in this frame.
        for (let d = 8; d < range; d += 8) {
            const x = torch.x + ux * d, y = torch.y + uy * d;
            const r = Math.floor(y / tileSize), c = Math.floor(x / tileSize);
            const cell = map[r]?.[c];
            if (cell === 2 || (cell && typeof cell === 'object' && Math.hypot(x - cell.x, y - cell.y) < cell.r)) {
                hit = d;
                break;
            }
        }
    }
    if (hit < 48 || hit >= range) return null;
    // Keep the destination in the lit water next to the surface, with clearance to turn.
    const x = torch.x + ux * (hit - 30), y = torch.y + uy * (hit - 30);
    return checkCollisionLocal(x, y) ? null : { x, y };
}

function updateCuriousFish(fish: FishEnemy, getGlow: () => RockPoint | null) {
    const cfg = CFG().curious;
    const nearby = Math.hypot(fish.x - player.x, fish.y - player.y) < CONFIG.lightRange;
    const sampleGlow = nearby && fish.stateTimer % 8 === 1 ? getGlow() : null;
    const seesGlow = sampleGlow && isLineOfSight(fish.x, fish.y, sampleGlow.x, sampleGlow.y, cfg.glowInterest);
    const lit = !seesGlow && flashlightExposure(fish, cfg.lightThreshold) > 0;
    if (seesGlow || lit) {
        // Brief direct illumination shouldn't tear the fish away from a spot it is already examining.
        if (seesGlow || fish.lightInterest !== 'rock' || fish.lightFrames < cfg.memoryFrames - 17) {
            fish.lightTargetX = seesGlow ? sampleGlow.x : player.x;
            fish.lightTargetY = seesGlow ? sampleGlow.y : player.y;
            fish.lightInterest = seesGlow ? 'rock' : 'diver';
            fish.lightFrames = cfg.memoryFrames;
        } else fish.lightFrames--;
        if (fish.state === 'roam') {
            fish.state = 'inspect';
            fish.stateTimer = 0;
            fish.alertIcon = '?';
            fish.alertIconColor = '#c3f5cc';
            fish.alertTimer = cfg.noticeFrames + 15;
        }
    } else if (fish.lightFrames > 0 && --fish.lightFrames === 0) {
        fish.state = 'roam';
        fish.roamTimer = 0;
        fish.lightInterest = undefined;
    }
    if (fish.state === 'roam') {
        updateRoam(fish, CFG());
        return;
    }
    const dx = fish.lightTargetX - fish.x, dy = fish.lightTargetY - fish.y;
    const bearing = Math.atan2(dy, dx);
    const standOff = fish.lightInterest === 'rock' ? 18 : cfg.standOff;
    if (fish.state === 'inspect' && fish.stateTimer >= cfg.noticeFrames) fish.state = 'approach';
    if (fish.state === 'approach' && Math.hypot(dx, dy) > standOff) {
        const beat = Math.sin(fish.animTime * 2.25);
        let heading = bearing + beat * .15;
        if (hasWallAhead(fish, heading, 24)) {
            const turn = heading + .64;
            heading = hasWallAhead(fish, turn, 24) ? heading - .64 : turn;
        }
        moveToward(fish, fish.x + Math.cos(heading) * 30, fish.y + Math.sin(heading) * 30,
            cfg.speed + .48 * beat, .082);
    } else {
        fish.angle = lerpAngle(fish.angle, bearing, .09);
        fish.vx *= .85;
        fish.vy *= .85;
    }
}

function updateProvokedFish(fish: FishEnemy) {
    const cfg = CFG().provoked;
    if (fish.state === 'retreat') {
        updateRetreat(fish, { turnSpeedRoam: .085, retreatDuration: cfg.recoverFrames });
        return;
    }
    const exposure = flashlightExposure(fish, cfg.lightThreshold);
    fish.lightFrames = exposure > 0 ? fish.lightFrames + .89 + exposure * .5 : Math.max(0, fish.lightFrames - 1.3);
    if (fish.lightFrames >= cfg.exposureFrames) {
        fish.state = 'lunge';
        fish.stateTimer = 0;
        fish.lungeCharge = 0;
        fish.lightFrames = 0;
        fish.lightTargetX = player.x;
        fish.lightTargetY = player.y;
        fish.alertIcon = '!';
        fish.alertIconColor = '#ff996d';
        fish.alertTimer = cfg.chargeFrames;
        return;
    }
    updateRoam(fish, CFG());
}

function updateRammer(fish: FishEnemy) {
    const profile = CFG().rammer;
    const dx = player.x - fish.x, dy = player.y - fish.y;
    const distance = Math.hypot(dx, dy);
    const seesPlayer = distance < profile.noticeRange && isLineOfSight(fish.x, fish.y, player.x, player.y, profile.noticeRange);
    const lit = flashlightExposure(fish, profile.lightThreshold) > 0;
    const splash = seesPlayer && Math.hypot(player.vx, player.vy) > 1.65 && distance < 150;
    fish.awareness = lit || splash ? profile.lingerFrames : Math.max(0, (fish.awareness || 0) - 1);
    if (fish.state === 'retreat') {
        if (fish.stateTimer < 18) {
            fish.vx = fish.vx * .78 - Math.cos(fish.angle) * .32;
            fish.vy = fish.vy * .78 - Math.sin(fish.angle) * .32;
            return;
        }
        const side = Math.sin(fish.circleAngle) < 0 ? -1 : 1;
        const bearing = Math.atan2(fish.y - player.y, fish.x - player.x) + side * .6;
        const tx = player.x + Math.cos(bearing) * 118, ty = player.y + Math.sin(bearing) * 118;
        if (!hasWallAhead(fish, Math.atan2(ty - fish.y, tx - fish.x), 28)) moveToward(fish, tx, ty, 1.8, .07);
        else { fish.angle += side * .08; fish.vx *= .87; fish.vy *= .87; }
        if (fish.stateTimer >= profile.recoverFrames) { fish.state = 'roam'; fish.stateTimer = 0; fish.lightFrames = 0; }
        return;
    }
    if (fish.state === 'lunge') {
        if (fish.lungeCharge < 1) {
            fish.lungeCharge = Math.min(1, fish.stateTimer / profile.chargeFrames);
            if (fish.lungeCharge < .78 && seesPlayer) { fish.lightTargetX = player.x; fish.lightTargetY = player.y; }
            const aim = Math.atan2(fish.lightTargetY - fish.y, fish.lightTargetX - fish.x);
            const coil = Math.sin(fish.lungeCharge * Math.PI);
            fish.angle = lerpAngle(fish.angle, aim + Math.sin(fish.circleAngle) * coil * .4, .17);
            if (fish.lungeCharge >= 1) fish.angle = aim;
            fish.vx *= .72; fish.vy *= .72;
            return;
        }
        const elapsed = Math.max(0, fish.stateTimer - profile.chargeFrames);
        const speed = profile.speed * Math.min(1, .65 + elapsed * .12) * Math.max(.45, 1 - Math.max(0, elapsed - 17) * .035);
        const vx = Math.cos(fish.angle) * speed, vy = Math.sin(fish.angle) * speed;
        if (tryFishBump(fish, vx, vy)) {
            fish.state = 'retreat'; fish.stateTimer = 0; fish.lightFrames = 0;
            return;
        }
        if (elapsed >= profile.lungeFrames || hasWallAhead(fish, fish.angle, speed + 8)) {
            fish.state = 'retreat'; fish.stateTimer = 0;
            fish.vx *= -.16; fish.vy *= -.16;
            return;
        }
        fish.vx = vx; fish.vy = vy;
        return;
    }
    fish.lightFrames = lit || splash ? fish.lightFrames + 1 : Math.max(0, fish.lightFrames - 1);
    if (fish.lightFrames >= profile.exposureFrames && seesPlayer) {
        fish.state = 'lunge'; fish.stateTimer = 0; fish.lungeCharge = 0;
        fish.lightTargetX = player.x; fish.lightTargetY = player.y;
        fish.alertIcon = '!'; fish.alertIconColor = '#e2ce90'; fish.alertTimer = profile.chargeFrames;
    } else if (distance < 48 && seesPlayer) {
        moveToward(fish, fish.x - dx * 1.8, fish.y - dy * 1.8, 2.6, .12);
    } else if (fish.awareness && seesPlayer) {
        const bearing = Math.atan2(dy, dx) + .8 * Math.sin(fish.circleAngle);
        moveToward(fish, player.x - Math.cos(bearing) * 95, player.y - Math.sin(bearing) * 95, 1.65, .065);
    } else updateRoam(fish, CFG());
}

interface SchoolContext { x: number; y: number; vx: number; vy: number; alarm: boolean; members: FishEnemy[] }

function schoolContext(members: FishEnemy[]): SchoolContext {
    const free = members.filter(fish => getRopeContact(fish)?.kind !== 'snag');
    const moving = free.length ? free : members;
    const count = moving.length;
    return {
        x: moving.reduce((sum, f) => sum + f.x, 0) / count,
        y: moving.reduce((sum, f) => sum + f.y, 0) / count,
        vx: moving.reduce((sum, f) => sum + f.vx, 0) / count,
        vy: moving.reduce((sum, f) => sum + f.vy, 0) / count,
        alarm: moving.some(f => Math.hypot(f.x - player.x, f.y - player.y) < (Math.hypot(player.vx, player.vy) > 1.65 ? 145 : 48) &&
            isLineOfSight(f.x, f.y, player.x, player.y, 145) || flashlightExposure(f, CFG().shoal.lightThreshold) > 0),
        members: moving,
    };
}

function updateShoalFish(fish: FishEnemy, group: SchoolContext) {
    const profile = CFG().shoal;
    if (group.alarm) fish.fearTimer = profile.regroupFrames;
    else fish.fearTimer = Math.max(0, fish.fearTimer - 1);
    let tx: number, ty: number;
    if (fish.fearTimer > 0) {
        const angle = Math.atan2(fish.y - player.y, fish.x - player.x) + Math.sin(fish.animTime + fish.circleAngle) * .32;
        tx = fish.x + Math.cos(angle) * 70;
        ty = fish.y + Math.sin(angle) * 70;
        fish.state = 'flee';
    } else {
        const drift = fish.animTime * .08 + fish.circleAngle;
        tx = group.x + group.vx * 20 + Math.cos(drift) * 32 + (fish.denX - group.x) * .15;
        ty = group.y + group.vy * 20 + Math.sin(drift) * 23 + (fish.denY - group.y) * .15;
        fish.state = 'roam';
    }
    for (const other of group.members) {
        if (other === fish) continue;
        const dx = fish.x - other.x, dy = fish.y - other.y, distance = Math.hypot(dx, dy);
        if (distance > .01 && distance < 19) { tx += dx / distance * (19 - distance) * 2; ty += dy / distance * (19 - distance) * 2; }
    }
    let heading = Math.atan2(ty - fish.y, tx - fish.x);
    if (hasWallAhead(fish, heading, 20)) {
        const side = Math.sin(fish.circleAngle) > 0 ? 1 : -1;
        heading += side * 1.0;
        if (hasWallAhead(fish, heading, 18)) heading += side * .8;
    }
    const speed = (fish.fearTimer > 0 ? profile.fleeSpeed : profile.speed) * (.9 + .12 * Math.sin(fish.animTime + fish.circleAngle));
    moveToward(fish, fish.x + Math.cos(heading) * 45, fish.y + Math.sin(heading) * 45, speed, fish.fearTimer > 0 ? .15 : .085);
}

// =============================================
// 主更新函数：更新单条凶猛鱼的 AI
// =============================================
export function updateFishEnemy(fish: FishEnemy, dt: number, getGlow = illuminatedRockSpot, school?: SchoolContext) {
    if(activeWorld() && !fish.bound && (Math.abs(fish.x-player.x)>1150 || Math.abs(fish.y-player.y)>900)) return;
    if (fish.dead) return;
    const supported = fish.kind === 'piranha' || fish.kind === 'curious';
    const before = supported ? beginFishSwimStep(fish) : null;
    try { updateFishEnemyStep(fish, dt, getGlow, school); }
    finally {
        if (before) {
            const contact = getRopeContact(fish), task = state.interaction.task;
            const held = task?.phase === 'perform' && (task.target?.fish === fish || task.anchor?.fish === fish);
            finishFishSwimStep(fish, before, dt, !!held || !!contact && contact.kind !== 'glide' || activeWorld() && fish.y <= world()!.surfaceY + 8);
        }
    }
}
function updateFishEnemyStep(fish: FishEnemy, dt: number, getGlow: typeof illuminatedRockSpot, school?: SchoolContext) {
    if(activeWorld() && stepAirFish(fish)) return;
    if (fish.dead) return;
    if (fish.state === 'dying') stunFish(fish); // Compatibility: legacy death state becomes temporary stun.
    if (stepFishCaptivity(fish, applyMovement)) return;
    const held = state.interaction.task;
    if (held?.kind === 'stun' && held.phase === 'perform' && held.target?.fish === fish &&
        Math.hypot(player.x - held.point.x, player.y - held.point.y) <= CONFIG.fishInteraction.handReach + 3) {
        fish.animTime += .025;
        applyMovement(fish, { x: 0, y: 0 });
        return;
    }

    const cfg = CFG();
    fish.stateTimer++;
    fish.animTime += 0.08;
    const contact = getRopeContact(fish);
    if (contact && contact.kind !== 'glide') {
        const wriggle = Math.sin(contact.phase * .66) * 5;
        applyMovement(fish, { x: -contact.nx * 1.8 - contact.ny * wriggle, y: -contact.ny * 1.8 + contact.nx * wriggle });
        return;
    }

    // --- 检测手电筒照射（任何状态下都优先响应，除非已在逃跑）---
    if (fish.kind === 'piranha' && fish.state !== 'flee' && fish.state !== 'fear') {
        if (isFlashlightHittingFish(fish)) {
            // 进入怕光状态
            const dx = fish.x - player.x;
            const dy = fish.y - player.y;
            fish.fearDir = Math.atan2(dy, dx); // 远离玩家方向
            fish.state = 'fear';
            fish.stateTimer = 0;
            fish.fearTimer = cfg.fearDuration;
            // 显示感叹号提示（蓝白色，表示被光惊吓）
            fish.alertIcon = '!';
            fish.alertIconColor = '#aaddff';
            fish.alertTimer = 40;
            return;
        }
    }

    // 衰减状态提示图标
    if (fish.alertTimer > 0) fish.alertTimer--;

    if (fish.kind === 'rammer') {
        updateRammer(fish);
    } else if (fish.kind === 'shoal') {
        updateShoalFish(fish, school || schoolContext([fish]));
    } else if (fish.kind === 'curious') {
        updateCuriousFish(fish, getGlow);
    } else switch (fish.state) {
        case 'roam':      if (fish.kind === 'provoked') updateProvokedFish(fish); else updateRoam(fish, cfg); break;
        case 'detect':    updateDetect(fish, cfg);    break;
        case 'stalk':     updateStalk(fish, cfg);     break;
        case 'circle':    updateCircle(fish, cfg);    break;
        case 'lunge':     if (fish.kind === 'provoked') updateProvokedLunge(fish, cfg); else updateLunge(fish, cfg); break;
        case 'bite':      updateBite(fish, cfg);      break;
        case 'devour':    updateDevour(fish, cfg);    break;
        case 'retreat':   if (fish.kind === 'provoked') updateProvokedFish(fish); else updateRetreat(fish, cfg); break;
        case 'flee':      updateFlee(fish, cfg);      break;
        case 'fear':      updateFear(fish, cfg);      break;
        case 'hit':       updateHit(fish, cfg);       break;
        case 'returning': updateReturning(fish, cfg); break;
    }

    // 普通鱼保持距离；困网和绑缚鱼由各自状态处理。
    keepFishDistance(fish);
    // 应用速度并做碰撞检测
    const ropeContact = applyMovement(fish);
    if (ropeContact && ropeContact !== 'glide') {
        if (fish.state === 'lunge') {
            fish.state = 'retreat';
            fish.stateTimer = 0;
            fish.lungeCharge = 0;
        } else if (fish.state === 'roam') fish.roamTimer = 0;
    }
}

// =============================================
// 各状态更新函数
// =============================================

/** 自由游弋：在聚集点附近随机选取目标点缓慢游动 */
function updateRoam(fish: FishEnemy, cfg: any) {
    fish.roamTimer--;
    // 默认以聚集点为中心取新目标；如果当前位置已经离家太远（比如之前被驱过），则直接指向聚集点中心
    const distFromDen = Math.hypot(fish.x - fish.denX, fish.y - fish.denY);
    if (fish.roamTimer <= 0) {
        if (distFromDen > fish.denRadius * 1.1) {
            // 先向家方向缓慢回偏
            const back = Math.atan2(fish.denY - fish.y, fish.denX - fish.x);
            const wobble = (Math.random() - 0.5) * Math.PI * 0.4;
            const step = 120 + Math.random() * 150;
            fish.roamTargetX = fish.x + Math.cos(back + wobble) * step;
            fish.roamTargetY = fish.y + Math.sin(back + wobble) * step;
        } else {
            // 在聚集点活动半径内随机选一点
            const ang = Math.random() * Math.PI * 2;
            const dist = Math.random() * fish.denRadius;
            fish.roamTargetX = fish.denX + Math.cos(ang) * dist;
            fish.roamTargetY = fish.denY + Math.sin(ang) * dist;
        }
        fish.roamTimer = 120 + Math.random() * 180;
    }

    // 向目标缓慢游动
    moveToward(fish, fish.roamTargetX, fish.roamTargetY, cfg.roamSpeed, cfg.turnSpeedRoam);

    // Only the piranha starts a predatory approach during its patrol.
    if (fish.kind !== 'piranha') return;
    // 检测玩家是否进入感知范围
    const distToPlayer = Math.hypot(player.x - fish.x, player.y - fish.y);
    if (distToPlayer < cfg.detectRange) {
        fish.state = 'detect';
        fish.stateTimer = 0;
        return;
    }

    // 玩家过近：立刻逃跑（鱼很灵敏，不会被近身）
    if (distToPlayer < cfg.safeDistance) {
        startHitFlee(fish, cfg);
    }
}

/** 发现目标：短暂停顿，表现出"注意到了"的感觉 */
function updateDetect(fish: FishEnemy, cfg: any) {
    // 停下来，朝向玩家
    const dx = player.x - fish.x;
    const dy = player.y - fish.y;
    fish.targetAngle = Math.atan2(dy, dx);
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, 0.05);
    fish.vx *= 0.85;
    fish.vy *= 0.85;

    if (fish.stateTimer >= cfg.detectPauseDuration) {
        fish.state = 'stalk';
        fish.stateTimer = 0;
        // 发现目标：显示问号提示（黄色）
        fish.alertIcon = '?';
        fish.alertIconColor = '#ffdd44';
        fish.alertTimer = 45;
    }
}

/** 悄悄靠近：缓慢向玩家移动，保持一定距离 */
function updateStalk(fish: FishEnemy, cfg: any) {
    const dx = player.x - fish.x;
    const dy = player.y - fish.y;
    const dist = Math.hypot(dx, dy);

    // 离家太远：脱离仇恨，回家
    const leash = (CONFIG.maze.denLeashDistance || 1400);
    const distFromDen = Math.hypot(fish.x - fish.denX, fish.y - fish.denY);
    if (distFromDen > leash) {
        startReturning(fish);
        return;
    }

    // 玩家跑远了，重新进入游弋
    if (dist > cfg.detectRange * 1.5) {
        fish.state = 'roam';
        fish.stateTimer = 0;
        return;
    }

    // 玩家过近：立刻逃跑（鱼很灵敏，不会被近身）
    if (dist < cfg.safeDistance) {
        startHitFlee(fish, cfg);
        return;
    }

    // 靠近到徘徊距离后，切换到徘徊
    if (dist < cfg.circleRadius + 20) {
        fish.state = 'circle';
        fish.stateTimer = 0;
        fish.circleAngle = Math.atan2(fish.y - player.y, fish.x - player.x);
        return;
    }

    moveToward(fish, player.x, player.y, cfg.stalkSpeed, cfg.turnSpeedStalk);
}

/** 在玩家附近徘徊：绕着玩家转圈，伺机扑击 */
function updateCircle(fish: FishEnemy, cfg: any) {
    const dist = Math.hypot(player.x - fish.x, player.y - fish.y);

    // 离家太远：脱离仇恨，回家
    const leash = (CONFIG.maze.denLeashDistance || 1400);
    const distFromDen = Math.hypot(fish.x - fish.denX, fish.y - fish.denY);
    if (distFromDen > leash) {
        startReturning(fish);
        return;
    }

    // 玩家跑远了
    if (dist > cfg.detectRange * 1.5) {
        fish.state = 'roam';
        fish.stateTimer = 0;
        return;
    }

    // 玩家过近：立刻逃跑（鱼很灵敏，不会被近身）
    if (dist < cfg.safeDistance) {
        startHitFlee(fish, cfg);
        return;
    }

    // 绕圈移动
    fish.circleAngle += cfg.circleSpeed;
    const targetX = player.x + Math.cos(fish.circleAngle) * fish.circleRadius;
    const targetY = player.y + Math.sin(fish.circleAngle) * fish.circleRadius;
    moveToward(fish, targetX, targetY, cfg.circleSpeed * 60, cfg.turnSpeedCircle);

    // 徘徊一段时间后发动扑击
    if (fish.stateTimer >= cfg.circleBeforeLunge) {
        fish.state = 'lunge';
        fish.stateTimer = 0;
        fish.lungeCharge = 0;
        // 即将扑击：显示感叹号提示（红色）
        fish.alertIcon = '!';
        fish.alertIconColor = '#ff3322';
        fish.alertTimer = 35;
    }
}/** 扑向目标：先蓄力（眼睛发光起手），再高速冲刺 */
function updateLunge(fish: FishEnemy, cfg: any) {
    const dx = player.x - fish.x;
    const dy = player.y - fish.y;
    const dist = Math.hypot(dx, dy);

    // 离家太远：立刻放弃扑击，脱离仇恨回家
    const leash = (CONFIG.maze.denLeashDistance || 1400);
    const distFromDen = Math.hypot(fish.x - fish.denX, fish.y - fish.denY);
    if (distFromDen > leash) {
        startReturning(fish);
        return;
    }

    if (fish.lungeCharge < 1) {
        fish.lungeCharge = Math.min(1, fish.lungeCharge + 1 / cfg.lungeChargeDuration);
        fish.targetAngle = Math.atan2(dy, dx);
        fish.angle = lerpAngle(fish.angle, fish.targetAngle, .15);
        fish.vx *= .7;
        fish.vy *= .7;
        return;
    }

    fish.vx = Math.cos(fish.angle) * cfg.lungeSpeed;
    fish.vy = Math.sin(fish.angle) * cfg.lungeSpeed;
    if (dist < cfg.biteRange && !netWillHoldLunge(fish)) {
        startBite(fish);
    } else if (fish.stateTimer >= cfg.lungeMaxDuration) {
        fish.state = 'circle';
        fish.stateTimer = 0;
    }
}

function updateProvokedLunge(fish: FishEnemy, cfg: ReturnType<typeof CFG>) {
    const profile = cfg.provoked;
    if (Math.hypot(fish.x - fish.denX, fish.y - fish.denY) > CONFIG.maze.denLeashDistance) {
        startReturning(fish);
        return;
    }
    const dx = player.x - fish.x, dy = player.y - fish.y;
    const distance = Math.hypot(dx, dy);
    const side = Math.sin(fish.circleAngle) < 0 ? -1 : 1;
    if (fish.lungeCharge < 1) {
        const charge = fish.lungeCharge = Math.min(1, fish.stateTimer / profile.chargeFrames);
        // This eel curls away from the beam before aiming at where the diver is moving.
        // Losing sight preserves the last visible aim point instead of following through stone.
        if (charge < .82 && fish.stateTimer % 4 === 1 &&
            isLineOfSight(fish.x, fish.y, player.x, player.y, profile.trackRange)) {
            const lead = Math.min(18, distance / profile.speed);
            const tx = player.x + player.vx * lead, ty = player.y + player.vy * lead;
            const clear = isLineOfSight(fish.x, fish.y, tx, ty, profile.trackRange);
            fish.lightTargetX = clear ? tx : player.x;
            fish.lightTargetY = clear ? ty : player.y;
        }
        const aim = Math.atan2(fish.lightTargetY - fish.y, fish.lightTargetX - fish.x);
        const curl = Math.sin(Math.min(1, charge / .77) * Math.PI);
        fish.targetAngle = aim + side * curl * .73;
        fish.angle = lerpAngle(fish.angle, fish.targetAngle, .085 + charge * .18);
        fish.vx = fish.vx * .67 - Math.cos(aim) * curl * .20;
        fish.vy = fish.vy * .67 - Math.sin(aim) * curl * .20;
        return;
    }

    const elapsed = Math.max(1, fish.stateTimer - profile.chargeFrames);
    if (elapsed <= 8) {
        const aim = Math.atan2(fish.lightTargetY - fish.y, fish.lightTargetX - fish.x);
        fish.angle = lerpAngle(fish.angle, aim, .07 * (1 - elapsed / 9));
    }
    const ux = Math.cos(fish.angle), uy = Math.sin(fish.angle);
    const release = Math.min(1, .78 + elapsed * .045);
    const glide = Math.max(.27, 1 - Math.max(0, elapsed - 12) / (profile.lungeFrames - 10));
    const speed = profile.speed * release * glide;
    if (distance < cfg.biteRange && dx * ux + dy * uy > distance * .62 &&
        isLineOfSight(fish.x, fish.y, player.x, player.y, cfg.biteRange) &&
        !netWillHoldLunge(fish, ux * speed, uy * speed)) {
        startBite(fish);
        return;
    }
    if (elapsed >= profile.lungeFrames || hasWallAhead(fish, fish.angle, speed + 4)) {
        fish.state = 'retreat';
        fish.stateTimer = 0;
        fish.vx *= .34;
        fish.vy *= .34;
        return;
    }
    fish.vx = ux * speed;
    fish.vy = uy * speed;
}

function startBite(fish: FishEnemy) {
    if (fish.kind !== 'piranha' && fish.kind !== 'provoked') return;
    fish.state = 'bite';
    fish.stateTimer = 0;
    fish.biteCount = 0;
    triggerPlayerBitten(fish);
}

/** 撕咬：锁定玩家位置，播放撕咬动画 */
function updateBite(fish: FishEnemy, cfg: any) {
    // 锁定在玩家身上
    fish.x += (player.x - fish.x) * 0.3;
    fish.y += (player.y - fish.y) * 0.3;
    fish.vx = 0;
    fish.vy = 0;

    fish.biteCount++;

    // 撕咬完成后进入吞食
    if (fish.stateTimer >= cfg.biteDuration) {
        fish.state = 'devour';
        fish.stateTimer = 0;
    }
}

/** 吞食：停留片刻，触发玩家死亡 */
function updateDevour(fish: FishEnemy, cfg: any) {
    fish.vx *= 0.9;
    fish.vy *= 0.9;

    if (fish.stateTimer >= cfg.devourDuration) {
        // 触发玩家死亡
        triggerPlayerDeath(fish);
        fish.state = 'retreat';
        fish.stateTimer = 0;
    }
}

/** 慢慢撤退：吃完后缓慢游离 */
function updateRetreat(fish: FishEnemy, cfg: any) {
    // 向远离玩家的方向缓慢游动
    const dx = fish.x - player.x;
    const dy = fish.y - player.y;
    const angle = Math.atan2(dy, dx);
    fish.targetAngle = angle;
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, cfg.turnSpeedRoam);

    fish.vx += Math.cos(fish.angle) * 0.05;
    fish.vy += Math.sin(fish.angle) * 0.05;
    fish.vx *= 0.95;
    fish.vy *= 0.95;

    if (fish.stateTimer >= cfg.retreatDuration) {
        fish.state = 'roam';
        fish.stateTimer = 0;
    }
}

/** 迅速撤退（被光驱赶后的持续逃跑，路径多样化） */
function updateFlee(fish: FishEnemy, cfg: any) {
    fish.fearTimer--;
    if (fish.fearTimer <= 0) {
        fish.state = 'roam';
        fish.stateTimer = 0;
        return;
    }

    // 持续检测手电筒，如果还在照射则重置计时并更新逃跑方向
    if (isFlashlightHittingFish(fish)) {
        fish.fearTimer = cfg.fearDuration;
        const dx = fish.x - player.x;
        const dy = fish.y - player.y;
        // 不沿径向逃跑，而是侧向偏转 60°~120°，随机左右
        const radialAngle = Math.atan2(dy, dx);
        const sideOffset = (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.4 + Math.random() * Math.PI * 0.3);
        fish.fearDir = radialAngle + sideOffset;
    }

    // 每隔一段时间随机微调方向，避免直线逃跑卡墙
    fish.hitFleeNextDirTimer--;
    if (fish.hitFleeNextDirTimer <= 0) {
        // 如果前方有墙，大角度转向
        if (hasWallAhead(fish, fish.fearDir, 60)) {
            fish.fearDir += (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.5 + Math.random() * Math.PI * 0.4);
        } else {
            fish.fearDir += (Math.random() - 0.5) * Math.PI * 0.5;
        }
        fish.hitFleeNextDirTimer = 15 + Math.floor(Math.random() * 20);
    }

    fish.targetAngle = fish.fearDir;
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, cfg.turnSpeedFlee);
    fish.vx += Math.cos(fish.angle) * 0.8;
    fish.vy += Math.sin(fish.angle) * 0.8;
    const speed = Math.hypot(fish.vx, fish.vy);
    if (speed > cfg.fleeSpeed) {
        fish.vx = (fish.vx / speed) * cfg.fleeSpeed;
        fish.vy = (fish.vy / speed) * cfg.fleeSpeed;
    }
}

/** 被打中后逃跑（非冲刺阶段被打，灵敏逃跑，离远后回到常态） */
function updateHit(fish: FishEnemy, cfg: any) {
    fish.hitFleeTimer--;

    // 每隔一段时间随机改变逃跑方向（多段折线，不卡墙）
    fish.hitFleeNextDirTimer--;
    if (fish.hitFleeNextDirTimer <= 0) {
        // 如果前方有墙，大角度转向
        if (hasWallAhead(fish, fish.hitFleeDir, 60)) {
            fish.hitFleeDir += (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.5 + Math.random() * Math.PI * 0.4);
        } else {
            // 以当前逃跑方向为基础，随机偏转 ±70°
            fish.hitFleeDir += (Math.random() - 0.5) * Math.PI * 0.8;
        }
        fish.hitFleeNextDirTimer = 15 + Math.floor(Math.random() * 20);
    }

    fish.targetAngle = fish.hitFleeDir;
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, 0.18);
    fish.vx += Math.cos(fish.angle) * 1.2;
    fish.vy += Math.sin(fish.angle) * 1.2;
    const speed = Math.hypot(fish.vx, fish.vy);
    if (speed > cfg.hitFleeSpeed) {
        fish.vx = (fish.vx / speed) * cfg.hitFleeSpeed;
        fish.vy = (fish.vy / speed) * cfg.hitFleeSpeed;
    }

    // 离玩家足够远后回到常态
    const distToPlayer = Math.hypot(player.x - fish.x, player.y - fish.y);
    if (distToPlayer >= cfg.hitFleeDistance || fish.hitFleeTimer <= 0) {
        fish.state = 'roam';
        fish.stateTimer = 0;
    }
}

// =============================================
// 辅助：启动“回家”状态（脱离仇恨，游回聚集点）
// =============================================
function startReturning(fish: FishEnemy) {
    fish.state = 'returning';
    fish.stateTimer = 0;
    // 把游弋目标先放在家方向的远点
    fish.roamTargetX = fish.denX;
    fish.roamTargetY = fish.denY;
    fish.roamTimer = 60;
    // 显示问号提示（灰白色，代表脱离仇恨）
    fish.alertIcon = '?';
    fish.alertIconColor = '#cccccc';
    fish.alertTimer = 35;
}

/** 脱离仇恨后：边漫游边缓慢回聚集点，回到附近后切为 roam */
function updateReturning(fish: FishEnemy, cfg: any) {
    const distFromDen = Math.hypot(fish.x - fish.denX, fish.y - fish.denY);

    // 回到聚集点附近，切回自由游弋
    if (distFromDen < fish.denRadius * 0.9) {
        fish.state = 'roam';
        fish.stateTimer = 0;
        fish.roamTimer = 0;
        return;
    }

    // 漫游式回家：整体方向指向家，但在路径上缓慢摆动
    fish.roamTimer--;
    if (fish.roamTimer <= 0) {
        const toHome = Math.atan2(fish.denY - fish.y, fish.denX - fish.x);
        const wobble = (Math.random() - 0.5) * Math.PI * 0.5;
        const step = 140 + Math.random() * 180;
        fish.roamTargetX = fish.x + Math.cos(toHome + wobble) * step;
        fish.roamTargetY = fish.y + Math.sin(toHome + wobble) * step;
        fish.roamTimer = 60 + Math.floor(Math.random() * 90);
    }

    // 以游弋速度移动（不要太快，看起来像在漫游而不是逃命）
    moveToward(fish, fish.roamTargetX, fish.roamTargetY, cfg.roamSpeed * 1.1, cfg.turnSpeedRoam);

    // 回家路上如果玩家又跟过来且离家很近，重新仇恨
    const distToPlayer = Math.hypot(player.x - fish.x, player.y - fish.y);
    if (fish.kind === 'piranha' && distToPlayer < cfg.detectRange * 0.8 && distFromDen < fish.denRadius * 1.3) {
        fish.state = 'detect';
        fish.stateTimer = 0;
    }
}

// =============================================
// 辅助：启动被打逃跑状态（多处复用）
// =============================================
function startHitFlee(fish: FishEnemy, cfg: any) {
    const dx = fish.x - player.x;
    const dy = fish.y - player.y;
    const radialAngle = Math.atan2(dy, dx);
    // 侧向逃跑：垂直于玩家方向 ±90° 随机偏转
    const sideOffset = (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.5 + Math.random() * Math.PI * 0.4);
    fish.hitFleeDir = radialAngle + sideOffset;
    fish.hitFleeTimer = 120 + Math.floor(Math.random() * 60);
    fish.hitFleeNextDirTimer = 15;
    fish.state = 'hit';
    fish.stateTimer = 0;
    fish.vx = Math.cos(fish.hitFleeDir) * cfg.hitFleeSpeed;
    fish.vy = Math.sin(fish.hitFleeDir) * cfg.hitFleeSpeed;
    // 被打中：显示感叹号提示（橙色）
    fish.alertIcon = '!';
    fish.alertIconColor = '#ff8800';
    fish.alertTimer = 40;
}

/** 怕光后退（短暂的惊吓反应，然后切换到 flee） */
function updateFear(fish: FishEnemy, cfg: any) {
    fish.fearTimer--;
    // 短暂停顿后切换到迅速撤退
    if (fish.stateTimer >= cfg.fearPauseDuration) {
        fish.state = 'flee';
        fish.stateTimer = 0;
        fish.fearTimer = cfg.fearDuration;
        return;
    }

    // 怕光停顿：身体颤抖（通过 animTime 加速实现）
    fish.animTime += 0.3;
    fish.vx *= 0.7;
    fish.vy *= 0.7;
    fish.targetAngle = fish.fearDir;
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, 0.2);
}

// =============================================
// 辅助：向目标点移动
// =============================================
function moveToward(fish: FishEnemy, tx: number, ty: number, speed: number, turnFactor: number) {
    const dx = tx - fish.x;
    const dy = ty - fish.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    if (fish.kind === 'piranha' || fish.kind === 'curious') {
        steerFishSwim(fish, Math.atan2(dy, dx), speed, turnFactor);
        return;
    }

    fish.targetAngle = Math.atan2(dy, dx);
    fish.angle = lerpAngle(fish.angle, fish.targetAngle, turnFactor);

    fish.vx += Math.cos(fish.angle) * speed * 0.1;
    fish.vy += Math.sin(fish.angle) * speed * 0.1;

    const currentSpeed = Math.hypot(fish.vx, fish.vy);
    if (currentSpeed > speed) {
        fish.vx = (fish.vx / currentSpeed) * speed;
        fish.vy = (fish.vy / currentSpeed) * speed;
    }
}

// =============================================
// 辅助：应用速度并做简单碰撞
// =============================================
function fishCollisionRadius(fish: FishEnemy): number {
    return CFG().size * (fish.kind === 'shoal' ? .18 : fish.kind === 'provoked' ? .64 : fish.kind === 'rammer' ? .48 : .38);
}

function netWillHoldLunge(fish: FishEnemy, vx = fish.vx, vy = fish.vy): boolean {
    const response = getRopeResponseAlong(fish, player, fishCollisionRadius(fish), vx, vy);
    return !!response && response.kind !== 'glide';
}

function applyMovement(fish: FishEnemy, effort = { x: fish.vx, y: fish.vy }) {
    if(activeWorld()) return moveContinuousFish(fish,effort);
    const work = state.interaction.task;
    // The supporting hand can restrain a free fish only after actual close contact.
    if(work?.phase==='perform'&&work.kind==='stun'&&work.target?.fish===fish&&
        Math.hypot(player.x-work.point.x,player.y-work.point.y)<=CONFIG.fishInteraction.handReach+3){
        fish.vx*=.12;fish.vy*=.12;
        if(!getRopeContact(fish))return null;
    }
    if (work?.phase === 'perform' && (work.kind === 'stun' && work.target?.fish === fish || work.kind === 'tie' && work.anchor?.fish === fish) &&
        Math.hypot(player.x - work.point.x, player.y - work.point.y) <= CONFIG.fishInteraction.handReach + 8 && steadyRopeContact(fish)) {
        fish.vx = fish.vy = 0;
        return 'snag';
    }
    const from = { x: fish.x, y: fish.y };
    const nextX = fish.x + fish.vx;
    const nextY = fish.y + fish.vy;

    if (!checkCollisionLocal(nextX, fish.y)) {
        fish.x = nextX;
    } else {
        fish.vx *= -0.5;
    }

    if (!checkCollisionLocal(fish.x, nextY)) {
        fish.y = nextY;
    } else {
        fish.vy *= -0.5;
    }

    const ropeContact = fish.netGraceFrames > 0 ? null : resolveWovenRopeContact(fish, from, fishCollisionRadius(fish), effort,
        (x, y) => !checkCollisionLocal(x, y));
    // 防止游出地图边界（适配迷宫模式）
    if (isMazeMode()) {
        const maze = state.mazeRescue!;
        const maxX = maze.mazeCols * maze.mazeTileSize;
        const maxY = maze.mazeRows * maze.mazeTileSize;
        fish.x = Math.max(0, Math.min(maxX, fish.x));
        fish.y = Math.max(0, Math.min(maxY, fish.y));
    } else {
        fish.x = Math.max(0, Math.min(CONFIG.cols * CONFIG.tileSize, fish.x));
        fish.y = Math.max(60, Math.min(CONFIG.rows * CONFIG.tileSize, fish.y));
    }
    return ropeContact;
}

// =============================================
// 触发玩家被咬事件（设置被咬状态）
// =============================================
function triggerPlayerBitten(fish: FishEnemy) {
    // 玩家已进入死亡过场（phase==='dead'），忽略后续咬击，防止多条鱼聚集时反复重置死亡倒计时
    if (state.fishBite && state.fishBite.active && state.fishBite.phase === 'dead') {
        return;
    }
    // 咬击音效：仅在"从非活跃 → 进入 bite"的那一帧响一次，避免同一次咬住期间多条鱼重复触发
    // 单鱼后续循环咬（biteCount++）也不会再响，只响开场那一口，对应用户要的"冲击声"
    const shouldPlay = !state.fishBite || !state.fishBite.active;
    if (!state.fishBite) {
        state.fishBite = {
            active: true,
            phase: 'bite',     // 'bite' | 'devour' | 'dead'
            timer: 0,
            shakeIntensity: 0,
        };
    }
    state.fishBite.active = true;
    state.fishBite.phase = 'bite';
    state.fishBite.timer = 0;
    state.fishBite.shakeIntensity = 15;
    if (shouldPlay) {
        // 鱼冲过来咬住玩家的第一口：湿润咔嚓 + 闷惨叫 + 水花翻腾 + 低频嗡鸣
        playSFX('fishBiteDie');
    }
}

// =============================================
// 触发玩家死亡（被吞食后）
// =============================================
function triggerPlayerDeath(fish: FishEnemy) {
    if (!state.fishBite) return;
    // 死亡音效已移到 triggerPlayerBitten（冲击的第一口），这里不再重复播放
    state.fishBite.phase = 'dead';
    state.fishBite.timer = 0;
}

// =============================================
// 更新玩家被咬状态（在主逻辑循环中调用）
// =============================================
export function updateFishBiteState() {
    if (!state.fishBite || !state.fishBite.active) return;

    const cfg = CFG();
    state.fishBite.timer++;

    // 屏幕震动衰减
    if (state.fishBite.shakeIntensity > 0) {
        state.fishBite.shakeIntensity *= 0.92;
        state.fx.shake = state.fishBite.shakeIntensity;
    }

    if (state.fishBite.phase === 'bite') {
        // 撕咬阶段：震动 + 红屏
        state.fx.redOverlay = Math.min(0.6, state.fishBite.timer / cfg.biteDuration * 0.6);
    } else if (state.fishBite.phase === 'dead') {
        // 死亡阶段：红屏加深，然后进入 lose 画面
        state.fx.redOverlay = Math.min(1, 0.6 + state.fishBite.timer / cfg.deathFadeDuration * 0.4);
        if (state.fishBite.timer >= cfg.deathFadeDuration) {
            if (isMazeMode()) {
                // 迷宫模式：被鱼咬死视为撤离失败，本次战利品全损
                // 注意：不走 'surfacing' 的弹射飞升动画（失败不配做成功撤离的视觉）
                //       而是进入 'failed' 短转场，屏幕红屏淡出后直接到 debrief
                state.fishBite.active = false;
                state.fx.redOverlay = 0;
                state.fx.shake = 0;
                const maze = state.mazeRescue!;
                maze.phase = 'failed';
                maze.surfacingReason = 'fishkill';
                maze.resultTimer = 0;
                // 失败不播 quickReturn（那是成功撤离音），fishBiteDie 已在 triggerPlayerBitten 播过
            } else {
                // 主线/竞技场：进入失败画面
                state.screen = 'lose';
                state.alertMsg = '被凶猛鱼撕碎了...';
                state.alertColor = '#f00';
                state.fishBite.active = false;
                state.fx.redOverlay = 0;
                state.fx.shake = 0;
            }
        }
    }
}

// =============================================
// 玩家攻击判定：挥氧气瓶
// =============================================
export function triggerPlayerAttack() {
    return triggerQuickAction();
}

// =============================================
// 更新玩家攻击状态（在主逻辑循环中调用）
// =============================================
export function updatePlayerAttack() {
    if (!state.playerAttack) return;

    // 冷却计时
    if (state.playerAttack.cooldownTimer > 0) {
        state.playerAttack.cooldownTimer--;
    }

    // 攻击动画计时（挥动 + 停留消散两个阶段）
    if (state.playerAttack.active) {
        state.playerAttack.timer++;
        const totalDur = CONFIG.attack.slashSwingDuration + CONFIG.attack.slashLingerDuration;
        if (state.playerAttack.timer >= totalDur) {
            state.playerAttack.active = false;
        }
    }
}

// =============================================
// 批量更新所有凶猛鱼
// =============================================
export function updateAllFishEnemies(dt: number) {
    // 无论是否有鱼，都要更新被咬状态（确保死亡过场动画能完成）
    updateFishBiteState();
    // 更新玩家攻击状态
    updatePlayerAttack();
    stepFishBump();

    if (!state.fishEnemies || state.fishEnemies.length === 0) { updateRopeTethers(); return; }

    const schools = new Map<number, FishEnemy[]>();
    for (const fish of state.fishEnemies as FishEnemy[]) {
        if (fish.kind !== 'shoal' || fish.dead || fish.state === 'dying' || fish.bound || fish.stunFrames > 0) continue;
        const id = fish.schoolId || 0;
        if (!schools.has(id)) schools.set(id, []);
        schools.get(id)!.push(fish);
    }
    const contexts = new Map<number, SchoolContext>();
    for (const [id, members] of schools) contexts.set(id, schoolContext(members));
    let glow: RockPoint | null | undefined;
    const getGlow = () => glow === undefined ? (glow = illuminatedRockSpot()) : glow;
    for (let i = state.fishEnemies.length - 1; i >= 0; i--) {
        const fish = state.fishEnemies[i];
        updateFishEnemy(fish, dt, getGlow, contexts.get(fish.schoolId || 0));
        if (fish.dead) {
            state.fishEnemies.splice(i, 1);
        }
    }
    updateRopeTethers();
}
