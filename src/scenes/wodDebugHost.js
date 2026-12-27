// @ts-check
// Thin runtime helper for wod_info / wod_tp / wod_audit console commands.
// Extracted from world.js to keep bootWorld thin.

/**
 * Creates the runtime adapter consumed by `registerWodDebugRuntime`.
 * Supports ±20 px (40×40) corridor search in `wod_tp` across loaded pixels.
 *
 * @param {{
 *   built: () => Map<string, any>,
 *   playerTravelPixel: () => { x: number, y: number },
 *   pixelTranslation: (px: number, py: number) => ArrayLike<number>,
 *   heightAt: (wx: number, wz: number) => number | undefined,
 *   placePlayer: (wx: number, wy: number, wz: number) => void,
 *   wodExpanded: () => boolean,
 * }} deps
 */
export function createWodDebugRuntime(deps) {
  return {
    info: () => {
      const { x, y } = deps.playerTravelPixel();
      const p = deps.built().get(`${x},${y}`);
      if (!p) return `Pixel ${x},${y} not built.`;
      const w = p.wodPickInfo;
      return w
        ? `Pixel ${x},${y}: ${w.name} (${w.expanded ? 'expanded' : 'stock'}) rect=${w.rect.x},${w.rect.y} ${w.rect.width}x${w.rect.height} hearths=${p.hearths?.length ?? 0}`
        : `Pixel ${x},${y}: no WoD site (hearths=${p.hearths?.length ?? 0}, wodExpanded=${deps.wodExpanded()})`;
    },
    audit: () => {
      const rows = [];
      for (const p of deps.built().values()) {
        if (!p.wodPickInfo) continue;
        rows.push(`${p.px},${p.py} ${p.wodPickInfo.name} (${p.wodPickInfo.expanded ? 'exp' : 'stock'}) h=${p.hearths?.length ?? 0}`);
      }
      return rows.length ? `WoD sites loaded (${rows.length}):\n${rows.join('\n')}` : 'No WoD sites in loaded pixels.';
    },
    tp: (query) => {
      const needle = String(query ?? '').toLowerCase();
      const here = deps.playerTravelPixel();
      let best = null;
      let bestDist = Infinity;
      for (const p of deps.built().values()) {
        const w = p.wodPickInfo;
        if (!w || (needle && !w.name.toLowerCase().includes(needle))) continue;
        const dx = p.px - here.x;
        const dy = p.py - here.y;
        // Prefer nearest match within the ±20 px local travel corridor (40×40)
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) <= 20 && Math.abs(dy) <= 20 && d < bestDist) {
          best = p;
          bestDist = d;
        } else if (!best) {
          best = p;
        }
      }
      if (!best) return `No loaded WoD site matching "${query || '*'}".`;
      const w = best.wodPickInfo;
      const t = deps.pixelTranslation(best.px, best.py);
      const wx = t[0] + (w.rect.x + w.rect.width * 0.5) * 6.4;
      const wz = t[2] + (w.rect.y + w.rect.height + 1.5) * 6.4;
      const gy = deps.heightAt(wx, wz) ?? (best.centerHeight ?? 0);
      deps.placePlayer(wx, gy + 0.5, wz);
      return `Teleported to ${w.name} at pixel ${best.px},${best.py}.`;
    },
  };
}
