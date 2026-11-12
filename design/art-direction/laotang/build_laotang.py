"""老唐 · 潜水造型（脚本生成，可重复）。供实际游戏评审，不是手工雕刻母版。

用法（独立后台进程，不影响已打开的 Blender）：
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
    --python design/art-direction/laotang/build_laotang.py -- --output node_modules/.cache/laotang

输出：asset/laotang.bin + asset/laotang.json（评审页读取）、laotang.blend、preview-*.png。
坐标单位为米：+X 朝头顶（俯卧时的前进方向），+Z 背部，+Y 身体左侧，髋关节在原点。
身高 1.76 米、约七头身。基础姿态即滑行姿态：右手前伸握手电，左手背在腰后搭着绳盘。

LTSK v1（小端）：20 字节头 <4sHHIII（标识、版本、顶点步长、顶点数、索引数、骨骼数）；
每顶点 24 字节 <3f3h4B2x（位置、SNORM16 法线、材质号、骨骼0、骨骼1、骨骼0权重/255）；随后 Uint16 三角索引。
"""
import bpy, bmesh, sys, json, math, struct, hashlib, argparse
from pathlib import Path
import numpy as np
from mathutils import Vector

# ---------------------------------------------------------------- 基础几何
def nrm(v):
    v = np.asarray(v, float); return v / np.linalg.norm(v)

