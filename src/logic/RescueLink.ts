import { CONFIG } from '../core/config';
import { state, player, input } from '../core/state';
import { createRescueRagdoll } from './RescueRagdoll';
import { playSFX } from '../audio/AudioManager';
import { checkMazeCollision } from './Collision';
import { isLineOfSight } from '../world/Visibility';
import { getRopeContact, traceWovenRopes } from './Rope';

const CONTACT_DISTANCE = 28, RELEASE_DISTANCE = 34, APPROACH_SPEED = 1.35;
export interface RescueWorkPose {
    kind: 'stun' | 'tie'; phase: 'approach' | 'perform';
    x: number; y: number; progress: number; applied: boolean;
}
interface RescueWork extends RescueWorkPose {
    maze: any; holdStart: number; touchId: number | null; lastUpdate: number; elapsed: number;
}
let work: RescueWork | null = null;
function currentHold() {
    const maze = state.mazeRescue;
    return maze && maze.phase === 'play' && !maze.npcRescued && state.npc.active && maze.npcRescueHolding ? maze : null;
}
function feedback(text: string) {
    state.interaction.feedback = { point: { x: state.npc.x, y: state.npc.y }, text, success: false, timer: 100 };
}
export function cancelRescueLink(message?: string) {
    const maze = state.mazeRescue;
    if (maze) { maze.npcRescueHolding = false; maze.npcRescueHoldStart = 0; maze.npcRescueTouchId = null; }
    work = null;
    if (message) feedback(message);
}
function clearContact() {
    return isLineOfSight(player.x, player.y, state.npc.x, state.npc.y, CONFIG.maze.npcRescueRange);
}
function ensureWork(now: number): RescueWork | null {
    const maze = currentHold();
    if (!maze) { work = null; return null; }
    if (!work || work.maze !== maze || work.holdStart !== maze.npcRescueHoldStart || work.touchId !== maze.npcRescueTouchId) {
        work = { maze, holdStart: maze.npcRescueHoldStart, touchId: maze.npcRescueTouchId,
            kind: maze.npcStunned ? 'tie' : 'stun', phase: Math.hypot(player.x - state.npc.x, player.y - state.npc.y) <= CONTACT_DISTANCE ? 'perform' : 'approach',
            x: state.npc.x, y: state.npc.y, progress: 0, applied: false, elapsed: 0, lastUpdate: now };
    }
    return work;
}
/** 80px remains the discovery/touch range; the hold first swims into actual arm reach. */
export function beginRescueLink(touchId: number, now = Date.now()): boolean {
    const maze = state.mazeRescue;
    if (!maze || maze.phase !== 'play' || maze.npcRescued || !state.npc.active ||
        Math.hypot(player.x - state.npc.x, player.y - state.npc.y) >= CONFIG.maze.npcRescueRange) return false;
    if (!clearContact()) { feedback('岩壁挡住了，先绕到他身边'); return false; }
    maze.npcRescueHolding = true; maze.npcRescueHoldStart = now; maze.npcRescueTouchId = touchId;
    work = null; ensureWork(now); return true;
}
/** Read-only: rendering never advances the approach, action clock or hit. */
export function getRescueWorkPose(): RescueWorkPose | null {
    const maze = currentHold();
    if (!maze || !work || work.maze !== maze || work.holdStart !== maze.npcRescueHoldStart || work.touchId !== maze.npcRescueTouchId) return null;
    return { kind: work.kind, phase: work.phase, x: work.x, y: work.y, progress: work.progress, applied: work.applied };
}
/** Before ordinary propulsion. Position still advances through the game's normal collision and buoyancy path. */
export function updateRescueApproach(now = Date.now()): boolean {
    const action = ensureWork(now);
    if (!action) return false;
    const dx = state.npc.x - player.x, dy = state.npc.y - player.y, distance = Math.hypot(dx, dy);
    const steering = input.move <= 0 && !Object.keys(state.manualDrive.activeTouches).length;
    if (steering && distance > .1) {
        const angle = Math.atan2(dy, dx), delta = Math.atan2(Math.sin(angle - player.angle), Math.cos(angle - player.angle));
        player.angle += delta * .22; player.targetAngle = player.angle;
    }
    if (action.phase !== 'approach' || action.applied) return false;
    if (distance >= CONFIG.maze.npcRescueRange) { cancelRescueLink('离得太远，先游近一点'); return false; }
    if (!clearContact()) { cancelRescueLink('接近受阻，先绕到他身边'); return false; }
    if (distance <= CONTACT_DISTANCE) return false;
    // A second finger/joystick remains authoritative; holding the casualty never steals it.
    if (!steering) return false;
    const speed = Math.min(APPROACH_SPEED, distance - CONTACT_DISTANCE + .1);
    const next = { x: player.x + dx / distance * speed, y: player.y + dy / distance * speed };
    if (checkMazeCollision(next.x, next.y, state.mazeRescue) || getRopeContact(player)?.kind === 'snag' ||
        traceWovenRopes(player, next, CONFIG.maze.playerRadius)) {
        cancelRescueLink('接近受阻，先换个位置'); player.vx = player.vy = 0; return true;
    }
    player.vx = dx / distance * speed; player.vy = dy / distance * speed;
    return true;
}
/** Only real, uninterrupted contact advances the action. A background pause cannot finish a strike. */
export function updateRescueLink(now = Date.now()): void {
    const action = ensureWork(now), maze = currentHold();
    if (!action || !maze) return;
    const distance = Math.hypot(player.x - state.npc.x, player.y - state.npc.y);
    if (distance >= CONFIG.maze.npcRescueRange) { cancelRescueLink('失去接触，救援动作取消'); return; }
    if (!clearContact()) { cancelRescueLink('岩壁挡住了，救援动作取消'); return; }
    action.x = state.npc.x; action.y = state.npc.y;
    if (!action.applied && distance > RELEASE_DISTANCE) {
        action.phase = 'approach'; action.elapsed = action.progress = 0; action.lastUpdate = now; return;
    }
    if (action.phase === 'approach') {
        if (distance > CONTACT_DISTANCE) { action.lastUpdate = now; return; }
        action.phase = 'perform'; action.elapsed = action.progress = 0; action.lastUpdate = now;
        player.vx *= .25; player.vy *= .25;
    }
    const dt = Math.max(0, Math.min(.05, (now - action.lastUpdate) / 1000)); action.lastUpdate = now;
    action.elapsed += dt;
    const duration = action.kind === 'tie' ? CONFIG.maze.npcRescueHoldDuration : CONFIG.maze.npcStunHoldDuration;
    action.progress = Math.min(1, action.elapsed / duration);
    if (action.kind === 'stun' && !action.applied && action.progress >= .65) {
        action.applied = true; maze.npcStunned = true; maze.npcStunnedAt = now;
        maze.rescueRagdoll = createRescueRagdoll(state.npc.vx, state.npc.vy); state.npc.state = 'limp';
        const dx = state.npc.x - player.x, dy = state.npc.y - player.y, dist = Math.hypot(dx, dy) || 1;
        state.npc.vx += dx / dist * .9; state.npc.vy += dy / dist * .9;
        state.npc.distressActive = false; state.npc.distressBubbles = []; state.npc.distressHalos = [];
        playSFX('rescueBonk', { volume: .8 });
    }
    if (action.progress < 1) return;
    if (action.kind === 'tie') {
        maze.npcRescued = true; maze.npcSecuredAt = now; state.npc.state = 'limp';
    }
    cancelRescueLink();
}
