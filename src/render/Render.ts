import { worldAssetsBlocked } from '../world/continuous/WorldAssets';
import { updateKarstResources } from './RenderKarst';
import { beginKarstVolumeFrame } from './RenderKarstVolume';
import { updateWorldAssets, drawContinuousFrame } from '../world/continuous/RenderWorld';
import { activeWorld } from '../world/continuous/Geometry';
import { isWorldNavigationOpen } from '../world/continuous/Runtime';
import { CONFIG } from '../core/config';
import { drawScreenOrientationButton } from './RenderOrientation';
import { updateCaveRockResources,drawCaveRock,drawCaveRockBase } from './RenderCaveRock';
import { drawCaveRockTrialExit } from './CaveRockTrialUI';
import { state, player, particles, touches } from '../core/state';
import { canvas, ctx, dpr, logicW, logicH } from './Canvas';
import { isLineOfSight, getLightPolygon } from './RenderLight';
import { getPlayerTorch } from './LaotangPlayer';
import { initWebGLLight, isWebGLAvailable, uploadPolyData, uploadVPLData, renderLightMask, renderVolumetricLight, getGLCanvas, getVolGLCanvas, getGLCanvasPixelSize } from './WebGLLight';
import { drawDiver } from './RenderDiver';
import { drawActionControls, drawActionPreviewWorld, drawInteractionWorkWorld, drawInteractionOverlayWorld, drawRopeTethersWorld, drawRemovedRopesWorld, drawInteractionHUD } from './RenderInteraction';
import { getInteractionWorkPose } from '../logic/Interaction';
import { drawFishBumpWorld, fishBumpPose } from './RenderFishSpecies';
import { drawUI, drawControls } from './RenderUI';
import { drawRopesWorld, drawRopeApproachWorld, drawRopeContactWorld } from './RenderRope';
import { getRopeContact } from '../logic/Rope';
import { drawRescueRopeWorld, drawNPCDistressWorld } from './RenderRescueRope';
import { drawWheelButton, drawWheel, drawRopeAimWorld } from './RenderWheel';
import { drawAllFishEnemies, drawFishBiteEffect, drawFishThreatDirection } from './RenderFishEnemy';
import { drawMazeWallShape, getMazeParticleColorByWorld, getMazeThemeColorByCell, drawMazeShallowSky, drawMazeShallowWaterTint, drawMazeShallowCaustics, getMazeShallowMaskAlpha, drawFishDenSkulls } from './RenderMazeScene';
import { drawOxygenTanksWorld, drawOxygenFeedbackWorld } from './RenderOxygenTank';
import { drawBreathBubblesWorld } from './RenderBreath';
import { drawRelicsWorld, drawRelicHintsWorld } from './RenderRelic';
// BCD 浮力背心：气囊鼓胀度 / 排气状态（驱动潜水员身上的背心视觉）
import { getBCDInflationRatio, isBCDVenting } from '../logic/BCDSystem';
import { getRescueTapeVisual } from './RescueTape';
import { sampleRescueDance } from './RescueDance';
import { drawRescueTarget } from './RenderRescueTarget';
// 撤离玩法：拾取调试可视化（GM 开关控制）
import { drawPickupDebugOverlay } from '../extraction/render/PickupDebugOverlay';
// 撤离玩法：水底丢弃物世界层渲染
import { drawDroppedItemsWorld } from '../extraction/render/DroppedItemRender';
// 撤离玩法：本次下潜携带的氧气瓶数量（双瓶时潜水员腋下各一只）
import { getActiveAirTanks } from '../extraction/logic/Loadout';
import { drawGMButton, drawGMPanel } from '../gm/GMPanel';
import { updateDustTime, drawDustDarkLayer, drawDustLitLayer } from './DustMotes';
import { profileBegin, profileEnd, drawPerfHUD } from '../debug/PerfHUD';

// 向后兼容，重新导出 canvas 和 ctx
export { canvas, ctx };

// WebGL 光照标志
let _useWebGL = false;

// --- 预生成岩石纹理 ---
export function initTextures() {
    // 初始化 WebGL 光照
    _useWebGL = initWebGLLight();
    if (_useWebGL) {
        console.log('[光照] WebGL 路径已启用');
    } else {
        console.warn('[光照] WebGL 不可用，已启用 Canvas 2D fallback 光照');
    }
}

// 手动绘制圆角矩形路径（兼容微信小游戏，避免 roundRect 参数问题）
function roundRectPath(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    r = Math.min(r, w / 2, h / 2);
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
    c.closePath();
}

