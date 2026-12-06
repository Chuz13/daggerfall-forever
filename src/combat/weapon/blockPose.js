// @ts-check
// Cut-edge-aware Active Block pose for 2D first-person weapon sprites (classic
// FPSWeapon, Weapon Widget, and Two-Hands).
// Uncut sprites (Diverse Weapons, double-scale w_ textures) keep their
// horizontal guard shift toward center; cut-edge vanilla sprites keep their
// cut vertical edge anchored flush to the viewport border and express guard/shove
// via outer-anchored scale + inward tilt rotation.

/**
 * Transform a weapon rect for Active Block without exposing cut sprite borders.
 * @param {{ x: number, y: number, w: number, h: number, rotate?: { rad: number, px: number, py: number } | null }} rect
 * @param {object} opts
 * @param {{ guard?: number, shove?: number, recoil?: number, hasShield?: boolean } | null} opts.bv
 * @param {number} opts.canvasWidth
 * @param {number} opts.canvasHeight
 * @param {number} [opts.handSign=1] +1 for right side of screen, -1 for left side
 * @param {boolean} [opts.cutR=false]
 * @param {boolean} [opts.cutL=false]
 * @param {number} [opts.screenLeft=0]
 * @param {number} [opts.screenRight=opts.canvasWidth]
 * @param {boolean} [opts.isPair=false]
 * @param {boolean} [opts.mirrorMove=false]
 */
export function applyBlockPose(
  rect,
  {
    bv,
    canvasWidth,
    canvasHeight,
    handSign = 1,
    cutR = false,
    cutL = false,
    screenLeft = 0,
    screenRight = canvasWidth,
    isPair = false,
    mirrorMove = false,
  },
) {
  if (!bv || (!(bv.guard > 0.001) && !(bv.shove > 0.001))) return rect;

  const g = bv.guard || 0;
  const sh = bv.shove || 0;
  const rec = bv.recoil || 0;
  const bottom = rect.y + rect.h;
  const outerCut = handSign > 0 ? !!cutR : !!cutL;

  if (!outerCut) {
    if (isPair) {
      const sc = 1 + 0.10 * g + 0.16 * sh - 0.04 * rec;
      const rw = rect.w * sc;
      const rh = rect.h * sc;
      const dx = -handSign * canvasWidth * (0.12 * g - 0.03 * sh);
      const rx = mirrorMove ? rect.x - dx : rect.x + dx;
      const ry = bottom - rh + canvasHeight * 0.03 * rec;
      return { ...rect, x: rx, y: ry, w: rw, h: rh };
    }
    if (bv.hasShield) {
      const sc = 1 + 0.04 * g + 0.10 * sh - 0.03 * rec;
      const rw = rect.w * sc;
      const rh = rect.h * sc;
      const rx = rect.x + canvasWidth * (0.04 * g - 0.03 * sh) * handSign;
      const ry = bottom - rh + canvasHeight * 0.025 * rec;
      return { ...rect, x: rx, y: ry, w: rw, h: rh };
    }
    const sc = 1 + 0.10 * g + 0.14 * sh - 0.04 * rec;
    const rw = rect.w * sc;
    const rh = rect.h * sc;
    const rx = rect.x - handSign * canvasWidth * (0.14 * g - 0.04 * sh);
    const ry = bottom - rh + canvasHeight * 0.03 * rec;
    return { ...rect, x: rx, y: ry, w: rw, h: rh };
  }

  // Cut-edge sprite: anchor outer cut vertical edge at screen border and tilt
  // inward around the outer-top corner so no cut vertical or bottom edge ever
  // detaches into the viewport.
  const sc = bv.hasShield
    ? 1 + 0.06 * g + 0.12 * sh - 0.03 * rec
    : isPair
      ? 1 + 0.14 * g + 0.18 * sh - 0.04 * rec
      : 1 + 0.14 * g + 0.18 * sh - 0.04 * rec;
  const rw = rect.w * sc;
  const rh = rect.h * sc;
  const theta = Math.max(0, (bv.hasShield ? 0.06 : 0.14) * g + 0.04 * sh);
  const recoilDrop = canvasHeight * (bv.hasShield ? 0.025 : 0.03) * rec;
  const ry = bottom - rh * Math.cos(theta) + recoilDrop;

  let rx;
  let rad;
  let px;
  if (handSign > 0) {
    rx = screenRight - rw;
    rad = -theta;
    px = screenRight;
  } else {
    rx = screenLeft;
    rad = theta;
    px = screenLeft;
  }

  return {
    ...rect,
    x: rx,
    y: ry,
    w: rw,
    h: rh,
    rotate: theta > 1e-4 ? { rad, px, py: ry } : null,
  };
}

/**
 * Mirror a block rotation pivot & angle across the screen center (for Two-Hands mirror).
 * @param {{ rad: number, px: number, py: number } | null | undefined} rot
 * @param {number} screenWidth
 * @param {number} [screenLeft=0]
 * @returns {{ rad: number, px: number, py: number } | null}
 */
export function mirrorBlockRotate(rot, screenWidth, screenLeft = 0) {
  if (!rot) return null;
  return {
    rad: -rot.rad,
    px: 2 * screenLeft + screenWidth - rot.px,
    py: rot.py,
  };
}
