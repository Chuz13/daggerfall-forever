// @ts-check
// Temporary boot & quickload profiler for measuring real `npm start` Continue load timings.

/** @type {{ boot: any, quickLoads: any[], indexPhases: { name: string, ms: number }[], initPhases: { name: string, ms: number }[], teleports: any[], pixelBuilds: any[] }} */
const _store = {
  boot: null,
  quickLoads: [],
  indexPhases: [],
  initPhases: [],
  teleports: [],
  pixelBuilds: [],
};

/** @type {string|null} */
let _activeTag = null;

/**
 * Sets the active profiling tag (e.g. `'boot'` or `'ingame'`) for nested teleport/pixel builds.
 * @param {string|null} tag
 */
export function setProfileTag(tag) {
  _activeTag = tag;
}

/**
 * Returns the active profiling tag, or null when idle.
 * @returns {string|null}
 */
export function getProfileTag() {
  return _activeTag;
}

/**
 * Formats a phase list as a compact breakdown block.
 * @param {string} title
 * @param {number} totalMs
 * @param {{ name: string, ms: number }[]} phases
 * @returns {string}
 */
function formatPhaseList(title, totalMs, phases) {
  const head = `[${title}] total=${totalMs}ms`;
  const lines = (phases ?? []).map((p) => {
    const pct = totalMs > 0 ? ((p.ms / totalMs) * 100).toFixed(1) : '0.0';
    return `  - ${p.name}: ${p.ms}ms (${pct}%)`;
  });
  return [head, ...lines].join('\n');
}

/**
 * Sums phase durations.
 * @param {{ ms: number }[]} phases
 * @returns {number}
 */
function sumPhases(phases) {
  let total = 0;
  for (const p of phases ?? []) total += Number(p.ms) || 0;
  return total;
}

/**
 * Formats a single quickload profile entry into a compact readable block.
 * @param {any} entry
 * @returns {string}
 */
export function formatQuickLoadEntry(entry) {
  if (!entry) return '(none)';
  const head = `[quickload:${entry.kind}] total=${entry.totalMs}ms loc=${entry.locationKey ?? '?'} interior=${!!entry.interior}`;
  const lines = (entry.phases ?? []).map((p) => {
    const pct = entry.totalMs > 0 ? ((p.ms / entry.totalMs) * 100).toFixed(1) : '0.0';
    return `  - ${p.name}: ${p.ms}ms (${pct}%)`;
  });
  return [head, ...lines].join('\n');
}

/**
 * Formats the stored boot + quickload profiles (or a sub-view) for in-game console inspection.
 * @param {string} [section]
 * @returns {string}
 */
export function formatBootProfile(section = '') {
  const sec = String(section || '').trim().toLowerCase();
  if (sec === 'index') {
    if (!_store.indexPhases.length) return '[boot:index] (none)';
    return formatPhaseList('boot:index', sumPhases(_store.indexPhases), _store.indexPhases);
  }
  if (sec === 'init') {
    if (!_store.initPhases.length) return '[boot:init] (none)';
    return formatPhaseList('boot:init', sumPhases(_store.initPhases), _store.initPhases);
  }
  if (sec === 'pixel') {
    const out = [];
    if (!_store.teleports.length && !_store.pixelBuilds.length) return '[boot:pixel] (none)';
    for (const tp of _store.teleports) {
      out.push(formatPhaseList(`teleport:${tp.tag} ${tp.px},${tp.py}`, tp.totalMs, tp.phases));
    }
    for (const pb of _store.pixelBuilds) {
      const loc = pb.location ? ` (${pb.location})` : '';
      out.push(formatPhaseList(`pixelBuild:${pb.tag} ${pb.px},${pb.py}${loc}`, pb.totalMs, pb.phases));
    }
    return out.join('\n');
  }

  const b = _store.boot;
  const out = [];
  if (b) {
    out.push(
      `[boot] total=${b.totalMs}ms shell=${!!b.shell} online=${!!b.online} load=${!!b.load} fast=${b.fastBoot !== false} skippedStartPixel=${!!b.skippedStartPixel}`,
    );
    for (const p of b.phases ?? []) {
      const pct = b.totalMs > 0 ? ((p.ms / b.totalMs) * 100).toFixed(1) : '0.0';
      out.push(`  - ${p.name}: ${p.ms}ms (${pct}%) @ ${p.atMs}ms`);
    }
    if (b.modWorldData) {
      const m = b.modWorldData;
      out.push(
        `  [modWorldData] total=${m.total}ms (arena=${m.arena}ms files=${m.files}ms patches=${m.patches}ms packs=${m.packs}ms firstVisit=${m.firstVisit}ms)`,
      );
    }
  } else {
    out.push('[boot] (not finished yet)');
  }
  for (const ql of _store.quickLoads) {
    out.push(formatQuickLoadEntry(ql));
  }
  out.push('Sub-views: bootprofile index | bootprofile init | bootprofile pixel');
  return out.join('\n');
}

/**
 * Records sub-phases inside `locationIndexAndTables`.
 * @param {{ name: string, ms: number }[]} phases
 */
export function recordIndexPhases(phases) {
  _store.indexPhases = phases;
  globalThis.__bootProfile = _store;
}

/**
 * Records sub-phases inside the synchronous `bootWorld` initialization gap.
 * @param {{ name: string, ms: number }[]} phases
 */
export function recordInitPhases(phases) {
  _store.initPhases = phases;
  globalThis.__bootProfile = _store;
}

/**
 * Appends a `_teleportToPixel` timing record (capped to last 6 entries).
 * @param {any} entry
 */
export function recordTeleportProfile(entry) {
  _store.teleports.push(entry);
  if (_store.teleports.length > 6) _store.teleports.shift();
  globalThis.__bootProfile = _store;
}

/**
 * Appends a `buildPixelNow` timing record (capped to last 6 entries).
 * @param {any} entry
 */
export function recordPixelBuildProfile(entry) {
  _store.pixelBuilds.push(entry);
  if (_store.pixelBuilds.length > 6) _store.pixelBuilds.shift();
  globalThis.__bootProfile = _store;
}

/**
 * Creates a scoped boot profiler that stores its result on `globalThis.__bootProfile`.
 * @param {Record<string, any>} [meta]
 */
export function createBootProfiler(meta = {}) {
  const t0 = performance.now();
  /** @type {{ name: string, ms: number, atMs: number }[]} */
  const phases = [];

  function begin(name) {
    const s = performance.now();
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      const now = performance.now();
      phases.push({
        name,
        ms: Math.round(now - s),
        atMs: Math.round(now - t0),
      });
    };
  }

  /**
   * @template T
   * @param {string} name
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async function time(name, fn) {
    const end = begin(name);
    try {
      return await fn();
    } finally {
      end();
    }
  }

  function finish(extra = {}) {
    const totalMs = Math.round(performance.now() - t0);
    _store.boot = { ...meta, totalMs, phases, ...extra };
    globalThis.__bootProfile = _store;
    return _store.boot;
  }

  return { begin, time, finish, t0 };
}

/**
 * Appends a `worldQuickLoad` timing record to `globalThis.__bootProfile.quickLoads`.
 * @param {any} entry
 */
export function recordQuickLoadProfile(entry) {
  _store.quickLoads.push(entry);
  globalThis.__bootProfile = _store;
}
