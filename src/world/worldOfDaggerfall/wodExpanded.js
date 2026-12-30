// @ts-check
// Backwards-compatible wrapper delegating to the dedicated Frontier picker (`src/world/frontier/frontierPicker.js`).

import {
  hash32,
  frontierMode,
  frontierOn,
  pickFrontierSite,
} from '../frontier/frontierPicker.js';

export { hash32 };

export function wodExpandedMode() {
  return frontierMode();
}

export function wodExpandedOn(opts) {
  return frontierOn(opts);
}

/**
 * @param {Parameters<typeof pickFrontierSite>[0]} tile
 * @param {Parameters<typeof pickFrontierSite>[1]} [ctx]
 */
export function pickExpandedWod(tile, ctx = {}) {
  return pickFrontierSite(tile, ctx);
}
