// WA1 (2026-09-25): DFU'S PER-MOD SAVE SLOT, FOR EVERY MOD THAT HAS ONE.
//
// A mod that implements IHasModSaveData gets one record per save:
// SaveLoadManager writes `GetSaveData()` beside the save (:1200-1210),
// and a load hands back what it wrote - or, for a save without one (taken
// before the mod was installed, or with it off), the mod's own
// `NewSaveData()` (:1524-1535). Horse Cart and Cargo was the first such
// mod here and rides its own seams in the hosts (AUDIT HCC H3, its
// OnStartLoad and OnNewGame are its own IL's); every mod after it
// registers here instead, and the hosts ask this module once.
//
// The record rides `snapshotPlayer`'s `modData` under the mod's vendor
// name - the same slot HCC's does.

const EXTERNAL_MOD_DATA_KEYS = new Set(['horse-cart-and-cargo', 'miniDungeons']);

const _mods = new Map();   // vendor -> { newSaveData, getSaveData, restoreSaveData }
const _dormantModData = new Map();   // vendor -> deep-cloned payload for installed-but-disabled mods
let _isInstalledMod = null;

function cloneModPayload(value) {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  try {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  } catch {
    return JSON.parse(JSON.stringify(value));
  }
}

/** Inject a predicate checking whether a vendor id belongs to an installed (discovered) mod. */
export function setInstalledModCheck(fn) {
  _isInstalledMod = typeof fn === 'function' ? fn : null;
}

/** Register a mod's three members; a second registration for the vendor replaces the first. CSA-J: `newGame`, where
 *  a mod has one, is what a new game does with it in place of its NewSaveData restored. */
export function registerModSaveData(vendor, { newSaveData, getSaveData, restoreSaveData, newGame = null }) {
  _mods.set(vendor, { newSaveData, getSaveData, restoreSaveData, newGame });
  if (_dormantModData.has(vendor)) {
    const pending = _dormantModData.get(vendor);
    _dormantModData.delete(vendor);
    try {
      restoreSaveData?.(pending);
    } catch (e) {
      console.error(`Failed to load dormant mod data for \`${vendor}\`. Exception: ${e?.message ?? e}`);
    }
  }
}

/** Every registered mod's record, by vendor - what a save writes (GetSaveData, whatever the mod's switch says). */
export function modSaveRecords() {
  const out = {};
  for (const [vendor, payload] of _dormantModData) {
    if (!_mods.has(vendor) && !EXTERNAL_MOD_DATA_KEYS.has(vendor) && payload !== undefined) {
      out[vendor] = cloneModPayload(payload);
    }
  }
  for (const [vendor, m] of _mods) {
    const rec = m.getSaveData();
    if (rec !== undefined) out[vendor] = rec;
  }
  return out;
}

/**
 * A load: each registered mod gets its own record back, or its NewSaveData when the save carries none (:1529-1534).
 * CSA-D: each inside SaveLoadManager's own try (:1524-1540) - a mod whose RestoreSaveData throws is told on the HUD
 * ("Failed to load mod data for `<title>`. Check log for errors.", 3 s) and logged, and the load goes on to the next.
 * `onError(vendor, error)` is the host's HUD; with none, the log alone.
 */
export function restoreModSaveRecords(modData, onError = null) {
  _dormantModData.clear();
  for (const [vendor, m] of _mods) {
    const rec = modData?.[vendor];
    try {
      m.restoreSaveData(rec != null ? rec : m.newSaveData());
    } catch (e) {
      console.error(`Failed to load mod data for \`${vendor}\`. Exception: ${e?.message ?? e}`);
      onError?.(vendor, e);
    }
  }
  if (modData && typeof modData === 'object' && typeof _isInstalledMod === 'function') {
    for (const [vendor, payload] of Object.entries(modData)) {
      if (_mods.has(vendor) || EXTERNAL_MOD_DATA_KEYS.has(vendor) || payload === undefined || payload === null) continue;
      if (_isInstalledMod(vendor) === true) {
        try {
          _dormantModData.set(vendor, cloneModPayload(payload));
        } catch {
          // ignore uncloneable dormant payload
        }
      }
    }
  }
}

/**
 * A new game: every registered mod starts from its NewSaveData.
 *
 * DEPARTURE, recorded: DFU calls nothing on a mod's save interface for a
 * new game - a mod that keeps its state in statics (Warm Ashes' `tempShip`)
 * would carry the last character's into the next one, within one session.
 * The port's host is built per game and hands a new character a clean record.
 */
export function newGameModSaveRecords() {
  _dormantModData.clear();
  for (const m of _mods.values()) {
    if (m.newGame) m.newGame();
    else m.restoreSaveData(m.newSaveData());
  }
}

export const registeredModSaveVendors = () => [..._mods.keys()];
export const dormantModSaveVendors = () => [..._dormantModData.keys()];
/** Test seam. */
export function _resetModSaveData() {
  _mods.clear();
  _dormantModData.clear();
  _isInstalledMod = null;
}
