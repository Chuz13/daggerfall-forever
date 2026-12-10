// @ts-check
// INSPECT-MODAL: Live Unit Inspect overlay (F6 / Tactical Pause RMB / [Inspect] button).
// Works on both Enhanced and Classic skins; registers with enhancedOverlays so gamePaused() & pointer release engage cleanly.

import { injectEnhancedStyle, injectEnhancedFonts } from '../enhanced/enhancedStyle.js';
import { registerOverlay } from '../enhanced/enhancedOverlays.js';
import { holdCursor, requestLook } from '../../player/pointerLock.js';
import { exitTacticalPause, enterTacticalPause, isTacticalPaused, setInspectPauseHold } from '../../player/tacticalPause.js';
import { eventMeans } from '../input.js';
import { renderBestiaryCard } from './bestiaryCard.js';
import { recordBestiarySighting } from '../../systems/bestiary/bestiaryStore.js';
import { t } from '../../systems/textManager.js';

let _activeInspect = null;

export const isInspectModalOpen = () => _activeInspect != null;

export function closeUnitInspect({ restorePause = true, relock = true } = {}) {
  if (!_activeInspect) return false;
  const cur = _activeInspect;
  _activeInspect = null;
  cur.cleanup();
  if (restorePause && cur.returnToTacticalPause) {
    enterTacticalPause();
    setInspectPauseHold(false);
  } else {
    setInspectPauseHold(false);
    if (relock && cur.canvas) {
      requestLook(cur.canvas);
    }
  }
  cur.onClose?.();
  return true;
}

/**
 * Open the live Unit Inspect modal for a foe or entity.
 * @param {{
 *   foe?: any,
 *   entity?: any,
 *   playerEntity: any,
 *   fetchBytes?: ((name: string) => Promise<Uint8Array>) | null,
 *   canvas?: any,
 *   regionIndex?: number | null,
 *   day?: number,
 *   returnToTacticalPause?: boolean,
 *   onOpenBestiary?: ((mobileType: number) => void) | null,
 *   onClose?: (() => void) | null,
 * }} opts
 */
export function openUnitInspect(opts) {
  if (typeof document === 'undefined') return null;
  const {
    foe = null,
    entity = null,
    playerEntity,
    fetchBytes = null,
    canvas = null,
    regionIndex = null,
    day = 0,
    returnToTacticalPause = isTacticalPaused(),
    onOpenBestiary = null,
    onClose = null,
  } = opts ?? {};
  const ent = entity ?? foe?.entity ?? null;
  const mt = ent?.mobileType ?? foe?.mobileType;
  if (!Number.isInteger(mt)) return null;

  if (_activeInspect) closeUnitInspect({ restorePause: false, relock: false });
  setInspectPauseHold(true);
  if (isTacticalPaused()) exitTacticalPause({ relock: false });

  recordBestiarySighting(playerEntity, foe ?? ent, { regionIndex, day });

  injectEnhancedStyle(document);
  injectEnhancedFonts(document);

  const root = document.createElement('div');
  root.id = 'enhanced-inspect';
  root.className = 'ins-backdrop';

  const win = document.createElement('div');
  win.className = 'ins-win';

  const top = document.createElement('div');
  top.className = 'ins-top';
  const h = document.createElement('span');
  h.className = 'ins-hdr';
  h.textContent = t('inspect.title', 'Unit Inspection');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ins-close';
  closeBtn.textContent = t('inspect.close', 'Close');
  closeBtn.addEventListener('click', () => closeUnitInspect());
  top.append(h, closeBtn);

  const body = document.createElement('div');
  body.className = 'ins-body';

  renderBestiaryCard(body, {
    mobileType: mt,
    playerEntity,
    liveFoe: foe,
    liveEntity: ent,
    fetchBytes,
    onOpenBestiary: onOpenBestiary
      ? (id) => {
          closeUnitInspect({ restorePause: false, relock: false });
          onOpenBestiary(id);
        }
      : null,
  });

  win.append(top, body);
  root.append(win);
  root.addEventListener('click', (e) => {
    if (e.target === root) closeUnitInspect();
  });
  document.body.append(root);

  const relHold = holdCursor();
  const unreg = registerOverlay(() => closeUnitInspect());
  const onKey = (e) => {
    if (eventMeans(e, 'Escape') || eventMeans(e, 'InspectTarget')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) closeUnitInspect();
    }
  };
  addEventListener('keydown', onKey, true);

  const cleanup = () => {
    removeEventListener('keydown', onKey, true);
    unreg();
    relHold();
    root.remove();
  };

  _activeInspect = { cleanup, returnToTacticalPause, canvas, onClose };
  return _activeInspect;
}
