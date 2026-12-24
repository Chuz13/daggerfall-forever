// @ts-check
// ═══════════════════════════════════════════════════════════════════════════════
// RISK HOTSPOTS MAP OVERLAY (Wave 4C)
//
// Pure 2D canvas painter for Held Map (`heldMap.js`) rendering discovered
// (or all, in 'Always Shown' mode) Regional Risk Hotspots across both the
// Iliac Bay and Outer Tamriel via the live map `view` (`ox, oy, scale`).
// Zero shader edits, zero allocations when no hotspots are visible.
// ═══════════════════════════════════════════════════════════════════════════════

/** @param {any} view @param {number} mx @param {number} my */
function toScreen(view, mx, my) {
  return [(mx - view.ox) * view.scale, (my - view.oy) * view.scale];
}

/**
 * Paints visible Risk Hotspots onto the Held Map canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ ox: number, oy: number, scale: number }} view
 * @param {Array<any>} hotspots
 * @param {{ paperW?: number, paperH?: number, far?: boolean, showAll?: boolean }} [opts]
 */
export function paintRiskHotspotsOverlay(ctx, view, hotspots, opts = {}) {
  if (!ctx || !view || !Array.isArray(hotspots) || !hotspots.length) return;
  const paperW = opts.paperW ?? 1200;
  const paperH = opts.paperH ?? 800;
  const showAll = Boolean(opts.showAll);
  const far = Boolean(opts.far);

  ctx.save();
  for (let i = 0; i < hotspots.length; i++) {
    const h = hotspots[i];
    if (!h) continue;
    if (!showAll && !h.discovered) continue;

    const [sx, sy] = toScreen(view, h.x, h.y);
    const r = Math.max(8, (h.radiusPx || 8) * view.scale);
    if (sx + r < -20 || sy + r < -20 || sx - r > paperW + 20 || sy - r > paperH + 20) continue;

    const isCrisis = Boolean(h.isCrisis);
    const isCleared = Boolean(h.cleared);
    const isPerm = !h.isDynamic;
    const coreRgb = isCleared
      ? '120, 130, 140'
      : isCrisis
        ? '215, 45, 45'
        : isPerm
          ? '186, 42, 52'
          : '212, 118, 44';

    // Soft radial danger wash
    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      grad.addColorStop(0, `rgba(${coreRgb}, ${isCrisis ? 0.34 : isPerm ? 0.24 : 0.18})`);
      grad.addColorStop(0.65, `rgba(${coreRgb}, ${isCrisis ? 0.14 : 0.08})`);
      grad.addColorStop(1, `rgba(${coreRgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ring: solid deep crimson for permanent lore landmarks; dashed ochre for rotating dynamic spots
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.setLineDash(isPerm ? [] : [5, 5]);
    ctx.lineWidth = isCrisis ? 2.1 : isPerm ? 1.8 : 1.3;
    ctx.strokeStyle = `rgba(${coreRgb}, ${isCleared ? 0.55 : isPerm ? 0.9 : 0.8})`;
    ctx.stroke();
    ctx.setLineDash([]);

    // Center marker: crisp filled diamond for permanent; smaller hollow diamond for dynamic
    const ms = Math.max(3, Math.min(isPerm ? 6.5 : 5, view.scale * (isPerm ? 1.5 : 1.2)));
    ctx.beginPath();
    ctx.moveTo(sx, sy - ms);
    ctx.lineTo(sx + ms, sy);
    ctx.lineTo(sx, sy + ms);
    ctx.lineTo(sx - ms, sy);
    ctx.closePath();
    if (isPerm) {
      ctx.fillStyle = isCleared ? 'rgba(155, 165, 175, 0.85)' : `rgba(${coreRgb}, 0.95)`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.9)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(244, 223, 176, 0.85)';
      ctx.fill();
      ctx.strokeStyle = isCleared ? 'rgba(120, 130, 140, 0.85)' : `rgba(${coreRgb}, 0.95)`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Label when zoomed in enough (in-world name only — no MMO tier numbers)
    if (!far && view.scale >= 1.25 && h.name) {
      const label = h.name;
      ctx.font = 'bold 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(12, 8, 6, 0.85)';
      ctx.fillText(label, sx + 1, sy + ms + 3);
      ctx.fillStyle = isCleared ? '#b8c0c8' : isCrisis ? '#ff9d9d' : '#f4dfb0';
      ctx.fillText(label, sx, sy + ms + 2);
    }
  }
  ctx.restore();
}

/**
 * Returns the nearest visible hotspot containing map coordinate `(mx, my)`.
 * @param {number} mx
 * @param {number} my
 * @param {Array<any>} hotspots
 * @param {boolean} showAll
 */
export function hitTestHotspot(mx, my, hotspots, showAll = false) {
  if (!Array.isArray(hotspots) || !hotspots.length) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < hotspots.length; i++) {
    const h = hotspots[i];
    if (!h) continue;
    if (!showAll && !h.discovered) continue;
    const d = Math.hypot(h.x - mx, h.y - my);
    if (d <= (h.radiusPx || 8) && d < bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}