function drawSplashes() {
    for(let p of state.splashes) {
        ctx.fillStyle = `rgba(200, 240, 255, ${p.life})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
        ctx.fill();
    }
}

// --- 主渲染函数 ---
function drawFrame() {
    beginKarstVolumeFrame();
    updateKarstResources();
    updateWorldAssets();
    if (activeWorld()) { updateCaveRockResources(); drawContinuousFrame(); return; }
    updateCaveRockResources();
    profileBegin('draw.sky');
    // 每帧开始时确保dpr缩放生效
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 家场景（晚上回家剧情）/ 剧情进度选择页：完全脱离水下世界渲染管线，直接由 RenderUI 接管
    if (state.screen === 'home_evening' || state.screen === 'progressSelect') {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, logicW, logicH);
        profileEnd('draw.sky');
        profileBegin('draw.ui');
        drawUI();
        profileEnd('draw.ui');
        profileBegin('draw.gm');
        drawGMButton(ctx);
        profileEnd('draw.gm');
        return;
    }

    let zoom = state.camera ? state.camera.zoom : 1;
    // 相机最终位置 = 弹簧臂位置 + 水中摇曳偏移
    const camX = (state.camera ? state.camera.x + state.camera.swayX : player.x);
    const camY = (state.camera ? state.camera.y + state.camera.swayY : player.y);
    // 手电筒激活状态：受玩家手动开关控制，剧情特殊状态可覆盖
    let flashlightActive = state.flashlightOn !== false;
    
    // 屏幕震动
    let shakeX = 0, shakeY = 0;
    if(state.fx.shake > 0) {
        shakeX = (Math.random() - 0.5) * state.fx.shake;
        shakeY = (Math.random() - 0.5) * state.fx.shake;
    }

    // 1. 绘制基础世界
    // 迷宫浅水区时用深洞暗色底色，避免天空渐变透明处露出灰色
    const isMazeModeEarly = state.screen === 'mazeRescue' && state.mazeRescue;
    if (isMazeModeEarly && CONFIG.maze.shallowWater.enabled) {
        ctx.fillStyle = '#080e15';
    } else {
        ctx.fillStyle = '#252a30';
    }
    ctx.fillRect(0, 0, logicW, logicH);

    ctx.save();
    // 摄像机变换：居中缩放（使用相机位置而非玩家位置）
    ctx.translate(logicW/2 + shakeX, logicH/2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    // 提前计算视口范围和模式判断（天空渲染需要用到）
    let viewHalfW = (logicW/2) / zoom + 100;
    let viewHalfH = (logicH/2) / zoom + 100;
    let viewL = camX - viewHalfW;
    let viewR = camX + viewHalfW;
    let viewT = camY - viewHalfH;
    let viewB = camY + viewHalfH;

    const { tileSize: ts } = CONFIG;

    // 迷宫模式：使用迷宫专属地图数据渲染
    const isMazeMode = state.screen === 'mazeRescue' && state.mazeRescue;

    let time = Date.now() / 1000;

    if (isMazeMode) {
        // 迷宫模式：在出口附近绘制天空背景和水面波浪
        const maze = state.mazeRescue;
        drawMazeShallowSky(ctx, maze.exitX, maze.exitY, viewL, viewR, viewT, time);
    } else {
        // 主线/竞技场模式：原有天空和水面渲染
        let skyGradient = ctx.createLinearGradient(0, -800, 0, 600);
        skyGradient.addColorStop(0, '#87CEEB');
        skyGradient.addColorStop(0.5, '#E0F7FA');
        skyGradient.addColorStop(0.6, '#4DD0E1');
        skyGradient.addColorStop(1, 'rgba(37, 42, 48, 0)');

        ctx.fillStyle = skyGradient;
        ctx.fillRect(-2000, -1000, 6000, 1600);

        // 绘制水面线（多层波浪）
        // 后层波浪（较暗，较慢）
        ctx.strokeStyle = 'rgba(100, 200, 255, 0.3)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-1000, 5);
        for(let x=-1000; x<3000; x+=40) {
            ctx.lineTo(x, 5 + Math.sin(x/150 + time*0.8)*8);
        }
        ctx.stroke();

        // 绘制水花（在前后波浪之间）
        drawSplashes();

        // 前层波浪（明亮，较快）
        ctx.strokeStyle = 'rgba(200, 240, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-1000, 5); 
        for(let x=-1000; x<3000; x+=30) {
            ctx.lineTo(x, 5 + Math.sin(x/100 + time)*5);
        }
        ctx.stroke();

        // 绘制丁达尔光（仅在浅水区可见）
        if(player.y < 600) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            for(let i=0; i<5; i++) {
                let rayX = (Math.floor(time * 20) + i * 200) % 2000 - 500;
                let rayAngle = Math.PI/2 + Math.sin(time * 0.5 + i) * 0.2;
                
                let grad = ctx.createLinearGradient(rayX, 0, rayX + Math.cos(rayAngle)*400, Math.sin(rayAngle)*400);
                grad.addColorStop(0, 'rgba(200, 255, 255, 0.15)');
                grad.addColorStop(1, 'rgba(200, 255, 255, 0)');
                
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(rayX - 20, 0);
                ctx.lineTo(rayX + 20, 0);
                ctx.lineTo(rayX + Math.cos(rayAngle)*400 + 40, Math.sin(rayAngle)*400);
                ctx.lineTo(rayX + Math.cos(rayAngle)*400 - 40, Math.sin(rayAngle)*400);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    // 绘制墙壁（使用 state.walls 支持不规则布局）

    // 迷宫岸上阶段、入水动效和结算阶段：跳过水下场景渲染，只渲染UI
    if (isMazeMode && (state.mazeRescue.phase === 'shore' || state.mazeRescue.phase === 'tape_rewind' || state.mazeRescue.phase === 'diving_in' || state.mazeRescue.phase === 'debrief' || state.mazeRescue.phase === 'rescued')) {
        ctx.restore();
        profileEnd('draw.sky');
        profileBegin('draw.ui');
        drawUI();
        profileEnd('draw.ui');
        profileBegin('draw.gm');
        drawGMButton(ctx);
        drawGMPanel(ctx);
        drawPerfHUD(ctx);
        drawCaveRockTrialExit(ctx);
        profileEnd('draw.gm');
        return;
    }
    profileEnd('draw.sky');
    profileBegin('draw.scene');

    const renderMap = isMazeMode ? state.mazeRescue.mazeMap : state.map;
    const renderWalls = isMazeMode ? state.mazeRescue.mazeWalls : state.walls;
    const renderRows = isMazeMode ? state.mazeRescue.mazeRows : CONFIG.rows;
    const renderCols = isMazeMode ? state.mazeRescue.mazeCols : CONFIG.cols;
    const renderTs = isMazeMode ? state.mazeRescue.mazeTileSize : ts;

    let viewRowMin = Math.max(0, Math.floor(viewT / renderTs) - 1);
    let viewRowMax = Math.min(renderRows - 1, Math.floor(viewB / renderTs) + 1);
    let viewColMin = Math.max(0, Math.floor(viewL / renderTs) - 1);
    let viewColMax = Math.min(renderCols - 1, Math.floor(viewR / renderTs) + 1);

    // 迷宫模式：浅水区水域格子叠加浅蓝色调
    if (isMazeMode) {
        drawMazeShallowWaterTint(ctx, renderMap, viewRowMin, viewRowMax, viewColMin, viewColMax, renderTs, state.mazeRescue.exitY);
        // 浅水区水面焦散效果（波纹光斑）
        drawMazeShallowCaustics(ctx, state.mazeRescue.exitX, state.mazeRescue.exitY, viewL, viewR, viewT, viewB, time);
    }

    if(isMazeMode && state.mazeRescue.caveRockRoom)drawCaveRockBase(ctx);
    // 绘制实心内部填充（无缝，无网格边框）
    for(let r = viewRowMin; r <= viewRowMax; r++) {
        if(!renderMap[r]) continue;
        for(let c = viewColMin; c <= viewColMax; c++) {
            if(renderMap[r][c] === 2) {
                ctx.fillStyle = isMazeMode ? getMazeThemeColorByCell(r, c, 'innerColor', '#1a1a1a') : '#1a1a1a';
                ctx.fillRect(c * renderTs - 0.5, r * renderTs - 0.5, renderTs + 1, renderTs + 1);
            }
        }
    }

    // 绘制边缘岩石（叠加在方块上，形成自然轮廓）
    for(let w of renderWalls) {
        if(w.x > viewL && w.x < viewR && w.y > viewT && w.y < viewB) {
            if (isMazeMode && state.mazeRescue.sceneThemeMap) {
                drawMazeWallShape(ctx, w, w.row, w.col);
            } else {
                ctx.fillStyle = '#222';
                ctx.beginPath();
                ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#1a1a1a';
                ctx.beginPath();
                ctx.arc(w.x - w.r * 0.3, w.y - w.r * 0.3, w.r * 0.6, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    // 迷宫模式：绘制食人鱼聚集点附近的骷髅装饰（在出口标记之前、墙体之后）
    if (isMazeMode) {
        drawFishDenSkulls(ctx, viewL, viewR, viewT, viewB);
    }

    // 迷宫模式：绘制出口标记
    if (isMazeMode) {
        const maze = state.mazeRescue;
        const exitX = maze.exitX;
        const exitY = maze.exitY;
        const exitPulse = 0.6 + Math.sin(time * 3) * 0.4;
        ctx.save();
        ctx.globalAlpha = exitPulse;
        ctx.strokeStyle = '#0f8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(exitX, exitY, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,255,150,0.15)';
        ctx.beginPath();
        ctx.arc(exitX, exitY, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 绘制海草
    if(state.plants) {
        for(let p of state.plants) {
            if(p.x > viewL && p.x < viewR && p.y > viewT && p.y < viewB) {
                let sway = Math.sin(time * 2 + p.offset) * 5;
                ctx.strokeStyle = p.color;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
                ctx.quadraticCurveTo(p.x + sway, p.y - p.len/2, p.x + sway*1.5, p.y - p.len);
                ctx.stroke();
            }
        }
    }

    // 绘制鱼
    if(state.fishes) {
        for(let f of state.fishes) {
            if(f.x > viewL && f.x < viewR && f.y > viewT && f.y < viewB) {
                ctx.save();
                ctx.translate(f.x, f.y);
                
                let angle = f.angle !== undefined ? f.angle : Math.atan2(f.vy, f.vx);
                ctx.rotate(angle);
                
                ctx.fillStyle = f.color;
                
                ctx.beginPath();
                ctx.moveTo(f.size, 0); 
                ctx.quadraticCurveTo(0, -f.size*0.6, -f.size, 0); 
                ctx.quadraticCurveTo(0, f.size*0.6, f.size, 0); 
                ctx.fill();

                ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
                ctx.beginPath();
                ctx.arc(f.size * 0.6, -f.size * 0.2, f.size * 0.25, 0, Math.PI*2);
                ctx.fill();
                ctx.fillStyle = '#000';
                ctx.beginPath();
                ctx.arc(f.size * 0.7, -f.size * 0.2, f.size * 0.12, 0, Math.PI*2);
                ctx.fill();
                
                ctx.fillStyle = f.color;
                ctx.save();
                
                let tailSway = Math.sin(time * 15 + f.phase) * 0.5;
                ctx.translate(-f.size, 0);
                ctx.rotate(tailSway);
                
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(-f.size * 0.6, -f.size * 0.5);
                ctx.lineTo(-f.size * 0.6, f.size * 0.5);
                ctx.fill();
                
                ctx.restore();
                ctx.restore();
            }
        }
    }

    // 绘制环境文字
    if(state.texts) {
        ctx.textAlign = 'center';
        for(let t of state.texts) {
            ctx.fillStyle = t.color || '#888';
            ctx.font = t.font || '12px Consolas';
            ctx.fillText(t.text, t.x, t.y);
        }
    }

    // 绘制粒子（泥沙在光照层之后单独绘制）
    for(let p of particles) {
        if(p.type === 'silt') {
            continue;
        } else if (p.type === 'blood') {
            ctx.fillStyle = `rgba(200, 0, 0, ${p.life * 0.8})`;
            ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI*2); ctx.fill();
        } else {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.scale(1.0, 0.9); 
            
            ctx.fillStyle = `rgba(200, 255, 255, ${p.life * 0.5})`;
            ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI*2); ctx.fill();
            
            ctx.fillStyle = `rgba(255, 255, 255, ${p.life * 0.8})`;
            ctx.beginPath(); ctx.arc(-p.size*0.3, -p.size*0.3, p.size*0.2, 0, Math.PI*2); ctx.fill();
            
            ctx.restore();
        }
    }

    // 绘制废弃潜水服
    if(state.landmarks && state.landmarks.suit) {
        let s = state.landmarks.suit;
        if(s.x > viewL && s.x < viewR && s.y > viewT && s.y < viewB) {
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.rotate(Math.PI/4);
            
            ctx.fillStyle = '#555';
            ctx.fillRect(-10, -20, 20, 40);
            ctx.beginPath(); ctx.arc(0, -25, 8, 0, Math.PI*2); ctx.fill();
            
            ctx.fillStyle = '#333';
            ctx.beginPath(); ctx.moveTo(-5, -10); ctx.lineTo(5, 0); ctx.lineTo(-2, 10); ctx.fill();
            
            ctx.restore();
        }
    }

    profileEnd('draw.scene');
    profileBegin('draw.worldObjects');
    // --- 绘制绳索（世界空间，在角色之前）---
    drawRopesWorld(viewL, viewR, viewT, viewB);
    drawRopeTethersWorld(ctx, viewL, viewR, viewT, viewB);
    drawRemovedRopesWorld(ctx);

    // --- 绘制救援绳（玩家↔NPC，仅迷宫模式绑绳后）---
    drawRescueRopeWorld(ctx);

    // --- 绘制凶猛鱼敌人（在角色之前）---
    drawAllFishEnemies(ctx, viewL, viewR, viewT, viewB);

    // --- 迷宫模式：绘制氧气瓶（静态位点 + 交互环）+ 拾取反馈（飞瓶/气泡爆发）---
    if (isMazeMode && state.mazeRescue && state.mazeRescue.phase === 'play') {
        drawOxygenTanksWorld(ctx, viewL, viewR, viewT, viewB);
        drawOxygenFeedbackWorld(ctx);
        // 图鉴物件（静态、不可交互、仅 play 阶段世界层绘制）
        drawRelicsWorld(ctx, viewL, viewR, viewT, viewB);
        // 撤离玩法：水底丢弃物（玩家从背包丢出的临时拾取物）
        drawDroppedItemsWorld(viewL, viewR, viewT, viewB);
        // 撤离玩法：拾取范围调试可视化（GM 开关控制）
        drawPickupDebugOverlay();
    }

    // --- 计算光照参数（体积光和遮罩共用）---
    let vRayDist = CONFIG.lightRange;
    // 旧主线 narrowVision（濒死视野收窄）已废弃。

    let playerFlashlightActive = (state.screen === 'fishArena' || state.screen === 'mazeRescue' ? true : player.y > 600) && flashlightActive;
    let npcActive = !!(state.npc && state.npc.active && state.npc.y > 600 && CONFIG.bShowNpcFlashLight);
    let npcX = state.npc ? state.npc.x : 0;
    let npcY = state.npc ? state.npc.y : 0;
    let npcAngle = state.npc ? state.npc.angle : 0;

    profileEnd('draw.worldObjects');
    profileBegin('draw.diver');
    // --- 绘制角色 ---

    // One audible-time sample drives both people and the cassette.
    const tapeVisual = isMazeMode && CONFIG.lifeDetector.enabled && state.mazeRescue.phase === 'play' ? getRescueTapeVisual() : undefined;
    const targetDance = isMazeMode && !state.mazeRescue.npcRescued && !state.mazeRescue.npcStunned ? sampleRescueDance(tapeVisual) : undefined;

    // Maze target is rendered once after darkness; other modes keep world lighting.
    if (!isMazeMode) drawRescueTarget(ctx, tapeVisual);

    // 绘制玩家
    // 旧主线 tankDamaged（氧气瓶损坏 → 不画瓶）已废弃，固定有瓶。
    let hasTank = true;
    const isAutoSwim = CONFIG.driveMode !== 'manual';
    // 撤离玩法：根据装备的潜水衣 / 脚蹼调色，让外观随装备等级变化
    const playerColors = buildPlayerDiverColors();
    // 撤离玩法：根据本次携带的氧气瓶数量决定画一只还是两只
    // 主线/竞技场：getActiveAirTanks() 在没有 applyLoadout 时返回 []，回退到 1 瓶
    const activeTanks = getActiveAirTanks();
    const tankCountForDiver = hasTank
        ? (state.screen === 'mazeRescue' ? Math.max(1, activeTanks.length) : 1)
        : 0;
    const ropeContact = isMazeMode ? getRopeContact(player) : null;
    drawDiver(ctx, player.x, player.y, player.angle, playerColors, {
        fishBump: fishBumpPose(),
        workPose: getInteractionWorkPose(),
        ropeStruggle: ropeContact?.kind === 'snag' ? { phase: ropeContact.phase, strength: ropeContact.strength, pull: ropeContact.pull } : undefined,
        animTime: player.animTime,
        hasTank,
        tankCount: tankCountForDiver,
        vx: player.vx,
        vy: player.vy,
        leftKickProgress: state.manualDrive.leftKickProgress,
        rightKickProgress: state.manualDrive.rightKickProgress,
        leftKickStrength: state.manualDrive.leftKickStrength,
        rightKickStrength: state.manualDrive.rightKickStrength,
        leftTurnProgress: state.manualDrive.leftTurnProgress,
        rightTurnProgress: state.manualDrive.rightTurnProgress,
        leftTurnStrength: state.manualDrive.leftTurnStrength,
        rightTurnStrength: state.manualDrive.rightTurnStrength,
        forwardVisual: state.manualDrive.forwardVisual,
        turnVisual: state.manualDrive.turnVisual,
        kickDrive: state.manualDrive.kickDrive,
        id: 'player',
        autoSwim: isAutoSwim,
        swimEffort: CONFIG.driveMode === 'semiAuto' ? state.semiAutoDrive.effort : undefined,
        regulatorAnim: player.regulatorAnim,
        carryItemAnim: player.carryItemAnim,
        welcomeArmsAnim: player.welcomeArmsAnim,
        // BCD 浮力背心：气囊鼓胀度 + 肩阀是否正在排气（仅迷宫模式有值，其他模式为 0/false）
        bcdInflation: getBCDInflationRatio(),
        bcdVenting: isBCDVenting(),
        tapeVisual: CONFIG.lifeDetector.ledOnDiver ? tapeVisual : undefined,
        resonanceVisual: tapeVisual,
        rescueStrike: isMazeMode && state.mazeRescue.npcRescueHolding && !state.mazeRescue.npcStunned
            ? Math.min(1, (Date.now() - state.mazeRescue.npcRescueHoldStart) / (CONFIG.maze.npcStunHoldDuration * 1000))
            : isMazeMode && state.mazeRescue.npcStunnedAt && Date.now() - state.mazeRescue.npcStunnedAt < 240
                ? 1 - (Date.now() - state.mazeRescue.npcStunnedAt) / 240 : 0,
    });


    drawInteractionWorkWorld(ctx);
    drawFishBumpWorld(ctx);
    drawRopeContactWorld(ctx, player, ropeContact, CONFIG.maze.playerRadius);

    // --- 绘制 NPC 呼救表现（气泡、挥手、闪光圈，仅迷宫未被救时）---
    if (!targetDance && !(isMazeMode && state.mazeRescue.npcStunned)) drawNPCDistressWorld(ctx);

    profileEnd('draw.diver');
    profileBegin('draw.dustDark');
    // 绘制暗色悬浮尘埃（光照前，作为移动参照物）
    updateDustTime(1 / 60);
    drawDustDarkLayer(ctx, viewL, viewR, viewT, viewB, zoom);
    profileEnd('draw.dustDark');

    profileBegin('draw.breathBubbles');
    // 呼吸气泡（光照前，与岩石/绳索/鱼一样被光照遮罩压暗，黑暗区气泡不会发亮）
    drawBreathBubblesWorld(ctx, viewL, viewR, viewT, viewB);
    profileEnd('draw.breathBubbles');

    ctx.restore();

    profileBegin('draw.lighting');
    // 2. 光照遮罩计算（WebGL）
    let depthFactor = 0;
    if (isMazeMode) {
        // 迷宫模式：使用浅水区专属环境光计算
        // maskAlpha 由浅水区函数直接返回
    } else if (player.y < CONFIG.darknessStartDepth) {
        depthFactor = player.y / CONFIG.darknessStartDepth;
    } else {
        depthFactor = 1.0;
    }
    
    let baseAmbient = CONFIG.ambientLightSurface * (1 - depthFactor);
    if (baseAmbient < CONFIG.ambientLightDeep) baseAmbient = CONFIG.ambientLightDeep;
    let currentAmbient = baseAmbient;
    let maskAlpha = isMazeMode
        ? getMazeShallowMaskAlpha(player.y, state.mazeRescue.exitY)
        : Math.max(0, 1 - currentAmbient);

    let rayDist = CONFIG.lightRange;
    const torch = getPlayerTorch();

    // 旧主线第三关"手电筒损坏闪烁"效果已废弃。

    // 旧主线 stage===4 / narrowVision 视野收窄已废弃。

    if (_useWebGL && isWebGLAvailable()) {
        // WebGL 路径：CPU 端计算射线碰撞和泥沙，上传到 GPU，一个 draw call 完成所有光照
        // --- light.cpu: CPU 端射线投射 + 纹理上传（poly / VPL） ---
        profileBegin('light.cpu');
        let poly = playerFlashlightActive ? getLightPolygon(torch.x, torch.y, torch.angle, rayDist, CONFIG.fov) : [];
        
        // 上传数据到 GPU 纹理
        uploadPolyData(poly, rayDist);
        let vplCount = uploadVPLData(poly, rayDist) || 0;
        profileEnd('light.cpu');
        
        // --- light.volPass: 体积光 WebGL draw call ---
        profileBegin('light.volPass');
        renderVolumetricLight({
            playerX: torch.x, playerY: torch.y,
            bodyX: player.x, bodyY: player.y,
            cameraX: camX, cameraY: camY,
            zoom, shakeX, shakeY,
            angle: torch.angle, maxDist: vRayDist,
            flashlightActive: playerFlashlightActive,
            npcX, npcY, npcAngle, npcDist: vRayDist * 0.5, npcActive,
            polyCount: poly.length, vplCount
        });
        profileEnd('light.volPass');
        
        // --- light.volCompose: 体积光 drawImage 合成 ---
        // 合成模式走 CONFIG.postProcess.volCompositeMode：
        // - 'screen'  柔和饱和上限（桌面/安卓/iOS 现在都可用）
        // - 'lighter' additive 加法合成，视觉接近 screen，高光区更亮，依赖 tone mapping 压回来
        // 默认 'lighter'。
        //
        // iOS 体积光修复关键：遮罩 pass 和体积光 pass 各自用独立的 WebGL canvas
        //   - getVolGLCanvas() 返回体积光专属 canvas
        //   - getGLCanvas()     返回遮罩专属 canvas
        // 两次 drawImage 从两张不同的源 canvas 读取，即便 iOS WebKit 对 drawImage(WebGLCanvas)
        // 做延迟/引用式读取也不会互相污染（老架构两 pass 共用一张 canvas，导致 iOS 延迟读取到
        // 遮罩 pass 最后一次 clear 后的内容，体积光完全消失）。
        profileBegin('light.volCompose');
        ctx.save();
        {
            const glSize = getGLCanvasPixelSize();
            const pp: any = CONFIG.postProcess;
            // 体积光从独立的 vol canvas 合成（不再与遮罩共用 canvas）
            ctx.globalCompositeOperation = (pp.volCompositeMode === 'screen' ? 'screen' : 'lighter') as GlobalCompositeOperation;
            ctx.drawImage(getVolGLCanvas() as unknown as CanvasImageSource, 0, 0, glSize.w, glSize.h, 0, 0, logicW, logicH);
        }
        ctx.restore();
        profileEnd('light.volCompose');
        // --- light.maskPass: 遮罩层 WebGL draw call ---
        profileBegin('light.maskPass');
        renderLightMask({
            playerX: torch.x, playerY: torch.y,
            bodyX: player.x, bodyY: player.y,
            cameraX: camX, cameraY: camY,
            zoom, shakeX, shakeY,
            angle: torch.angle, maxDist: rayDist,
            flashlightActive: playerFlashlightActive,
            maskAlpha,
            npcX, npcY, npcAngle, npcDist: rayDist * 0.9, npcActive,
            polyCount: poly.length, vplCount
        });
        profileEnd('light.maskPass');
        
        // --- light.maskCompose: 遮罩 drawImage 合成 ---
        profileBegin('light.maskCompose');
        {
            const glSize = getGLCanvasPixelSize();
            ctx.drawImage(getGLCanvas() as unknown as CanvasImageSource, 0, 0, glSize.w, glSize.h, 0, 0, logicW, logicH);
        }
        profileEnd('light.maskCompose');
    } else {
        // WebGL 不可用的紧急 fallback（不应该走到这里）
        // 在控制台输出醒目警告
        if (!(state as any)._webglWarned) {
            console.error('!!! 严重警告：WebGL 光照初始化失败，光照系统无法正常工作 !!!');
            console.error('请检查设备 WebGL 支持情况和 shader 编译日志');
            (state as any)._webglWarned = true;
        }
        // 最低限度的黑暗遮罩，至少让深水区变黑
        ctx.fillStyle = `rgba(0, 2, 8, ${maskAlpha})`;
        ctx.fillRect(0, 0, logicW, logicH);
    }

    profileEnd('draw.lighting');
    if(isMazeMode && state.mazeRescue.caveRockRoom){ctx.save();ctx.translate(logicW/2+shakeX,logicH/2+shakeY);ctx.scale(zoom,zoom);ctx.translate(-camX,-camY);drawCaveRock(ctx,viewL,viewR,viewT,viewB,zoom);ctx.restore();}
    if (isMazeMode) {
        ctx.save();
        ctx.translate(logicW / 2 + shakeX, logicH / 2 + shakeY);
        ctx.scale(zoom, zoom);
        ctx.translate(-camX, -camY);
        drawRescueTarget(ctx, tapeVisual);
        ctx.restore();
    }

    profileBegin('draw.overlay');

    // 绘制亮色悬浮尘埃（光照后，被手电照亮的尘埃散射发光）
    ctx.save();
    ctx.translate(logicW/2 + shakeX, logicH/2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    drawDustLitLayer(ctx, viewL, viewR, viewT, viewB, zoom, playerFlashlightActive);
    ctx.restore();

    // 绘制图鉴发现提示飘字（世界空间，但不被光照压暗，在光照层之上）
    // 故意挂在这里：被手电发现的瞬间，提示字要"跳"出来让玩家看到，黑暗区也可见
    if (isMazeMode && state.mazeRescue && state.mazeRescue.phase === 'play') {
        ctx.save();
        ctx.translate(logicW/2 + shakeX, logicH/2 + shakeY);
        ctx.scale(zoom, zoom);
        ctx.translate(-camX, -camY);
        drawRelicHintsWorld(ctx, viewL, viewR, viewT, viewB);
        ctx.restore();
    }
    ctx.save();
    ctx.translate(logicW/2 + shakeX, logicH/2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    for(let p of particles) {
        if(p.type !== 'silt') continue;
        let siltAlpha = p.alpha * Math.max(0, p.life);
        if (siltAlpha < 0.005) continue;
        // 迷宫模式：泥沙颜色跟随区域主题
        if (isMazeMode && state.mazeRescue.sceneThemeMap) {
            const particleColor = getMazeParticleColorByWorld(p.x, p.y, renderTs, renderRows, renderCols, siltAlpha);
            if (particleColor) {
                ctx.fillStyle = particleColor;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI*2); ctx.fill();
                continue;
            }
        }
        ctx.fillStyle = `rgba(120, 100, 80, ${siltAlpha})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI*2); ctx.fill();
    }
    ctx.restore();

    if (isMazeMode && state.mazeRescue.phase === 'play') {
        ctx.save();
        ctx.translate(logicW / 2 + shakeX, logicH / 2 + shakeY);
        ctx.scale(zoom, zoom);
        ctx.translate(-camX, -camY);
        drawRopeApproachWorld(ctx, zoom, {
            left: camX - logicW / (2 * zoom), right: camX + logicW / (2 * zoom),
            top: camY - logicH / (2 * zoom), bottom: camY + logicH / (2 * zoom),
        });
        drawRopeAimWorld(ctx);
        drawActionPreviewWorld(ctx);
        drawInteractionOverlayWorld(ctx);
        ctx.restore();
    }

    // 旧主线 blackScreen（开场黑屏过渡）已废弃。

    // 红色叠加（濒死状态）
    if(state.fx.redOverlay > 0.001) {
        let t = state.fx.redOverlay;
        let r = Math.floor(255 * (1-t) + 61 * t);
        let g = Math.floor(0 * (1-t) + 3 * t);
        let b = Math.floor(0 * (1-t) + 3 * t);
        let alpha = Number(state.fx.redOverlay.toFixed(3));
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.fillRect(0, 0, logicW, logicH);
    }

    profileEnd('draw.overlay');
    profileBegin('draw.ui');
    // 3. 绘制 UI
    drawUI();
    drawControls();
    drawWheelButton();
    drawWheel();
    drawActionControls(ctx);
    drawInteractionHUD(ctx);

    drawFishThreatDirection(ctx, logicW, logicH, camX, camY, zoom);

    // 绘制凶猛鱼被咬特效（在 UI 之上，屏幕空间）
    drawFishBiteEffect(ctx, logicW, logicH);

    profileEnd('draw.ui');
    profileBegin('draw.transition');
    // 4. 过渡动画
    if(state.transition && state.transition.active) {
        ctx.save();
        
        let t = state.transition.alpha;
        
        let bgR = 0, bgG = 17, bgB = 51;
        if (state.transition.mode === 'in') {
            bgR = 0; bgG = 60; bgB = 100;
        }
        
        ctx.fillStyle = `rgba(${bgR}, ${bgG}, ${bgB}, ${t})`;
        ctx.fillRect(0, 0, logicW, logicH);
        
        if (state.transition.bubbles) {
            for(let b of state.transition.bubbles) {
                let alpha = t * 0.6;
                if(alpha > 1) alpha = 1;
                
                ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
                
                ctx.beginPath();
                ctx.arc(b.x, b.y, b.size, 0, Math.PI*2);
                ctx.fill();
                
                ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 1.5})`;
                ctx.beginPath();
                ctx.arc(b.x - b.size*0.3, b.y - b.size*0.3, b.size*0.2, 0, Math.PI*2);
                ctx.fill();
            }
        }
        
        ctx.restore();
    }

    // 手动挡调试辅助线（在所有游戏内容之上、GM面板之下绘制）
    if (CONFIG.driveMode === 'manual' && CONFIG.manualDrive.debugDraw &&
        (state.screen === 'play' || state.screen === 'fishArena' || state.screen === 'mazeRescue')) {
        const cx = CONFIG.screenWidth / 2 + (player.x - camX) * zoom;
        const cy = CONFIG.screenHeight / 2 + (player.y - camY) * zoom;
        const speed = Math.hypot(player.vx, player.vy);
        const md = state.manualDrive;

        // 辅助线长度缩放
        const lineLen = 60;
        const velScale = 15;

        // 1. 身体朝向（绿色实线）
        ctx.strokeStyle = '#0f0';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(player.angle) * lineLen, cy + Math.sin(player.angle) * lineLen);
        ctx.stroke();
        // 朝向箭头
        const arrowSize = 8;
        const arrowAngle = player.angle;
        ctx.fillStyle = '#0f0';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(arrowAngle) * lineLen, cy + Math.sin(arrowAngle) * lineLen);
        ctx.lineTo(cx + Math.cos(arrowAngle) * (lineLen - arrowSize) + Math.cos(arrowAngle + 2.5) * arrowSize,
                   cy + Math.sin(arrowAngle) * (lineLen - arrowSize) + Math.sin(arrowAngle + 2.5) * arrowSize);
        ctx.lineTo(cx + Math.cos(arrowAngle) * (lineLen - arrowSize) + Math.cos(arrowAngle - 2.5) * arrowSize,
                   cy + Math.sin(arrowAngle) * (lineLen - arrowSize) + Math.sin(arrowAngle - 2.5) * arrowSize);
        ctx.fill();

        // 2. 速度向量（黄色实线）
        if (speed > 0.1) {
            ctx.strokeStyle = '#ff0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + player.vx * velScale, cy + player.vy * velScale);
            ctx.stroke();
        }

        // 3. 输入方向（红色虚线，只在有输入时显示）
        if (md.hasInput) {
            ctx.strokeStyle = '#f44';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.cos(md.lastInputAngle) * lineLen * 0.8,
                       cy + Math.sin(md.lastInputAngle) * lineLen * 0.8);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // 4. 前向/侧向速度分量（小文字）
        const cosA = Math.cos(player.angle);
        const sinA = Math.sin(player.angle);
        const vFwd = player.vx * cosA + player.vy * sinA;
        const vLat = -player.vx * sinA + player.vy * cosA;

        ctx.font = '11px monospace';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'left';
        ctx.fillText(`速度: ${speed.toFixed(2)}`, cx + 40, cy - 45);
        ctx.fillStyle = '#0f0';
        ctx.fillText(`前向: ${vFwd.toFixed(2)}`, cx + 40, cy - 33);
        ctx.fillStyle = '#f80';
        ctx.fillText(`侧向: ${vLat.toFixed(2)}`, cx + 40, cy - 21);

        // 5. 身体朝向与输入方向的夹角
        if (md.hasInput) {
            let diff = md.lastInputAngle - player.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            ctx.fillStyle = '#f44';
            ctx.fillText(`偏差: ${(diff * 180 / Math.PI).toFixed(1)}°`, cx + 40, cy - 9);
        }
    }

    profileEnd('draw.transition');
    profileBegin('draw.gm');
    // 5. GM 工具面板（最顶层）
    // 全局音频开关按钮已由左上角 HUD 管理器（HUDTopLeft）接管，此处不再独立绘制
    drawGMButton(ctx);
    drawGMPanel(ctx);
    drawPerfHUD(ctx);
    drawCaveRockTrialExit(ctx);
    profileEnd('draw.gm');
}

export function draw() {
    drawFrame();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!isWorldNavigationOpen() && !worldAssetsBlocked()) drawScreenOrientationButton(ctx);
    ctx.restore();
}

// =============================================
// 玩家潜水员配色：根据当前装备的潜水衣 / 脚蹼变化
// =============================================
// 视觉差异化：让玩家看到装备升级后角色"穿戴换了一身"，提供升级反馈
//
// 三档潜水衣：
//   suitBasic（保底）：默认深灰蓝，气瓶白银色 → 普通休闲潜水
//   suitDeep（深水）：深海军蓝，气瓶银色 + 黄色腰带 accent → 厚重防压
//   suitCCR（循环呼吸）：深棕红服 + 翠绿色"气瓶"（实际是 CO2 吸收罐），银色配饰 → 闭式循环装备
//
// 两档脚蹼：
//   finsBasic / finsEndurance：与服装同色（默认）
//   finsRacing：橙红色高亮（速度感）
function buildPlayerDiverColors(): {
    suit?: string; body?: string; tank?: string; mask?: string;
    fin?: string; accent?: string; skin?: string;
} {
    const ex: any = (state as any).extraction;
    const suit: string = ex?.equipped?.suit || 'suitBasic';
    const fins: string = ex?.equipped?.fins || 'finsBasic';

    let suitColor: string;
    let bodyColor: string;
    let tankColor: string;
    let maskColor: string;
    let accentColor: string;

    switch (suit) {
        case 'suitDeep':
            // 厚重深海军蓝潜水衣，金属银气瓶
            suitColor = '#1c3654';
            bodyColor = '#5a7088';
            tankColor = '#aab8c4';
            maskColor = '#ffd35a';   // 金黄色面镜（深水款标志）
            accentColor = '#e0b85c'; // 黄色腰带 / 缝线
            break;
        case 'suitCCR':
            // 闭式循环呼吸器：暗棕红服 + 翠绿气瓶（CO2 吸收罐）
            suitColor = '#3a2820';
            bodyColor = '#7a5247';
            tankColor = '#3da46a';   // 标志性的绿色循环罐
            maskColor = '#cfd6dc';
            accentColor = '#c8c0b4'; // 银色管路配饰
            break;
        case 'suitBasic':
        default:
            // 起步装：默认配色（与原 RenderDiver 默认值一致）
            suitColor = '#2d3b43';
            bodyColor = '#576b74';
            tankColor = '#c7d8df';
            maskColor = '#8ea1ab';
            accentColor = '#5f7078';
            break;
    }

    // 脚蹼颜色：竞速款独立高亮，其他与服装同色
    const finColor = fins === 'finsRacing' ? '#d96a3a' : suitColor;

    return {
        suit: suitColor,
        body: bodyColor,
        tank: tankColor,
        mask: maskColor,
        fin: finColor,
        accent: accentColor,
        // skin 不变（玩家肤色与装备无关）
    };
}
