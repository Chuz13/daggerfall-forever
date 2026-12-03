// @ts-check
import { FEATURES, resolveControl } from './features.js';

export const COMBAT_FEEL_PRESET_ROWS = Object.freeze([
  'combat-feel',
  'combat-sparks',
  'combat-hitmarker',
  'combat-audio',
  'combat-hitstop',
  'combat-damage-arcs',
  'combat-backstab-whoosh',
  'combat-blood-lens',
  'combat-lowhp-pulse',
  'combat-killstreak',
  'combat-parry-glint',
  'active-block',
]);

export const COMBAT_FEEL_PRESETS = Object.freeze([
  Object.freeze({
    id: 'classic',
    label: 'Classic DFU',
    values: Object.freeze({
      'combat-feel': 'off',
      'combat-sparks': false,
      'combat-hitmarker': false,
      'combat-audio': false,
      'combat-hitstop': 'off',
      'combat-damage-arcs': false,
      'combat-backstab-whoosh': false,
      'combat-blood-lens': 'off',
      'combat-lowhp-pulse': false,
      'combat-killstreak': false,
      'combat-parry-glint': 'off',
      'active-block': false,
    }),
  }),
  Object.freeze({
    id: 'subtle',
    label: 'Subtle',
    values: Object.freeze({
      'combat-feel': 'subtle',
      'combat-sparks': true,
      'combat-hitmarker': true,
      'combat-audio': true,
      'combat-hitstop': 'hitstop',
      'combat-damage-arcs': true,
      'combat-backstab-whoosh': true,
      'combat-blood-lens': 'subtle',
      'combat-lowhp-pulse': false,
      'combat-killstreak': false,
      'combat-parry-glint': 'off',
      'active-block': true,
    }),
  }),
  Object.freeze({
    id: 'vermintide',
    label: 'Vermintide',
    values: Object.freeze({
      'combat-feel': 'modern',
      'combat-sparks': true,
      'combat-hitmarker': true,
      'combat-audio': true,
      'combat-hitstop': 'full',
      'combat-damage-arcs': true,
      'combat-backstab-whoosh': true,
      'combat-blood-lens': 'vermintide',
      'combat-lowhp-pulse': true,
      'combat-killstreak': true,
      'combat-parry-glint': 'off',
      'active-block': true,
    }),
  }),
]);

/**
 * Reads a row's normalized value for preset matching.
 * @param {string} id
 * @param {(id: string) => any} valueOf
 */
function readPresetValue(id, valueOf) {
  const raw = valueOf(id);
  const f = FEATURES.find((x) => x.id === id);
  const c = resolveControl(f);
  if (typeof c?.readOf === 'function') return c.readOf(raw);
  return raw;
}

/**
 * Returns the active combat feel preset matching all 12 modular rows, or `null` (`Custom`).
 * @param {(id: string) => any} valueOf
 */
export function combatFeelPresetNow(valueOf) {
  return (
    COMBAT_FEEL_PRESETS.find((p) =>
      COMBAT_FEEL_PRESET_ROWS.every((id) => String(readPresetValue(id, valueOf)) === String(p.values[id])),
    ) ?? null
  );
}
