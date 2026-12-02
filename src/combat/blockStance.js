// @ts-check
// Stage 3/4: Bold 1st-person and 3rd-person 3D Morrowind guard & shove IK poses for shield, dual-wield, 2H, and 1H.
import { climbBones, applyClimbRig } from './climbRig.js';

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

function handPose(f, anchor, offset, fingersDir, palmDir, poleDir, curl = 1.2) {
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

  let R;
  let L;

  if (view === 'first') {
    if (hasShield) {
      // Shield raised high across center-left; right weapon held ready; shield drives boldly forward on shove
      L = handPose(
        f,
        f.L,
        [-0.08 + 0.03 * sh, 0.44 + 0.34 * sh - 0.10 * rec, -0.04 + 0.04 * sh],
        [0.85, 0.35, 0.35],
        [-0.25, 0.9, -0.2],
        [-0.55, -0.2, -0.8],
        1.25,
      );
      R = handPose(
        f,
        f.R,
        [0.34, 0.36 + 0.08 * sh - 0.06 * rec, -0.14],
        [-0.3, 0.45, 0.85],
        [-0.85, 0.35, -0.25],
        [0.5, -0.2, -0.85],
        1.2,
      );
    } else if (dualWield) {
      // Bold crossed X-guard; BOTH hands thrust decisively forward on shove
      R = handPose(
        f,
        f.R,
        [-0.04 + 0.06 * sh, 0.44 + 0.36 * sh - 0.10 * rec, -0.02 + 0.03 * sh],
        [-0.78, 0.35, 0.52],
        [-0.4, -0.78, 0.45],
        [0.45, -0.2, -0.85],
        1.25,
      );
      L = handPose(
        f,
        f.L,
        [0.04 - 0.06 * sh, 0.42 + 0.36 * sh - 0.10 * rec, -0.06 + 0.03 * sh],
        [0.78, 0.35, 0.52],
        [0.4, -0.78, 0.45],
        [-0.45, -0.2, -0.85],
        1.25,
      );
    } else {
      // 2H or 1H melee weapon raised across visor/chest; left hand braces or shoves forward
      R = handPose(
        f,
        f.R,
        [-0.06 + 0.04 * sh, 0.42 + 0.34 * sh - 0.10 * rec, -0.03 + 0.04 * sh],
        [-0.84, 0.32, 0.42],
        [-0.35, -0.8, 0.45],
        [0.5, -0.2, -0.82],
        1.25,
      );
      L = handPose(
        f,
        f.L,
        [twoHanded ? -0.18 : -0.14, 0.38 + 0.34 * sh - 0.08 * rec, twoHanded ? -0.09 : -0.12],
        [0.65, 0.55, 0.5],
        [0.35, -0.7, 0.55],
        [-0.5, -0.25, -0.8],
        1.15,
      );
    }
  } else if (hasShield) {
    // 3rd-person shield guard: left arm lifts shield across upper chest; shoves forward
    L = handPose(
      f,
      f.L,
      [0.18, 0.78 + 0.42 * sh - 0.10 * rec, 0.08 + 0.05 * sh],
      [0.85, 0.3, 0.35],
      [-0.2, 0.92, -0.2],
      [-0.5, -0.2, -0.85],
      1.25,
    );
    R = handPose(
      f,
      f.R,
      [0.18, 0.36 + 0.10 * sh, -0.18],
      [-0.25, 0.5, 0.82],
      [-0.85, 0.35, -0.2],
      [0.5, -0.2, -0.85],
      1.2,
    );
  } else if (dualWield) {
    // 3rd-person dual-wield: both arms raised high & crossed in front of torso; both thrust on shove
    R = handPose(
      f,
      f.R,
      [-0.22, 0.72 + 0.40 * sh - 0.10 * rec, 0.14],
      [-0.78, 0.35, 0.52],
      [-0.4, -0.78, 0.45],
      [0.45, -0.2, -0.85],
      1.25,
    );
    L = handPose(
      f,
      f.L,
      [0.22, 0.70 + 0.40 * sh - 0.10 * rec, 0.10],
      [0.78, 0.35, 0.52],
      [0.4, -0.78, 0.45],
      [-0.45, -0.2, -0.85],
      1.25,
    );
  } else {
    // 3rd-person 2H / 1H guard: weapon arm across chest, left arm braced forward
    R = handPose(
      f,
      f.R,
      [-0.24, 0.72 + 0.38 * sh - 0.10 * rec, 0.14],
      [-0.84, 0.32, 0.42],
      [-0.35, -0.8, 0.45],
      [0.5, -0.2, -0.82],
      1.25,
    );
    L = handPose(
      f,
      f.L,
      [0.18, 0.62 + 0.38 * sh - 0.08 * rec, twoHanded ? 0.06 : 0.02],
      [0.65, 0.55, 0.5],
      [0.35, -0.7, 0.55],
      [-0.5, -0.25, -0.8],
      1.15,
    );
  }

  return { w, hands: { R, L } };
}

/** Solve and apply the block/shove IK pose onto `pose` inside `poseAssembly`'s `hold` hook. */
export function applyBlockStance(skeleton, pose, rootRef, skelMats, opts) {
  const req = blockStanceRequest(skeleton, skelMats(skeleton, pose, rootRef), opts);
  return req ? applyClimbRig(skeleton, pose, rootRef, skelMats, req) : null;
}
