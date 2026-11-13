// 风格化布带：世界坐标中的弹簧跟随与段长约束，保留水流方向和运动历史。
// 它用于验证毛巾传达水流的方案，不求解流体或布料碰撞。
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const N = 18;
const point = (x, y) => ({ x, y });

export function createTowels(): any {
  return { time: 0, phase: 0, scale: 1, initialized: false, flow: point(-1, -.2), speed: 0, strands: [] };
}

export function resetTowels(state) { Object.assign(state, createTowels()); }

function targetPoint(anchor, direction, length, s, phase, speed, far) {
  const tension = clamp(speed / 150, 0, 1);
  const lift = Math.sin(s * Math.PI * .85) * (11 - tension * 7);
  const wave = Math.sin(phase - s * 6 + (far ? 1.3 : 0)) * (1 + s * s * 4.5);
  const bend = (lift + wave) * length / (far ? 53 : 66);
  return point(anchor.x + direction.x * length * s - direction.y * bend,
    anchor.y + direction.y * length * s + direction.x * bend);
}

export function updateTowels(state, dt, input) {
  const scale = Math.max(.05, input.scale || 1);
  const anchors = input.anchors;
  const velocity = input.velocity || point(0, 0);
  const current = input.current ? -3 * scale : 0;
  const fx = current - velocity.x, fy = -2 * scale - velocity.y * .45;
  const flowLength = Math.hypot(fx, fy) || 1;
  // A faint upward lift keeps a hovering towel readable when the current is off.
  const desired = point(fx / flowLength, fy / flowLength);
  if (!state.initialized) {
    state.flow = point(desired.x, desired.y);
    state.scale = scale;
    state.strands = anchors.map((anchor, index) => {
      const length = (index === 0 ? 53 : 66) * scale;
      return { anchor: { ...anchor }, length, nodes: Array.from({ length: N + 1 }, (_, i) => {
        const p = targetPoint(anchor, state.flow, length, i / N, 0, 0, index === 0);
        return { ...p, vx: 0, vy: 0 };
      }) };
    });
    state.initialized = true;
  }
  dt = clamp(Number.isFinite(dt) ? dt : 0, 0, .05);
  if (!dt) return state;
  const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
  const oldAnchors = state.strands.map(s => ({ ...s.anchor }));
  for (let step = 0; step < steps; step++) {
    state.time += h;
    state.speed += (flowLength / scale - state.speed) * (1 - Math.exp(-3 * h));
    state.phase += h * (1.8 + Math.min(1.5, state.speed * .012));
    const follow = 1 - Math.exp(-2.8 * h);
    state.flow.x += (desired.x - state.flow.x) * follow;
    state.flow.y += (desired.y - state.flow.y) * follow;
    // Keep the direction continuous through a reversal instead of flipping the cloth.
    const norm = Math.hypot(state.flow.x, state.flow.y) || 1;
    const direction = point(state.flow.x / norm, state.flow.y / norm);
    state.strands.forEach((strand, index) => {
      const anchor = point(oldAnchors[index].x + (anchors[index].x - oldAnchors[index].x) * (step + 1) / steps,
        oldAnchors[index].y + (anchors[index].y - oldAnchors[index].y) * (step + 1) / steps);
      const nodes = strand.nodes, segment = strand.length / N;
      nodes[0].x = anchor.x; nodes[0].y = anchor.y;
      for (let i = 1; i <= N; i++) {
        const s = i / N, p = nodes[i];
        const target = targetPoint(anchor, direction, strand.length, s, state.phase, state.speed, index === 0);
        // Response softens along the length: the tail arrives after the shoulder.
        const omega = 15 - s * 7;
        p.vx += ((target.x - p.x) * omega * omega - 2 * omega * p.vx) * h;
        p.vy += ((target.y - p.y) * omega * omega - 2 * omega * p.vy) * h;
        const v = Math.hypot(p.vx, p.vy), max = 210 * scale;
        if (v > max) { p.vx *= max / v; p.vy *= max / v; }
        p.x += p.vx * h; p.y += p.vy * h;
      }
      // Bend resistance removes tiny accordion folds during a side-view cut.
      // Compression is allowed briefly; forcing every short segment to full length
      // when the shoulder crosses the tail creates an ugly zigzag pile.
      for (let pass = 0; pass < 3; pass++) {
        const before = nodes.map(p => point(p.x, p.y));
        for (let i = 1; i < N; i++) {
          nodes[i].x += ((before[i - 1].x + before[i + 1].x) * .5 - before[i].x) * .28;
          nodes[i].y += ((before[i - 1].y + before[i + 1].y) * .5 - before[i].y) * .28;
        }
      }
      // Bound extension while retaining one broad, smooth bend under compression.
      for (let pass = 0; pass < 5; pass++) {
        nodes[0].x = anchor.x; nodes[0].y = anchor.y;
        for (let i = 1; i <= N; i++) {
          const a = nodes[i - 1], b = nodes[i];
          const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
          if (distance <= segment * 1.08) continue;
          const error = (distance - segment * 1.08) / distance;
          const share = i === 1 ? 1 : .5;
          b.x -= dx * error * share; b.y -= dy * error * share;
          if (i > 1) { a.x += dx * error * .5; a.y += dy * error * .5; }
        }
      }
      strand.anchor = anchor;
    });
  }
  return state;
}

function traceEdge(ctx, points, first) {
  if (first) ctx.moveTo(points[0].x, points[0].y); else ctx.lineTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    ctx.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
  }
  ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
}

export function drawTowels(ctx, state) {
  if (!state.initialized) return;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  state.strands.forEach((strand, index) => {
    const top: any[] = [], bottom: any[] = [], nodes = strand.nodes;
    nodes.forEach((p, i) => {
      const a = nodes[Math.max(0, i - 1)], b = nodes[Math.min(N, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      const width = (index === 0 ? 2.1 : 3.5) * state.scale * (1 - i / N * .22);
      top.push(point(p.x - dy / d * width, p.y + dx / d * width));
      bottom.push(point(p.x + dy / d * width, p.y - dx / d * width));
    });
    ctx.beginPath(); traceEdge(ctx, top, true); traceEdge(ctx, bottom.reverse(), false); ctx.closePath();
    const anchor = strand.anchor, gradient = ctx.createLinearGradient(anchor.x, anchor.y - 20 * state.scale, anchor.x, anchor.y + 5 * state.scale);
    gradient.addColorStop(0, index === 0 ? '#b8c9c4' : '#f0eee0');
    gradient.addColorStop(1, index === 0 ? '#8aaba8' : '#b9cdc7');
    ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath(); traceEdge(ctx, top, true); ctx.strokeStyle = index === 0 ? '#c0d1c9' : '#f1f1e4'; ctx.lineWidth = .6 * state.scale; ctx.stroke();
    const end = nodes[N], pre = nodes[N - 1], d = Math.hypot(end.x - pre.x, end.y - pre.y) || 1;
    for (let j = -1; j <= 1; j++) {
      const x = end.x - (end.y - pre.y) / d * j * state.scale, y = end.y + (end.x - pre.x) / d * j * state.scale;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (end.x - pre.x) / d * 1.6 * state.scale, y + (end.y - pre.y) / d * 1.6 * state.scale);
      ctx.lineWidth = .5 * state.scale; ctx.stroke();
    }
  });
  ctx.restore();
}
