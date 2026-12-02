// @ts-check
// Stage 3/4: Bold 1st-person and 3rd-person 3D Morrowind guard & shove IK poses for shield, dual-wield, 2H, and 1H.
import { climbBones, applyClimbRig, handFrame } from './climbRig.js';
import { mat33Mul } from '../formats/morrowind/mwNifMesh.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const apply3 = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const transpose3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const turnOf = (a) => {
  const s = Math.hypot(a[0], a[3], a[6]) || 1;
  return Array.from(a, (v) => v / s);
};
const det3 = (m) =>
  m[0] * (m[4] * m[8] - m[5] * m[7])
  - m[1] * (m[3] * m[8] - m[5] * m[6])
  + m[2] * (m[3] * m[7] - m[4] * m[6]);
const fromColumns = (x, y, z) => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
const pos = (mats, ref) => (ref == null ? null : (mats.get(ref)?.t ?? null));
const inBody = (f, v) => add(add(scale(f.right, v[0]), scale(f.fwd, v[1])), scale(f.up, v[2]));

function bodyFrame(mats, bones, view, eyeRef) {
  const sR = pos(mats, bones.R.upper);
  const eR = pos(mats, bones.R.fore);
  const wR = pos(mats, bones.R.hand);
  if (!sR || !eR || !wR) return null;
  const arm = len(sub(eR, sR)) + len(sub(wR, eR));
  if (!(arm > 1e-6)) return null;
  if (view === 'first') {
    const eye = pos(mats, eyeRef);
    return eye ? { right: [1, 0, 0], fwd: [0, 1, 0], up: [0, 0, 1], R: eye, L: eye, arm } : null;
  }
  const sL = pos(mats, bones.L.upper);
  if (!sL) return null;
  const right = norm(sub(sR, sL));
  const low = pos(mats, bones.spine[0]);
  const high = pos(mats, bones.neck);
  let up = low && high ? norm(sub(high, low)) : [0, 0, 1];
  up = norm(sub(up, scale(right, dot(up, right))));
  if (!(len(up) > 0.5)) up = [0, 0, 1];
  return { right, fwd: norm(cross(up, right)), up, R: sR, L: sL, arm };
}

function handPose(f, anchor, offset, fingersDir, palmDir, poleDir, curl = 0) {
  const fingers = norm(inBody(f, fingersDir));
  const palm0 = norm(inBody(f, palmDir));
  const palm = norm(sub(palm0, scale(fingers, dot(palm0, fingers))));
  return {
    at: add(anchor, scale(inBody(f, offset), f.arm)),
    fingers,
    palm,
    pole: norm(inBody(f, poleDir)),
    curl,
    shrug: 0,
  };
}

function alignBoneHand(mats, limb, side, boneRef, wantCols, at, pole, fallbackFingers, fallbackPalm, curl = 0) {
  const hand = mats.get(limb.hand);
  const bone = boneRef != null ? mats.get(boneRef) : null;
  const fr = handFrame(mats, limb, side);
  if (hand && bone && fr && fr.palm) {
    const Rh = turnOf(hand.a);
    const Rb = turnOf(bone.a);
    const relR = mat33Mul(transpose3(Rh), Rb);
    const xCol = det3(relR) < 0 ? scale(wantCols[0], -1) : wantCols[0];
    const Rwant = fromColumns(xCol, wantCols[1], wantCols[2]);
    const RhWant = mat33Mul(Rwant, transpose3(relR));
    const inHand = (v) => norm(apply3(RhWant, apply3(transpose3(Rh), v)));
    return {
      at,
      fingers: inHand(fr.fingers),
      palm: inHand(fr.palm),
      pole,
      curl,
      shrug: 0,
    };
  }
  const f0 = norm(fallbackFingers);
  const p0 = norm(fallbackPalm);
  return {
    at,
    fingers: f0,
    palm: norm(sub(p0, scale(f0, dot(p0, f0)))),
    pole,
    curl,
    shrug: 0,
  };
}

function weaponHand(mats, bones, f, side, wbRef, offset, bladeBody, edgeBody, poleBody) {
  const b = norm(inBody(f, bladeBody));
  const e0 = inBody(f, edgeBody);
  let e = sub(e0, scale(b, dot(e0, b)));
  if (len(e) < 1e-4) e = sub(f.fwd, scale(b, dot(f.fwd, b)));
  e = norm(e);
  const wantX = e;
  const wantY = b;
  const wantZ = cross(wantX, wantY);
  const at = add(f[side], scale(inBody(f, offset), f.arm));
  const pole = norm(inBody(f, poleBody));
  const fallbackPalm = inBody(f, side === 'R' ? [-0.35, -0.8, 0.35] : [0.35, -0.8, 0.35]);
  return alignBoneHand(mats, bones[side], side, wbRef, [wantX, wantY, wantZ], at, pole, b, fallbackPalm, 0);
}