def smooth(a, b, v):
    t = np.clip((np.asarray(v, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def catmull(P, sub):
    P = np.asarray(P, float); n = len(P); out = []
    for i in range(n - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, n - 1)]
        for s in range(sub):
            t = s / sub
            out.append(.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(P[-1]); return np.array(out)

def loft(rows, up=(0, 0, 1), segs=20, sub=5, cap=.9):
    """rows: (x, y, z, a, b)。a 是沿侧向的半宽，b 是沿 up 方向的半厚。两端带圆头。"""
    C = catmull(rows, sub); P = C[:, :3]; A = np.maximum(C[:, 3], 1e-4); B = np.maximum(C[:, 4], 1e-4)
    up = np.asarray(up, float); T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]
    def frame(t):
        u = nrm(up - t * np.dot(up, t)); return np.cross(u, t), u
    rings = []; caps = 4
    s, u = frame(T[0]); r0 = min(A[0], B[0]) * cap
    for k in range(caps, 0, -1):
        al = k / (caps + 1) * math.pi / 2; rings.append((P[0] - T[0] * r0 * math.sin(al), s, u, A[0] * math.cos(al), B[0] * math.cos(al)))
    for i in range(len(P)):
        s, u = frame(T[i]); rings.append((P[i], s, u, A[i], B[i]))
    s, u = frame(T[-1]); r1 = min(A[-1], B[-1]) * cap
    for k in range(1, caps + 1):
        al = k / (caps + 1) * math.pi / 2; rings.append((P[-1] + T[-1] * r1 * math.sin(al), s, u, A[-1] * math.cos(al), B[-1] * math.cos(al)))
    V = []; F = []; ang = np.linspace(0, 2 * math.pi, segs, endpoint=False)
    for c, s, u, a, b in rings:
        for th in ang: V.append(c + s * a * math.cos(th) + u * b * math.sin(th))
    m = len(rings)
    for r in range(m - 1):
        for j in range(segs):
            k = (j + 1) % segs; F.append((r * segs + j, r * segs + k, (r + 1) * segs + k, (r + 1) * segs + j))
    p0 = len(V); V.append(P[0] - T[0] * r0); p1 = len(V); V.append(P[-1] + T[-1] * r1)
    for j in range(segs):
        k = (j + 1) % segs; F.append((p0, k, j)); F.append((p1, (m - 1) * segs + j, (m - 1) * segs + k))
    return np.array(V), F

def ellipsoid(c, r, R=None, useg=24, vseg=14):
    V = []; F = []
    for i in range(1, vseg):
        ph = math.pi * i / vseg
        for j in range(useg):
            th = 2 * math.pi * j / useg; V.append((math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th), math.cos(ph)))
    top = len(V); V.append((0, 0, 1)); bot = len(V); V.append((0, 0, -1))
    for i in range(vseg - 2):
        for j in range(useg):
            k = (j + 1) % useg; F.append((i * useg + j, i * useg + k, (i + 1) * useg + k, (i + 1) * useg + j))
    for j in range(useg):
        k = (j + 1) % useg; F.append((top, k, j)); F.append((bot, (vseg - 2) * useg + j, (vseg - 2) * useg + k))
    V = np.array(V) * np.asarray(r, float)
    if R is not None: V = V @ np.asarray(R, float).T
    return V + np.asarray(c, float), F

def lathe(origin, axis, profile, segs=20, ref=(0, 0, 1)):
    """profile: [(沿轴距离, 半径)]；半径为 0 的点收成极点。"""
    a = nrm(axis); u = np.asarray(ref, float); u = u - a * np.dot(u, a)
    if np.linalg.norm(u) < 1e-6: u = np.array([0, 1., 0]) - a * a[1]
    u = nrm(u); s = np.cross(a, u); V = []; F = []; rows = []
    for t, r in profile:
        c = np.asarray(origin, float) + a * t
        if r <= 1e-6: rows.append([len(V)]); V.append(c)
        else:
            rows.append(list(range(len(V), len(V) + segs)))
            for j in range(segs):
                th = 2 * math.pi * j / segs; V.append(c + (u * math.cos(th) + s * math.sin(th)) * r)
    for i in range(len(rows) - 1):
        A, B = rows[i], rows[i + 1]
        for j in range(segs):
            k = (j + 1) % segs
            if len(A) == 1 and len(B) > 1: F.append((A[0], B[j], B[k]))
            elif len(A) > 1 and len(B) == 1: F.append((A[j], B[0], A[k]))
            elif len(A) > 1: F.append((A[j], B[j], B[k], A[k]))
    return np.array(V), F

def box(c, h, R=None):
    V = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * np.asarray(h, float)
    if R is not None: V = V @ np.asarray(R, float).T
    return V + np.asarray(c, float), [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]

def band(path, normals, half_w, half_t, closed=True):
    """沿路径的扁带。normals 是厚度方向，宽度方向取切线叉乘厚度方向。"""
    P = np.asarray(path, float); N = np.asarray(normals, float); n = len(P); V = []; F = []
    for i in range(n):
        t = nrm(P[(i + 1) % n] - P[i - 1]) if closed else nrm(P[min(i + 1, n - 1)] - P[max(i - 1, 0)])
        nn = nrm(N[i] - t * np.dot(N[i], t)); w = np.cross(t, nn)
        for sw, st in ((-1, -1), (1, -1), (1, 1), (-1, 1)): V.append(P[i] + w * half_w * sw + nn * half_t * st)
    for i in range(n if closed else n - 1):
        a = i * 4; b = ((i + 1) % n) * 4
        for q in range(4): F.append((a + q, a + (q + 1) % 4, b + (q + 1) % 4, b + q))
    if not closed: F.append((0, 1, 2, 3)); F.append(((n - 1) * 4 + 3, (n - 1) * 4 + 2, (n - 1) * 4 + 1, (n - 1) * 4))
    return np.array(V), F

def torus(c, R, major, minor, segM=30, segm=8):
    ma, mb = major if isinstance(major, tuple) else (major, major); V = []; F = []; R = np.asarray(R, float)
    for i in range(segM):
        th = 2 * math.pi * i / segM; centre = np.array([ma * math.cos(th), mb * math.sin(th), 0]); out = nrm([mb * math.cos(th), ma * math.sin(th), 0])
        for j in range(segm):
            ph = 2 * math.pi * j / segm; V.append(centre + out * minor * math.cos(ph) + np.array([0, 0, minor * math.sin(ph)]))
    for i in range(segM):
        for j in range(segm):
            a = i * segm + j; b = i * segm + (j + 1) % segm; c2 = ((i + 1) % segM) * segm + (j + 1) % segm; d = ((i + 1) % segM) * segm + j; F.append((a, b, c2, d))
    return np.array(V) @ R.T + np.asarray(c, float), F

def join(*meshes):
    V = []; F = []; off = 0
    for v, f in meshes:
        V.append(np.asarray(v, float)); F += [tuple(i + off for i in face) for face in f]; off += len(v)
    return np.vstack(V), F

def mirror(mesh):
    v, f = mesh; return np.asarray(v) * np.array([1, -1, 1]), f

I3 = np.eye(3)

# ---------------------------------------------------------------- 骨骼与权重
BONES = [('pelvis', -1, (.05, 0, 0)), ('chest', 0, (.20, 0, .02)), ('head', 1, (.655, 0, .078)),
         ('thighL', 0, (0, .092, -.005)), ('shinL', 3, (-.43, .090, -.005)), ('footL', 4, (-.845, .090, 0)), ('finL', 5, (-1.14, .092, -.006)),
         ('thighR', 0, (0, -.092, -.005)), ('shinR', 7, (-.43, -.090, -.005)), ('footR', 8, (-.845, -.090, 0)), ('finR', 9, (-1.14, -.092, -.006))]
PELVIS, CHEST, HEAD, THL, SHL, FOL, FIL, THR, SHR, FOR, FIR = range(11)

def rigid(b):
    return lambda P: (np.full(len(P), b), np.full(len(P), b), np.ones(len(P)))

def w_torso(P):
    """腰椎处由骨盆过渡到胸腔；腿部在髋和膝各有一段过渡。大腿根内侧留给骨盆，避免两腿反向时撕开裆部。"""
    x, y = P[:, 0], P[:, 1]; n = len(P)
    b0 = np.full(n, PELVIS); b1 = np.full(n, CHEST); w0 = 1 - smooth(.06, .30, x)
    for side, th, sh in ((1, THL, SHL), (-1, THR, SHR)):
        leg = (y * side > 0) & (x < .06)
        lat = np.where(x > -.16, smooth(.012, .05, np.abs(y)), 1.0)
        wt = (1 - smooth(-.10, .05, x)) * lat; wk = 1 - smooth(-.50, -.37, x)
        up = leg & (x > -.37); b0[up] = PELVIS; b1[up] = th; w0[up] = 1 - wt[up]
        lo = leg & (x <= -.37); b0[lo] = th; b1[lo] = sh; w0[lo] = 1 - wk[lo]
    return b0, b1, w0

def w_neck(P):
    a = np.array([.585, 0, .040]); d = np.array([.655, 0, .078]) - a; t = ((P - a) @ d) / (d @ d)
    return np.full(len(P), CHEST), np.full(len(P), HEAD), 1 - smooth(.15, 1.05, t)

def w_fin(foot, fin):
    return lambda P: (np.full(len(P), foot), np.full(len(P), fin), smooth(-1.27, -1.05, P[:, 0]))

# ---------------------------------------------------------------- 头部局部坐标
EXT = math.radians(50)                                   # 游泳时抬头的颈部后伸角
UP_H = np.array([math.cos(EXT), 0, math.sin(EXT)]); FWD_H = np.array([math.sin(EXT), 0, -math.cos(EXT)]); LEFT = np.array([0, 1., 0])
HM = np.stack([FWD_H, LEFT, UP_H], axis=1)               # 列向量：脸朝向、左、头顶
HC = np.array([.655, 0, .078]) + UP_H * .040 + FWD_H * .022
CRAN = np.array([.100, .083, .115])
def hp(f, l, u): return HC + HM @ np.array([f, l, u], float)

def hairline(f, l):
    front = .066 + .012 * smooth(.03, .07, l)
    side = .004 + (front - .004) * smooth(.005, .055, f)
    back = -.060 + .064 * smooth(-.06, -.01, f)
    th = np.where(f > -.01, side, back)
    return th - .018 * np.exp(-((f - .018) / .012) ** 2)

def hair():
    """整块闭合的头发：有头发处鼓出头皮，其余沉在头皮下面，发际线由两个面的交线自然形成。"""
    V, F = ellipsoid((0, 0, 0), (1, 1, 1), None, useg=64, vseg=40); out = []
    for d in V:
        p = d * CRAN; f, l, u = p; m = float(smooth(-.006, .008, u - hairline(f, abs(l))))
        vol = .004 + .004 * max(0, d[2]) ** 2 + .003 * float(smooth(-.02, -.09, f)) + .011 * math.exp(-((f - .060) / .034) ** 2 - ((l + .012) / .050) ** 2) * max(0, d[2])
        out.append(p + nrm(p / CRAN ** 2) * (-.006 + m * (.006 + vol)))
    return np.array(out) @ HM.T + HC, F

# ---------------------------------------------------------------- 造型
MATERIALS = [('skin', (208, 163, 132)), ('hair', (216, 218, 214)), ('suit', (46, 56, 80)), ('fin', (64, 76, 82)),
             ('steel', (150, 156, 158)), ('dark', (58, 62, 68)), ('rope', (212, 172, 54)), ('pad', (224, 120, 48)),
             ('band', (176, 180, 180)), ('rubber', (30, 32, 36)), ('glass', (70, 110, 128)), ('cream', (226, 214, 182)), ('lamp', (245, 238, 210))]
MAT = {name: i for i, (name, _) in enumerate(MATERIALS)}
PARTS = []
HEAD_SCALE = 1.08; HEAD_PIVOT = np.array([.655, 0, .078])
def grow(P): return HEAD_PIVOT + (np.asarray(P, float) - HEAD_PIVOT) * HEAD_SCALE
def part(name, mat, mesh, weights, voxel=None, smooth_it=0, target=None, sharp=42, head=False):
    if head: mesh = (grow(mesh[0]), mesh[1])
    PARTS.append(dict(name=name, mat=MAT[mat], mesh=mesh, weights=weights, voxel=voxel, smooth=smooth_it, target=target, sharp=sharp))

def build_parts():
    # 躯干：髋略宽、腰有一点中年的厚度、上背微圆、肩中等宽。
    torso = loft([(-.115, 0, 0, .110, .078), (-.050, 0, 0, .158, .100), (.020, 0, -.002, .166, .106), (.110, 0, -.010, .150, .110),
                  (.220, 0, -.008, .154, .114), (.340, 0, 0, .172, .120), (.450, 0, .008, .182, .110), (.530, 0, .018, .150, .088),
                  (.585, 0, .032, .075, .064)], segs=28, sub=6, cap=.6)
    leg = loft([(.050, .092, -.004, .074, .084), (-.060, .097, -.002, .084, .096), (-.200, .096, -.002, .075, .086), (-.340, .093, -.004, .061, .067),
                (-.430, .091, -.008, .054, .058), (-.540, .091, .008, .054, .066), (-.680, .091, .005, .043, .048), (-.800, .090, 0, .036, .040),
                (-.850, .090, 0, .035, .038)], segs=20, sub=5)
    arm_r = loft([(.470, -.168, .005, .058, .060), (.520, -.198, -.004, .062, .064), (.625, -.214, -.062, .055, .058), (.715, -.224, -.118, .046, .049),
                  (.800, -.192, -.104, .049, .050), (.900, -.148, -.080, .039, .038), (.945, -.126, -.070, .033, .031)], segs=16, sub=5)
    arm_l = loft([(.500, .150, .006, .058, .060), (.470, .202, .008, .062, .064), (.380, .226, .022, .055, .058), (.245, .232, .040, .047, .050),
                  (.195, .152, .085, .048, .048), (.150, .086, .125, .038, .037), (.128, .052, .138, .033, .031)], segs=16, sub=5)
    part('body', 'suit', join(torso, leg, mirror(leg), arm_r, arm_l), w_torso, voxel=.007, smooth_it=3, target=7000, sharp=180)

    # 头与颈：无五官，只留一个蛋形的头和下颌。
    neck = loft([(.555, 0, .028, .060, .058), (.600, 0, .046, .053, .052), (.655, 0, .078, .050, .050), tuple(HC - UP_H * .03) + (.050, .050)], segs=16, sub=4, cap=.4)
    part('head', 'skin', join(ellipsoid(HC, CRAN, HM, 32, 20), ellipsoid(hp(.022, 0, -.062), (.072, .064, .072), HM, 28, 18), neck),
         w_neck, voxel=.005, smooth_it=3, target=1800, sharp=180, head=True)
    part('hair', 'hair', hair(), rigid(HEAD), target=2200, sharp=180, head=True)

    # 面镜、带子、呼吸器。
    part('mask', 'rubber', ellipsoid(hp(.090, 0, -.012), (.034, .072, .041), HM, 24, 12), rigid(HEAD), sharp=180, head=True)
    part('lens', 'glass', ellipsoid(hp(.101, 0, -.012), (.027, .061, .031), HM, 24, 12), rigid(HEAD), sharp=180, head=True)
    th = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    strap = [hp(.116 * math.cos(t), .097 * math.sin(t), -.012 - .15 * .116 * math.cos(t)) for t in th]
    strap_n = [HM @ nrm([math.cos(t) / .116, math.sin(t) / .097, 0]) for t in th]
    part('strap', 'rubber', band(strap, strap_n, .008, .002), rigid(HEAD), sharp=50, head=True)
    part('regulator', 'dark', ellipsoid(hp(.108, 0, -.088), (.026, .036, .030), HM, 18, 10), rigid(HEAD), sharp=180, head=True)

    # 旧耳机：钢丝头梁、橙色海绵耳罩。
    ph = np.linspace(0, math.pi, 26)
    hb = [hp(-.008 - .010 * math.sin(p), .094 * math.cos(p), -.012 + .139 * math.sin(p)) for p in ph]
    hb_n = [HM @ nrm([0, .139 * math.cos(p), .094 * math.sin(p)]) for p in ph]
    part('headband', 'band', band(hb, hb_n, .006, .0018, closed=False), rigid(HEAD), sharp=50, head=True)
    pads = []; hubs = []
    for side in (1, -1):
        o = hp(-.005, .083 * side, -.012); ax = LEFT * side
        pads.append(lathe(o, ax, [(-.004, 0), (-.004, .028), (.003, .036), (.016, .037), (.022, .030), (.024, 0)], 20, UP_H))
        hubs.append(lathe(o, ax, [(.022, 0), (.022, .016), (.030, .016), (.033, .011), (.033, 0)], 14, UP_H))
    part('pads', 'pad', join(*pads), rigid(HEAD), sharp=180, head=True)
    part('hubs', 'band', join(*hubs), rigid(HEAD), sharp=40, head=True)

    # 手：右手握手电，左手背在腰后搭着绳盘。
    fist = join(ellipsoid((.985, -.112, -.066), (.045, .034, .040), None, 18, 10), ellipsoid((1.000, -.086, -.050), (.024, .016, .018), None, 12, 8))
    part('hand_r', 'skin', fist, rigid(CHEST), sharp=180)
    d = nrm([-.55, -.83, 0]); Rl = np.stack([d, np.cross([0, 0, 1.], d), [0, 0, 1.]], axis=1)
    palm = join(ellipsoid((.100, .010, .121), (.052, .040, .017), Rl, 18, 10), ellipsoid((.118, -.022, .123), (.026, .014, .014), Rl, 12, 8))
    part('hand_l', 'skin', palm, w_torso, sharp=180)
    part('torch', 'dark', lathe((.930, -.112, -.066), (1, 0, 0), [(0, 0), (0, .017), (.100, .017), (.116, .030), (.152, .032), (.155, .029), (.155, 0)], 18), rigid(CHEST), sharp=40)
    part('torch_lens', 'lamp', lathe((.930, -.112, -.066), (1, 0, 0), [(.154, 0), (.154, .026), (.158, .026), (.158, 0)], 18), rigid(CHEST), sharp=40)

    # 小钢瓶与背托。
    part('tank', 'steel', lathe((.170, 0, .197), (1, 0, 0), [(0, 0), (.006, .030), (.022, .050), (.045, .060), (.070, .062), (.300, .062), (.330, .056),
         (.350, .040), (.362, .026), (.380, .022), (.385, 0)], 24), rigid(CHEST), sharp=180)
    valve = join(lathe((.170, 0, .197), (1, 0, 0), [(.378, 0), (.378, .021), (.412, .021), (.416, .016), (.416, 0)], 14),
                 lathe((.572, -.034, .197), (0, 1, 0), [(0, 0), (0, .013), (.050, .013), (.050, .021), (.068, .021), (.070, .017), (.070, 0)], 14),
                 torus((.360, 0, .197), np.stack([[0, 1., 0], [0, 0, 1.], [1., 0, 0]], axis=1), .0635, .005, 28, 6),
                 box((.340, 0, .129), (.055, .034, .009)))
    part('valve', 'dark', valve, rigid(CHEST), sharp=40)
    tt = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    hpath = [(.340, .177 * math.cos(t), .125 * math.sin(t)) for t in tt]; hn = [nrm([0, math.cos(t) / .177, math.sin(t) / .125]) for t in tt]
    part('harness', 'rubber', band(hpath, hn, .016, .003), rigid(CHEST), sharp=50)

    # 胸前的随身听。
    part('walkman', 'cream', box((.375, -.010, -.132), (.052, .038, .015)), rigid(CHEST), sharp=30)
    part('walkman_window', 'dark', box((.375, -.010, -.148), (.026, .020, .002)), rigid(CHEST), sharp=30)

    # 腰后的一盘黄绳：几圈大小略有出入的绳圈叠在一起，两侧各扎一道。
    rng = np.random.default_rng(7); loops = []
    for R, z in ((.092, .113), (.070, .116), (.088, .136), (.066, .139), (.080, .158)):
        tx, ty = rng.uniform(-.07, .07, 2); cx, cy = rng.uniform(-.004, .004, 2)
        Rt = np.array([[1, 0, ty], [0, 1, -tx], [-ty, tx, 1]]); Rt, _ = np.linalg.qr(Rt)
        if Rt[2, 2] < 0: Rt = -Rt
        loops.append(torus((-.035 + cx, cy, z), Rt, (R, R * .96), .013, 34, 8))
    part('rope', 'rope', join(*loops), rigid(PELVIS), sharp=180)
    wrap = np.stack([[0, 1., 0], [0, 0, 1.], [1., 0, 0]], axis=1)
    part('rope_wrap', 'cream', join(torus((-.035, .080, .135), wrap, (.024, .036), .005, 18, 6), torus((-.035, -.080, .135), wrap, (.024, .036), .005, 18, 6)), rigid(PELVIS), sharp=180)

    # 短脚蹼：脚套加一片逐渐变宽变薄的蹼板。
    fin = join(loft([(-.795, .090, 0, .036, .040), (-.860, .090, 0, .045, .040), (-.950, .090, -.003, .050, .032), (-1.040, .090, -.006, .052, .022)], segs=16, sub=4, cap=.5),
               loft([(-1.000, .090, -.006, .052, .016), (-1.100, .092, -.006, .078, .012), (-1.240, .095, -.006, .100, .009), (-1.350, .096, -.006, .104, .007)], segs=20, sub=5, cap=.4))
    part('fin_l', 'fin', fin, w_fin(FOL, FIL), sharp=60)
    part('fin_r', 'fin', mirror(fin), w_fin(FOR, FIR), sharp=60)

ANCHORS = {'torchTip': [1.088, -.112, -.066], 'mouth': [float(v) for v in grow(hp(.134, 0, -.088))], 'waist': [0, 0, .10], 'head': [float(v) for v in grow(HC)]}

# ---------------------------------------------------------------- 网格处理
def to_object(name, V, F, collection):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(f) for f in F]); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); collection.objects.link(ob); return ob

def evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); return bpy.data.meshes.new_from_object(ob.evaluated_get(dg))

def extract(me, sharp):
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(sharp)); me.update()
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    cn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
    start = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', start)
    key = np.concatenate([lv[:, None].astype(np.int64), np.round(cn * 512).astype(np.int64)], axis=1)
    uniq, inv = np.unique(key, axis=0, return_inverse=True); inv = np.asarray(inv).reshape(-1)
    nor = uniq[:, 1:].astype(float); nor /= np.maximum(np.linalg.norm(nor, axis=1), 1e-9)[:, None]
    tri = np.stack([inv[start], inv[start + 1], inv[start + 2]], axis=1)
    return co[uniq[:, 0]].astype(float), nor, tri

def process(p, work):
    V, F = p['mesh']; ob = to_object(p['name'], V, F, work)
    if p['voxel']:
        m = ob.modifiers.new('remesh', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = p['voxel']; m.adaptivity = 0.0
        if p['smooth']:
            s = ob.modifiers.new('smooth', 'LAPLACIANSMOOTH'); s.iterations = p['smooth']; s.lambda_factor = 1.2; s.lambda_border = 0.0; s.use_volume_preserve = True
    me = evaluated(ob); tris = sum(len(q.vertices) - 2 for q in me.polygons)
    if p['target'] and tris > p['target']:
        ob2 = bpy.data.objects.new(p['name'] + '_dec', me); work.objects.link(ob2)
        d = ob2.modifiers.new('decimate', 'DECIMATE'); d.ratio = p['target'] / tris; me = evaluated(ob2)
    return extract(me, p['sharp'])

def srgb_to_linear(c):
    c = np.asarray(c, float) / 255; return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

# ---------------------------------------------------------------- 主流程
def main():
    parser = argparse.ArgumentParser(); parser.add_argument('--output', required=True); parser.add_argument('--no-render', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    out = Path(args.output).resolve(); (out / 'asset').mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene
    work = bpy.data.collections.new('LAOTANG_WORK'); scene.collection.children.link(work)
    build_parts()
    pos = []; nor = []; tri = []; mat = []; b0 = []; b1 = []; w0 = []; off = 0; report = []
    for p in PARTS:
        P, N, T = process(p, work); a, b, w = p['weights'](P)
        pos.append(P); nor.append(N); tri.append(T + off); mat.append(np.full(len(P), p['mat'])); b0.append(a); b1.append(b); w0.append(w); off += len(P)
        report.append({'part': p['name'], 'vertices': int(len(P)), 'triangles': int(len(T))}); print('LAOTANG part', p['name'], len(P), len(T))
    pos = np.vstack(pos); nor = np.vstack(nor); tri = np.vstack(tri); mat = np.concatenate(mat); b0 = np.concatenate(b0); b1 = np.concatenate(b1); w0 = np.clip(np.concatenate(w0), 0, 1)
    assert len(pos) <= 65535, 'Uint16 顶点上限'
    assert np.isfinite(pos).all() and np.isfinite(nor).all()

    blob = bytearray(struct.pack('<4sHHIII', b'LTSK', 1, 24, len(pos), tri.size, len(BONES)))
    for i in range(len(pos)):
        n = np.clip(np.round(nor[i] * 32767), -32767, 32767).astype(int)
        blob += struct.pack('<3f3h4B2x', *map(float, pos[i]), *map(int, n), int(mat[i]), int(b0[i]), int(b1[i]), int(round(w0[i] * 255)))
    blob += tri.astype('<u2').tobytes()
    (out / 'asset' / 'laotang.bin').write_bytes(blob)
    meta = {'format': 'LTSK v1', 'source': 'design/art-direction/laotang/build_laotang.py', 'blender': bpy.app.version_string,
            'units': 'metres; +X head, +Z back, +Y left; hip joint at origin', 'heightMetres': 1.76,
            'vertices': int(len(pos)), 'triangles': int(len(tri)), 'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest(),
            'bounds': [[float(v) for v in pos.min(0)], [float(v) for v in pos.max(0)]],
            'bones': [{'name': n, 'parent': par, 'joint': list(j)} for n, par, j in BONES],
            'materials': [{'name': n, 'srgb': list(c), 'linear': [round(float(v), 5) for v in srgb_to_linear(c)]} for n, c in MATERIALS],
            'anchors': ANCHORS, 'parts': report,
            'note': '脚本生成的第一版潜水造型；手臂为固定姿态，腿、脚蹼、脊柱、头由运行时骨骼驱动。未含岸上造型。'}
    (out / 'asset' / 'laotang.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding='utf-8')
    print('LAOTANG total vertices', len(pos), 'triangles', len(tri), 'bytes', len(blob))

    # 可在 Blender 里打开检查的成品：一个网格、顶点色、骨骼顶点组和参考骨架。
    for ob in list(work.objects): bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.collections.remove(work)
    final = bpy.data.collections.new('LAOTANG'); scene.collection.children.link(final)
    me = bpy.data.meshes.new('Laotang'); me.from_pydata(pos.tolist(), [], tri.tolist()); me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    lin = np.array([srgb_to_linear(c) for _, c in MATERIALS])
    try:
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); attr.data.foreach_set('color', np.concatenate([lin[mat], np.ones((len(pos), 1))], axis=1).astype(np.float32).ravel())
        me.color_attributes.active_color = attr
    except Exception as error: print('LAOTANG colour attribute skipped', repr(error))
    ob = bpy.data.objects.new('Laotang', me); final.objects.link(ob)
    try:
        groups = [ob.vertex_groups.new(name=n) for n, _, _ in BONES]
        for i in range(len(pos)):
            groups[int(b0[i])].add([i], float(w0[i]), 'REPLACE')
            if b1[i] != b0[i] and w0[i] < 1: groups[int(b1[i])].add([i], float(1 - w0[i]), 'REPLACE')
        arm = bpy.data.armatures.new('LaotangRig'); rig = bpy.data.objects.new('LaotangRig', arm); final.objects.link(rig)
        bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); made = []
        for n, par, j in BONES:
            eb = arm.edit_bones.new(n); eb.head = Vector(j); eb.tail = Vector(j) + Vector((.12 if n in ('pelvis', 'chest', 'head') else -.12, 0, 0))
            if par >= 0: eb.parent = made[par]
            made.append(eb)
        bpy.ops.object.mode_set(mode='OBJECT'); mod = ob.modifiers.new('rig', 'ARMATURE'); mod.object = rig; ob.parent = rig
    except Exception as error: print('LAOTANG rig skipped', repr(error))
    try: bpy.ops.wm.save_as_mainfile(filepath=str(out / 'laotang.blend'))
    except Exception as error: print('LAOTANG blend save skipped', repr(error))
    if args.no_render: return

    # 自查用的正交预览。Workbench 平光加顶点色，不代表游戏里的受光。
    try:
        world = bpy.data.worlds.new('w'); world.color = (.36, .38, .37); scene.world = world
        scene.render.engine = 'BLENDER_WORKBENCH'; sh = scene.display.shading; sh.light = 'STUDIO'; sh.color_type = 'VERTEX'
        try: sh.show_cavity = True; sh.cavity_type = 'WORLD'; sh.show_shadows = False
        except Exception: pass
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); final.objects.link(cam); scene.camera = cam; cam.data.type = 'ORTHO'
        def shot(name, direction, target, scale, w=1500, h=700):
            d = Vector(direction).normalized(); cam.location = Vector(target) + d * 8; cam.rotation_euler = (-d).to_track_quat('-Z', 'Z' if abs(d.z) < .95 else 'Y').to_euler()
            cam.data.ortho_scale = scale; scene.render.resolution_x = w; scene.render.resolution_y = h; scene.render.filepath = str(out / ('preview-' + name + '.png'))
            bpy.ops.render.render(write_still=True)
        shot('side-right', (0, -1, 0), (-.13, 0, .05), 2.65)
        shot('side-left', (0, 1, 0), (-.13, 0, .05), 2.65)
        shot('top', (0, 0, 1), (-.13, 0, 0), 2.65)
        shot('game', (0, -1, .40), (-.13, 0, .05), 2.65)
        shot('front-quarter', (1, -1, .55), (-.13, 0, .05), 2.3, 1200, 900)
        shot('head', (.25, -1, .25), (.66, 0, .09), .62, 1000, 800)
        shot('back', (-.5, -.6, 1), (.1, 0, .1), 1.2, 1000, 800)
    except Exception as error: print('LAOTANG render skipped', repr(error))

main()
