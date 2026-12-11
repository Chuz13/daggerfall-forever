// @ts-check
// TACTICAL-PAUSE: Pauses world simulation, freezes camera, frees cursor for HUD tooltips & 3D unit picking/inspect.
// Uses inputActions registry exclusively (eventMeans) to satisfy KB1 law 5.

import { holdCursor, requestLook } from './pointerLock.js';
import { overlayOpen } from '../ui/enhanced/enhancedOverlays.js';
import { eventMeans, isTextEntryTarget } from '../ui/input.js';
import { rayDirFromScreen } from './tapRay.js';
import { liveFoeTargets, liveFoeFor, pickActivatableHit } from './activate.js';

let _active = false;
let _inspectOpen = false;
let _releaseCursor = null;
const _listeners = new Set();
const NO_WALL_COLLIDER = Object.freeze({ raycast: () => Infinity });

export const isTacticalPaused = () => _active;
export function setInspectPauseHold(open) { _inspectOpen = !!open; }
export const isTacticalSimPaused = () => _active || _inspectOpen;

export function onTacticalPauseChange(fn) {
  if (typeof fn !== 'function') return () => {};
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function notify() {
  for (const fn of _listeners) {
    try { fn(_active); } catch { /* listener error isolated */ }
  }
}

export function enterTacticalPause({ online = false } = {}) {
  if (online || _active) return false;
  _active = true;
  if (!_releaseCursor) _releaseCursor = holdCursor();
  notify();
  return true;
}

export function exitTacticalPause({ relock = false, canvas = null } = {}) {
  if (!_active) return false;
  _active = false;
  const rel = _releaseCursor;
  _releaseCursor = null;
  if (rel) {
    try { rel(); } catch { /* ignore */ }
  }
  if (relock && canvas && !overlayOpen()) {
    requestLook(canvas);
  }
  notify();
  return true;
}

export function toggleTacticalPause({ online = false, relock = true, canvas = null } = {}) {
  return _active ? exitTacticalPause({ relock, canvas }) : enterTacticalPause({ online });
}

/**
 * Bind TacticalPause, InspectTarget, and Escape-to-exit-tactical-pause on capture phase.
 */
export function bindTacticalPauseKeys({
  canvas = null,
  isBlocked = () => false,
  isOnline = () => false,
  onInspect = () => {},
} = {}) {
  if (typeof addEventListener !== 'function') return () => {};
  const onKey = (e) => {
    if (e.repeat || isTextEntryTarget(e.target)) return;
    if (eventMeans(e, 'TacticalPause')) {
      if ((overlayOpen() || isBlocked()) && !_active) return;
      e.preventDefault();
      e.stopPropagation();
      toggleTacticalPause({ online: !!isOnline(), relock: true, canvas });
      return;
    }
    if (eventMeans(e, 'InspectTarget')) {
      if (overlayOpen() || (isBlocked() && !_active)) return;
      e.preventDefault();
      e.stopPropagation();
      onInspect();
      return;
    }
    if (_active && !_inspectOpen && eventMeans(e, 'Escape')) {
      e.preventDefault();
      e.stopPropagation();
      exitTacticalPause({ relock: true, canvas });
    }
  };
  addEventListener('keydown', onKey, true);
  return () => {
    removeEventListener('keydown', onKey, true);
    if (_active) exitTacticalPause({ relock: false });
  };
}

/**
 * Pick a live foe (or corpse fallback) along a ray from (clientX, clientY) or screen center.
 */
export function pickFoeAlongRay({
  eye = null,
  dir = null,
  foes = [],
  collider = null,
  maxDistance = 45,
} = {}) {
  if (!eye || !dir || !foes?.length) return null;
  const keyedFoes = foes.filter((f) => f && !f.dead);
  const resolvedTargets = [];
  for (let i = 0; i < keyedFoes.length; i++) {
    const f = keyedFoes[i];
    const t = liveFoeTargets([f], `tp_foe_${i}`)[0];
    if (t) resolvedTargets.push({ ...t, distance: maxDistance, reach: maxDistance, _foe: f });
  }
  if (!resolvedTargets.length) return null;
  const hit = pickActivatableHit(eye, dir, resolvedTargets, collider?.raycast ? collider : NO_WALL_COLLIDER);
  if (!hit) return null;
  const match = resolvedTargets.find((t) => t.key === hit.key);
  const foe = match?._foe ?? liveFoeFor(foes, hit.key, 'tp_foe');
  return foe ? { foe, distance: hit.distance } : null;
}

export function pickFoeAtScreenPoint(clientX, clientY, {
  canvas = null,
  proj = null,
  view = null,
  viewportRect = null,
  eye = null,
  foes = [],
  collider = null,
  maxDistance = 45,
} = {}) {
  if (!canvas || !proj || !view || !eye) return null;
  const cr = typeof canvas.getBoundingClientRect === 'function'
    ? canvas.getBoundingClientRect()
    : { left: 0, top: 0, width: canvas.clientWidth || canvas.width, height: canvas.clientHeight || canvas.height };
  const w = cr.width || canvas.clientWidth || canvas.width;
  const h = cr.height || canvas.clientHeight || canvas.height;
  const sx = clientX - cr.left;
  const sy = clientY - cr.top;
  const dir = rayDirFromScreen(sx, sy, w, h, proj, view, eye, viewportRect ?? null);
  if (!dir) return null;
  return pickFoeAlongRay({ eye, dir, foes, collider, maxDistance });
}