function shieldHand(mats, bones, f, shieldRef, offset, faceBody, topBody, poleBody) {
  // Shield Bone on xbase_anim_sh: +Z is shield outer face normal, +X is top/elbow axis, +Y is width.
  const wantZ = norm(inBody(f, faceBody));
  const x0 = inBody(f, topBody);
  let wantX = sub(x0, scale(wantZ, dot(x0, wantZ)));
  if (len(wantX) < 1e-4) wantX = sub(f.up, scale(wantZ, dot(f.up, wantZ)));
  wantX = norm(wantX);
  const wantY = cross(wantZ, wantX);
  const at = add(f.L, scale(inBody(f, offset), f.arm));
  const pole = norm(inBody(f, poleBody));
  return alignBoneHand(
    mats,
    bones.L,
    'L',
    shieldRef,
    [wantX, wantY, wantZ],
    at,
    pole,
    scale(wantX, -1),
    scale(wantZ, -1),
    0,
  );
}

/** Build a climbRig-compatible IK request for blocking / shoving in 'first' or 'third' person. */
export function blockStanceRequest(
  skeleton,
  mats,
  {
    view = 'first',
    eyeRef = null,
    guard = 0,
    shove = 0,
    recoil = 0,
    hasShield = false,
    dualWield = false,
    twoHanded = false,
  } = {},
) {
  const w = Math.max(0, Math.min(1, Math.max(Number(guard) || 0, (Number(shove) || 0) * 0.9)));
  if (!(w > 0.005)) return null;
  const bones = climbBones(skeleton);
  if (!bones) return null;
  const f = bodyFrame(mats, bones, view, eyeRef);
  if (!f) return null;

  const sh = Math.max(0, Math.min(1, Number(shove) || 0));
  const rec = Math.max(0, Math.min(1, Number(recoil) || 0));
  const wbR = skeleton?.byName?.get('weapon bone') ?? null;
  const wbL = skeleton?.byName?.get('weapon bone left') ?? null;
  const shieldRef = skeleton?.byName?.get('shield bone') ?? null;

  let R;
  let L;

  if (view === 'first') {
    if (hasShield) {
      // Lower-left upright shield (leaves crosshair & right view clear), right weapon ready low-right
      L = shieldHand(
        mats,
        bones,
        f,
        shieldRef,
        [-0.44 + 0.14 * sh, 0.80 + 0.24 * sh - 0.10 * rec, -0.36 + 0.06 * sh],
        [-0.28, 0.95, 0.08],
        [-0.78, -0.20, 0.59],
        [-0.82, -0.25, -0.52],
      );
      R = weaponHand(
        mats,
        bones,
        f,
        'R',
        wbR,
        [0.44, 0.54 + 0.06 * sh - 0.05 * rec, -0.42],
        [-0.15, 0.65, 0.74],
        [0.85, 0.40, -0.34],
        [0.60, -0.30, -0.85],
      );
    } else if (dualWield) {
      // Skyrim-style X-guard: wrists wide in lower corners, blades angled diagonally up-inward
      R = weaponHand(
        mats,
        bones,
        f,
        'R',
        wbR,
        [0.36 - 0.04 * sh, 0.64 + 0.28 * sh - 0.08 * rec, -0.34 + 0.05 * sh],
        [-0.68, 0.26, 0.68],
        [0.40, 0.80, 0.44],
        [0.65, -0.35, -0.85],
      );
      L = weaponHand(
        mats,
        bones,
        f,
        'L',
        wbL,
        [-0.36 + 0.04 * sh, 0.68 + 0.28 * sh - 0.08 * rec, -0.34 + 0.05 * sh],
        [0.68, 0.26, 0.68],
        [-0.40, 0.80, 0.44],
        [-0.65, -0.35, -0.85],
      );
    } else if (twoHanded) {
      // 2H diagonal guard: right hand lower-right, left hand lower on haft, blade angled across lower-left
      R = weaponHand(
        mats,
        bones,
        f,
        'R',
        wbR,
        [0.26 - 0.04 * sh, 0.66 + 0.28 * sh - 0.08 * rec, -0.30 + 0.05 * sh],
        [-0.74, 0.24, 0.63],
        [-0.24, 0.90, -0.36],
        [0.65, -0.30, -0.85],
      );
      L = handPose(
        f,
        f.L,
        [-0.04 + 0.02 * sh, 0.58 + 0.28 * sh - 0.08 * rec, -0.48 + 0.06 * sh],
        [0.62, 0.48, 0.62],
        [0.35, -0.82, 0.45],
        [-0.65, -0.30, -0.85],
        0,
      );
    } else {
      // 1H diagonal parry guard: right hand lower-right, blade angled across view, left hand tucked out of camera
      R = weaponHand(
        mats,
        bones,
        f,
        'R',
        wbR,
        [0.28 - 0.04 * sh, 0.64 + 0.28 * sh - 0.08 * rec, -0.32 + 0.05 * sh],
        [-0.70, 0.28, 0.65],
        [-0.28, 0.88, -0.38],
        [0.65, -0.30, -0.85],
      );
      L = handPose(
        f,
        f.L,
        [-0.42 + 0.20 * sh, 0.14 + 0.44 * sh, -0.86 + 0.58 * sh],
        [0.25 * sh, 0.35 + 0.55 * sh, -0.94 + 1.25 * sh],
        [1 - 0.7 * sh, 0.7 * sh, 0],
        [-0.45, -0.85, -0.25],
        0.45,
      );
    }
  } else if (hasShield) {
    // 3P upright shield guard facing forward; shoves forward
    L = shieldHand(
      mats,
      bones,
      f,
      shieldRef,
      [0.20 + 0.04 * sh, 0.58 + 0.34 * sh - 0.10 * rec, -0.02 + 0.05 * sh],
      [-0.18, 0.98, 0.08],
      [-0.80, -0.14, 0.58],
      [-0.80, -0.25, -0.55],
    );
    R = weaponHand(
      mats,
      bones,
      f,
      'R',
      wbR,
      [0.20, 0.30 + 0.08 * sh, -0.34],
      [0.18, 0.82, -0.54],
      [0.25, 0.52, 0.82],
      [0.45, -0.35, -0.82],
    );
  } else if (dualWield) {
    // 3P crossed X-guard
    R = weaponHand(
      mats,
      bones,
      f,
      'R',
      wbR,
      [-0.10, 0.62 + 0.34 * sh - 0.10 * rec, 0.06],
      [-0.66, 0.32, 0.68],
      [0.42, 0.78, 0.46],
      [0.55, -0.25, -0.80],
    );
    L = weaponHand(
      mats,
      bones,
      f,
      'L',
      wbL,
      [0.10, 0.66 + 0.34 * sh - 0.10 * rec, 0.06],
      [0.66, 0.32, 0.68],
      [-0.42, 0.78, 0.46],
      [-0.55, -0.25, -0.80],
    );
  } else if (twoHanded) {
    // 3P 2H diagonal guard
    R = weaponHand(
      mats,
      bones,
      f,
      'R',
      wbR,
      [-0.12, 0.62 + 0.34 * sh - 0.10 * rec, 0.04],
      [-0.72, 0.28, 0.63],
      [-0.26, 0.88, -0.38],
      [0.55, -0.25, -0.80],
    );
    L = handPose(
      f,
      f.L,
      [0.12, 0.52 + 0.34 * sh - 0.08 * rec, -0.10],
      [0.65, 0.50, 0.55],
      [0.35, -0.78, 0.50],
      [-0.55, -0.25, -0.80],
      0,
    );
  } else {
    // 3P 1H guard with relaxed left arm (thrusts on shove)
    R = weaponHand(
      mats,
      bones,
      f,
      'R',
      wbR,
      [-0.12, 0.62 + 0.34 * sh - 0.10 * rec, 0.04],
      [-0.72, 0.28, 0.63],
      [-0.26, 0.88, -0.38],
      [0.55, -0.25, -0.80],
    );
    L = handPose(
      f,
      f.L,
      [-0.10 + 0.26 * sh, 0.22 + 0.46 * sh, -0.46 + 0.52 * sh],
      [0.2 + 0.4 * sh, 0.4 + 0.5 * sh, -0.8 + 1.1 * sh],
      [0.9 - 0.6 * sh, 0.3 + 0.5 * sh, 0],
      [-0.45, -0.45, -0.75],
      0.45,
    );
  }

  return { w, hands: { R, L } };
}

/** Solve and apply the block/shove IK pose onto `pose` inside `poseAssembly`'s `hold` hook. */
export function applyBlockStance(skeleton, pose, rootRef, skelMats, opts) {
  const req = blockStanceRequest(skeleton, skelMats(skeleton, pose, rootRef), opts);
  return req ? applyClimbRig(skeleton, pose, rootRef, skelMats, req) : null;
}
