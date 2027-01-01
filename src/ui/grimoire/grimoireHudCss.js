// GRIM-PARITY (Wave 2): Extra HUD role selectors and parity CSS appended by src/ui/grimoireDress.js.
// Leaf module imported only by grimoireDress.js (+0 to main.js static boot graph / BOOT2).

export const GRIM_HUD_EXTRA_ROLES = Object.freeze({
  window: [],
  panel: [],
  button: [],
  chip: ['.hud-clock', '.hud-arrows'],
  input: [],
  tabs: [],
  well: [],
  header: [],
});

export function grimoireHudParityCss({ G, T, px, v, grimoireImg }) {
  const PAGE = `${v('page')} 0 0 / ${px(118)} auto repeat, ${T.page}`;
  const SCROLL = `${v('scroll')} 0 0 / ${px(118)} auto repeat, ${T.scroll}`;
  const WOOD = `${v('wood')} 0 0 / ${px(118)} auto repeat, ${T.wood}`;
  const WOOD_DARK = `linear-gradient(rgba(0,0,0,0.28), rgba(0,0,0,0.28)), ${WOOD}`;
  const OUTLINE_SHADOW = `-1px 0 0 ${T.outline}, 1px 0 0 ${T.outline}, 0 -1px 0 ${T.outline}, 0 1px 0 ${T.outline}, 1px 2px 0 rgba(0,0,0,0.6)`;
  const WOOD_SHADOW = `1px 1px 0 ${T.outline}, 2px 2px 0 rgba(0,0,0,0.45)`;

  return `
/* ── GRIM-PARITY (Wave 2): HUD, COMPASS, VIALS, HOTBAR, FEEDS & DIAL ── */

/* 1. Clock & Arrows plates (wood chips matching .hud-temp) */
${G} .hud-clock,
${G} .hud-arrows {
  background: ${WOOD_DARK} !important;
  border-color: ${T.woodLit} ${T.woodDark} ${T.outline} ${T.woodMid} !important;
  box-shadow: 0 0 0 1px ${T.outline}, 2px 2px 0 rgba(0,0,0,0.45) !important;
  color: ${T.cream} !important;
}
${G} .hud-clocktime,
${G} .hud-arrows:not([data-kind="custom"]) .hud-arrowtext {
  color: ${T.cream} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  font-size: 13px !important;
  line-height: 1 !important;
}
${G}[data-grim-grid="on"] .hud-clocktime,
${G}[data-grim-grid="on"] .hud-arrowtext {
  font-size: 13px !important;
  line-height: 1 !important;
}
${G} .hud-arrows[data-kind="conjured"] { border-color: #7eb6f2 #28466e #14243a #5a8ec8 !important; }
${G} .hud-arrows[data-kind="conjured"] .hud-arrowtext { color: #b6dcff !important; }
${G} .hud-arrows[data-kind="infinite"] { border-color: ${T.goldLeaf} #6e4e18 #3a260a #b88e2e !important; }
${G} .hud-arrows[data-kind="infinite"] .hud-arrowtext { color: ${T.yellow} !important; }

/* 2. Compass markers above COMPBOX ::after (z-index 3) & turned-compass arrow flipping */
${G} .hud-compass .hud-star,
${G} .hud-compass .hud-egarch,
${G} .hud-compass .hud-wayout {
  z-index: 4;
}
${G} .hud-compass .hud-wayout {
  top: calc(2 * var(--gcm)) !important;
  bottom: auto !important;
}
${G} .hud-compass[data-hm-turn] .hud-wayout {
  top: auto !important;
  bottom: calc(2 * var(--gcm)) !important;
}
${G} .hud-compass[data-hm-turn] .hud-detect,
${G} .hud-compass[data-hm-turn] .hud-party,
${G} .hud-compass[data-hm-turn] .hud-node,
${G} .hud-compass[data-hm-turn] .hud-wayout {
  transform: scaleY(-1);
  transform-origin: center center;
}

/* 3. barLoss inside glass vials (row + upright), foe bar & boss bar */
${G} .hud-vital .hud-track,
${G} .hud-foe .hud-foetrack,
${G} .wb-boss-track {
  overflow: hidden;
}
${G} .hud-vital .hud-ghost {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: ${px(5, 'gq')};
  max-width: calc(100% - ${px(7, 'gq')});
  z-index: -1;
  border-radius: 0;
  opacity: 0.78;
  filter: brightness(0.72) saturate(0.95);
  animation: none;
  background: linear-gradient(180deg, #e07058 0 1px, #a83828 1px calc(100% - 2px), #5a1810 calc(100% - 2px)) !important;
}
${G} .hud-magicka .hud-ghost {
  background: linear-gradient(180deg, #7ea8e8 0 1px, #2f5fb4 1px calc(100% - 2px), #162e5a calc(100% - 2px)) !important;
}
${G} .hud-fatigue .hud-ghost {
  background: linear-gradient(180deg, #98d878 0 1px, #4f8f34 1px calc(100% - 2px), #224416 calc(100% - 2px)) !important;
}
${G} .hud-vital .hud-chunk,
${G} .hud-foe .hud-foetrack .hud-chunk {
  top: 2px;
  bottom: 2px;
  pointer-events: none;
}
${G} .hud-vital .hud-chunk::before,
${G} .hud-vital .hud-chunk::after,
${G} .hud-foe .hud-foetrack .hud-chunk::before,
${G} .hud-foe .hud-foetrack .hud-chunk::after {
  box-shadow: 0 0 0 1px ${T.outline};
}
${G}[data-grim-vitals="upright"] .hud-vital .hud-ghost {
  top: 2px;
  bottom: 2px;
  left: ${px(3, 'gq')};
  max-width: calc(100% - ${px(9, 'gq')});
  opacity: 0.8;
  filter: brightness(0.7) saturate(0.95);
}
${G}[data-grim-vitals="upright"] .hud-vital .hud-chunk {
  top: 2px;
  bottom: 2px;
}
${G} .hud-foe .hud-foetrack .hud-ghost {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: ${px(5, 'gfoe')};
  max-width: calc(100% - ${px(7, 'gfoe')});
  z-index: -1;
  opacity: 0.82;
  filter: brightness(0.7) saturate(0.9);
  background: linear-gradient(180deg, #e07058 0 1px, #a83828 1px calc(100% - 2px), #5a1810 calc(100% - 2px)) !important;
}
${G} .wb-boss-ghost {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: ${px(5, 'gboss')};
  max-width: calc(100% - ${px(7, 'gboss')});
  z-index: 0;
  opacity: 0.82 !important;
  filter: brightness(0.7) saturate(0.9);
  background: linear-gradient(180deg, #e07058 0 1px, #a83828 1px calc(100% - 2px), #5a1810 calc(100% - 2px)) !important;
}
${G} .wb-boss-bar.sea .wb-boss-ghost {
  background: linear-gradient(180deg, #7ea8e8 0 1px, #2f5fb4 1px calc(100% - 2px), #162e5a calc(100% - 2px)) !important;
}
${G} .wb-boss-fill {
  position: relative;
  z-index: 1;
}

/* 4. Vitals Display Modes (percent / currentMax / combo) in BOTH row and upright modes */
${G}[data-grim-vitals="row"] .hud-vital .hud-track,
${G}:not([data-grim-vitals="upright"]) .hud-vital .hud-track {
  min-height: 22px;
  height: max(22px, ${px(11, 'gq')});
  align-items: center;
  justify-content: space-between;
  gap: 3px;
}
${G}[data-grim-vitals="row"] .hud-vlabel,
${G}:not([data-grim-vitals="upright"]) .hud-vlabel,
${G}[data-grim-grid="on"][data-grim-vitals="row"] .hud-vlabel,
${G}[data-grim-grid="on"]:not([data-grim-vitals="upright"]) .hud-vlabel {
  font-size: 11px !important;
  line-height: 1 !important;
  white-space: nowrap !important;
  letter-spacing: 0.02em !important;
  padding-left: ${px(4, 'gq')};
}
${G}[data-grim-vitals="row"] .hud-num,
${G}:not([data-grim-vitals="upright"]) .hud-num,
${G}[data-grim-grid="on"][data-grim-vitals="row"] .hud-num,
${G}[data-grim-grid="on"]:not([data-grim-vitals="upright"]) .hud-num {
  font-size: 11px !important;
  line-height: 1 !important;
  white-space: nowrap !important;
  padding-right: 5px;
}
${G}[data-grim-vitals="row"] .hud-bars[data-vitals-mode="combo"] .hud-vlabel,
${G}:not([data-grim-vitals="upright"]) .hud-bars[data-vitals-mode="combo"] .hud-vlabel,
${G}[data-grim-grid="on"][data-grim-vitals="row"] .hud-bars[data-vitals-mode="combo"] .hud-vlabel,
${G}[data-grim-grid="on"]:not([data-grim-vitals="upright"]) .hud-bars[data-vitals-mode="combo"] .hud-vlabel {
  font-size: 10px !important;
  line-height: 1 !important;
  padding-left: ${px(3, 'gq')};
}
${G}[data-grim-vitals="row"] .hud-bars[data-vitals-mode="combo"] .hud-num,
${G}:not([data-grim-vitals="upright"]) .hud-bars[data-vitals-mode="combo"] .hud-num,
${G}[data-grim-grid="on"][data-grim-vitals="row"] .hud-bars[data-vitals-mode="combo"] .hud-num,
${G}[data-grim-grid="on"]:not([data-grim-vitals="upright"]) .hud-bars[data-vitals-mode="combo"] .hud-num {
  font-size: 10px !important;
  line-height: 1 !important;
  padding-right: 4px;
}
/* Upright vials: show compact pill readout centered horizontally at foot when non-empty */
${G}[data-grim-vitals="upright"] .hud-bars:has(.hud-num:not(:empty)) {
  gap: 10px;
}
${G}[data-grim-vitals="upright"] .hud-vital .hud-track {
  overflow: visible;
}
${G}[data-grim-vitals="upright"] .hud-vital .hud-num:not(:empty),
${G}[data-grim-grid="on"][data-grim-vitals="upright"] .hud-vital .hud-num:not(:empty) {
  display: inline-block !important;
  position: absolute;
  left: 6px;
  top: 50%;
  transform-origin: center center;
  transform: translate(-50%, -50%) rotate(90deg);
  padding: 1px 3px;
  background: rgba(20, 11, 4, 0.9);
  border: 1px solid rgba(200, 165, 42, 0.55);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  color: ${T.cream};
  font-size: 10px !important;
  line-height: 1 !important;
  white-space: nowrap !important;
  text-shadow: 1px 1px 0 ${T.outline};
  pointer-events: none;
  z-index: 3;
}

/* 5. Wide 180-degree compass, high-contrast marker halos, & Alt+U HUD Layout Editor parity */
${G} .hud-compass {
  --gcm-mark: calc(6 * var(--gcm) + 7px);
  --gcm-box: min(calc(208 * var(--gcm)), 60vw);
  --gcw: calc(var(--gcm-box) - 2 * var(--gcm-mark));
  width: var(--gcw);
  margin-left: var(--gcm-mark);
  margin-right: var(--gcm-mark);
}
${G} .hud-compass[data-hm-len] {
  --gcw: calc((var(--gcm-box) - 2 * var(--gcm-mark)) * var(--hml, 1));
  width: var(--gcw) !important;
}
${G} .hud-compass::after {
  background-image: var(--grim-compBoxWide, url("${grimoireImg('COMPBOX')}"));
}
${G} .hud-compass .hud-strip {
  background-image: var(--grim-compassLoop, url("${grimoireImg('COMPASS')}"));
  background-repeat: repeat-x;
  background-size: calc(2 * var(--gcw)) calc(14 * var(--gcm));
  background-position-x: calc((0.4375 - 2 * var(--hud-heading, 0)) * var(--gcw) + var(--gcm-mark) - 2 * var(--gcm));
  background-position-y: calc(4 * var(--gcm));
}
${G} .hud-compass[data-hm-turn] .hud-strip {
  background-position-y: calc(0.5 * var(--gcm));
}
${G} .hud-compass[data-hm-len]::after {
  left: calc(-1 * var(--gcm-mark));
  right: calc(-1 * var(--gcm-mark));
  background-size: 100% 100%;
}
${G} .hud-compass[data-hm-len] .hud-strip {
  left: calc(2 * var(--gcm) - var(--gcm-mark));
  right: calc(2 * var(--gcm) - var(--gcm-mark));
}
/* High-contrast marker halos & complete z-index parity over the z-index: 3 compass frame */
${G} .hud-compass .hud-quest,
${G} .hud-compass .hud-gate,
${G} .hud-compass .hud-egarch,
${G} .hud-compass .hud-star {
  z-index: 5;
}
${G} .hud-compass .hud-boat,
${G} .hud-compass .hud-serpent,
${G} .hud-compass .hud-sd,
${G} .hud-compass .hud-wayout {
  z-index: 4;
}
${G} .hud-compass .hud-quest {
  background: rgba(16, 9, 4, 0.92) !important;
  box-shadow: 0 0 0 1.5px rgba(14, 7, 2, 0.96), 0 0 4px 1px rgba(14, 7, 2, 0.78) !important;
}
${G} .hud-compass .hud-gate {
  box-shadow: 0 0 0 1.5px rgba(18, 6, 2, 0.96), 0 0 5px 1.5px rgba(255, 78, 28, 0.85) !important;
}
${G} .hud-compass .hud-egarch {
  box-shadow: 0 0 0 1.5px rgba(18, 9, 2, 0.96), 0 0 5px 1.5px rgba(255, 199, 82, 0.8) !important;
}
${G} .hud-compass .hud-serpent {
  box-shadow: 0 0 0 1.5px rgba(12, 8, 4, 0.96), 0 0 4px 1px rgba(12, 8, 4, 0.72) !important;
}
${G} .hud-compass .hud-sd {
  background: rgba(16, 9, 4, 0.92) !important;
  box-shadow: 0 0 0 1.5px rgba(14, 7, 2, 0.96), 0 0 4px 1px rgba(14, 7, 2, 0.78) !important;
}
${G} .hud-compass .hud-star {
  filter: drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 3px rgba(24, 10, 42, 0.92)) !important;
}
${G} .hud-compass .hud-boat {
  filter: drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 1px 2px rgba(14, 7, 2, 0.82)) !important;
}
${G} .hud-compass .hud-detect {
  border-left-width: 4px !important;
  border-right-width: 4px !important;
  border-top-width: 6px !important;
  margin-left: -4px !important;
  border-top-color: #c82414 !important;
  filter: drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 1px 1.5px rgba(14, 7, 2, 0.82)) !important;
}
${G} .hud-compass .hud-party,
${G} .hud-compass .hud-node,
${G} .hud-compass .hud-ship {
  filter: drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 1px rgba(14, 7, 2, 0.95)) drop-shadow(0 1px 1.5px rgba(14, 7, 2, 0.78)) !important;
}
${G} .hud-compass .hud-wayout {
  filter: drop-shadow(0 0 1px rgba(14, 7, 2, 0.98)) drop-shadow(0 0 1px #efe6cf) drop-shadow(0 1px 2px rgba(14, 7, 2, 0.9)) !important;
}
${G} .hud-breath[data-hm-len] .hud-track,
${G} .hud-grip[data-hm-len] .hud-track {
  width: calc(${px(86, 'gq')} * var(--hml, 1)) !important;
  background-size: 100% 100% !important;
}
${G} .hud-breath[data-hm-len] .hud-fill,
${G} .hud-grip[data-hm-len] .hud-fill {
  background-size: 100% 100% !important;
}
/* Hide Plus brass clasps on Renown bar and match upright width cleanly with data-hm-len */
${G} .hud-renown .hud-renowntrack::before,
${G} .hud-renown .hud-renowntrack::after {
  display: none !important;
  content: none !important;
}
${G}[data-grim-vitals="upright"] .hud-renown[data-hm-len] {
  width: calc((2 * min(190px, 23vw) + 16px) * var(--hml, 1)) !important;
}
${G} .hud-renown[data-hm-len] {
  width: calc((3 * min(190px, 23vw) + 28px) * var(--hml, 1)) !important;
}

/* 6. Upright vials in retro pillarbox & touch stick clearance */
${G}[data-grim-vitals="upright"] .hud-bars {
  left: calc(50% + (18px + var(--ui-pillar, 0px) - 50vw) / var(--hud-scale, 1));
}
${G} .hud .hud-quick.stickclear {
  left: calc(156px + var(--ui-pillar, 0px) + env(safe-area-inset-left, 0px)) !important;
}
${G}[data-grim-vitals="upright"] .hud .hud-quick.stickclear {
  left: calc(156px + var(--ui-pillar, 0px) + env(safe-area-inset-left, 0px)) !important;
}
@media (max-width: 760px) {
  ${G} .hud .hud-quick.stickclear,
  ${G}[data-grim-vitals="upright"] .hud .hud-quick.stickclear {
    left: calc(160px + var(--ui-pillar, 0px) + env(safe-area-inset-left, 0px)) !important;
  }
}

/* 7. Multi-Hotbar & Status Widget in Grimoire wood/parchment/gold-ink */
${G} .hb .hb-pager {
  gap: 2px;
}
${G} .hb .hb-pgbtn,
${G}[data-grim-grid="on"] .hb .hb-pgbtn {
  background: ${WOOD_DARK} !important;
  border: 1px solid ${T.woodMid} !important;
  color: ${T.cream} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  font-size: 11px !important;
  line-height: 1 !important;
  box-shadow: 0 0 0 1px ${T.outline};
}
${G} .hb .hb-pgbtn.sec {
  border-color: rgba(216, 176, 74, 0.55) !important;
  color: ${T.goldLeaf} !important;
}
${G} .hb .hb-pgbtn.on {
  background: ${T.red} !important;
  border-color: ${T.goldLeaf} !important;
  color: ${T.yellow} !important;
}
${G} .hb.hb-stacked .hb-row-sec {
  opacity: 0.9;
}
${G} .hb.hb-chord-live .hb-row-sec .hb-slot:not(.hb-empty) .hb-frame {
  border-color: ${T.yellow} !important;
  box-shadow: inset 0 0 8px rgba(244, 224, 76, 0.35) !important;
}
/* Active-row frame cue visible even on empty slots */
${G} .hb.hb-multibar .hb-row-active .hb-slot.hb-empty .hb-frame {
  border: 2px solid rgba(216, 176, 74, 0.58) !important;
  border-image: none !important;
}
${G} .hb.hb-multibar .hb-row-active .hb-slot:not(.hb-empty) .hb-frame {
  border: 2px solid rgba(244, 224, 76, 0.85) !important;
  border-image: none !important;
}
/* Replace Plus brass diamond on active slot with clean Grimoire red/gold highlight frame */
${G} .hb .hb-slot.hb-active::after {
  content: none !important;
  display: none !important;
}
${G} .hb .hb-slot.hb-active .hb-frame {
  border: 2px solid ${T.yellow} !important;
  box-shadow: inset 0 0 0 1px ${T.red}, inset 0 0 12px rgba(216, 176, 74, 0.45) !important;
}
${G} .hb .hb-ghosttile {
  background: ${WOOD_DARK} !important;
  border: 2px solid ${T.goldLeaf} !important;
  box-shadow: 0 0 0 1px ${T.outline}, 2px 3px 6px rgba(0,0,0,0.55) !important;
}
${G} .hb .hb-ghostverb,
${G}[data-grim-grid="on"] .hb .hb-ghostverb {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border: 1px solid ${T.outline} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  font-size: 11px !important;
  line-height: 1 !important;
}
/* Protect compact hotbar & status micro-labels from 16px/32px snap overflow */
${G} .hb .hb-key,
${G} .hb .hb-count,
${G} .hb .hb-count.hb-hpcost,
${G} .hb .hb-pip,
${G} .hb .hb-glyph[data-len="3"],
${G}[data-grim-grid="on"] .hb .hb-key,
${G}[data-grim-grid="on"] .hb .hb-count,
${G}[data-grim-grid="on"] .hb .hb-count.hb-hpcost,
${G}[data-grim-grid="on"] .hb .hb-pip,
${G}[data-grim-grid="on"] .hb .hb-glyph[data-len="3"] {
  font-size: 11px !important;
  line-height: 1 !important;
  letter-spacing: 0 !important;
}
${G} .hb .hb-slot.hb-spell .hb-count.hb-hpcost,
${G}[data-grim-grid="on"] .hb .hb-slot.hb-spell .hb-count.hb-hpcost {
  color: #ff9a8a !important;
}
${G} .hst-foot,
${G} .hfe-foot,
${G}[data-grim-grid="on"] .hst-foot,
${G}[data-grim-grid="on"] .hfe-foot {
  font-size: 10px !important;
  line-height: 1.1 !important;
  background: rgba(20, 11, 4, 0.92) !important;
  color: ${T.cream} !important;
  border: 1px solid ${T.woodMid} !important;
  text-shadow: 1px 1px 0 ${T.outline} !important;
}
${G}[data-grim-grid="on"] .inv-tip.hud-tip > .card h3 {
  font-size: 20px !important;
  line-height: 1.15 !important;
}

/* 8. Foe Target, Tactical Pause & Live Feeds */
${G} .hud-foeinspect,
${G}[data-grim-grid="on"] .hud-foeinspect {
  background: ${WOOD_DARK} !important;
  border: 1px solid ${T.goldLeaf} !important;
  color: ${T.yellow} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  box-shadow: 0 0 0 1px ${T.outline};
  font-size: 11px !important;
  line-height: 1.1 !important;
}
${G} .hud-foeinspect:hover,
${G} .hud-foeinspect:focus-visible {
  background: ${T.red} !important;
  border-color: ${T.yellow} !important;
  color: #fff6b8 !important;
}
${G} .hud-foetraits,
${G}[data-grim-grid="on"] .hud-foetraits {
  font-size: 11px !important;
  line-height: 1.1 !important;
  color: ${T.cream} !important;
}
${G} .hud-foetrait,
${G}[data-grim-grid="on"] .hud-foetrait {
  background: ${PAGE} !important;
  border: 1px solid ${T.woodMid} !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
  box-shadow: 0 1px 0 rgba(0,0,0,0.45);
  font-size: 11px !important;
  line-height: 1.15 !important;
}
${G} .hud-foe.inspectable .hud-foetrait {
  border-color: ${T.red} !important;
}
${G} .hud-foeeffects .hfe-tile {
  background: ${WOOD_DARK} !important;
  border: 2px solid ${T.woodLit} !important;
  box-shadow: 0 0 0 1px ${T.outline} !important;
}
${G} .hfe-chip.buff .hfe-tile {
  border-color: #9ad18b #2e5927 #2e5927 #9ad18b !important;
}
${G} .hfe-chip.debuff .hfe-tile {
  border-color: #e87a68 ${T.redDeep} ${T.redDeep} #e87a68 !important;
}
${G} .hud-foe.inspectable .hfe-chip:hover .hfe-tile {
  border-color: ${T.yellow} ${T.red} ${T.red} ${T.yellow} !important;
}

/* Tactical Pause frame & lifted bar above bottom-center vitals/hotbar/Renown */
${G} .hud-tacpause {
  box-shadow: inset 0 0 0 2px rgba(216, 176, 74, 0.5), inset 0 0 36px rgba(20, 11, 4, 0.5) !important;
}
${G} .hud-tacpause-bar,
${G}[data-grim-grid="on"] .hud-tacpause-bar {
  bottom: calc(116px + env(safe-area-inset-bottom, 0px)) !important;
  background: ${PAGE} !important;
  border: 2px solid ${T.woodMid} !important;
  box-shadow: 0 0 0 1px ${T.outline}, 2px 3px 8px rgba(0,0,0,0.55) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
  font-size: 12px !important;
  line-height: 1.2 !important;
}
${G} body:has(.hud-renown.on) .hud-tacpause-bar,
${G} body:has(.hb.on) .hud-tacpause-bar {
  bottom: calc(156px + env(safe-area-inset-bottom, 0px)) !important;
}
${G}[data-grim-pages="scroll"] .hud-tacpause-bar {
  background: ${SCROLL} !important;
}
${G} .hud-tacpause-btn,
${G}[data-grim-grid="on"] .hud-tacpause-btn {
  background: ${WOOD_DARK} !important;
  border: 1px solid ${T.goldLeaf} !important;
  color: ${T.yellow} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  font-size: 11px !important;
  line-height: 1.1 !important;
}
${G} .hud-tacpause-btn:hover,
${G} .hud-tacpause-btn:focus-visible {
  background: ${T.red} !important;
  border-color: ${T.yellow} !important;
  color: #fff6b8 !important;
}

/* Pickup Feed & Haul Cards */
${G} .pickfeed-card {
  background: ${PAGE} !important;
  border: 2px solid ${T.woodMid} !important;
  border-color: ${T.woodLit} ${T.woodDark} ${T.outline} ${T.woodMid} !important;
  box-shadow: 0 0 0 1px ${T.outline}, inset 3px 0 0 var(--pf-edge, ${T.red}), 2px 3px 6px rgba(0,0,0,0.45) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
  font-size: 13px !important;
  line-height: 1.2 !important;
}
${G}[data-grim-grid="on"] .pickfeed-card {
  font-size: 13px !important;
  line-height: 1.2 !important;
}
${G}[data-grim-pages="scroll"] .pickfeed-card {
  background: ${SCROLL} !important;
}
${G} .pickfeed-card .pickfeed-plus {
  color: ${T.red} !important;
  text-shadow: none !important;
}
${G} .pickfeed-card .pickfeed-name,
${G} .pickfeed-card .pickfeed-count {
  color: ${T.ink} !important;
  text-shadow: none !important;
}
${G} .pickfeed-card .pickfeed-icon {
  background: rgba(58, 36, 20, 0.22) !important;
  border-color: ${T.woodMid} !important;
}
${G} .haul-head,
${G} .haul-sub,
${G} .haul-tag,
${G} .haul-row,
${G}[data-grim-grid="on"] .haul-head,
${G}[data-grim-grid="on"] .haul-sub,
${G}[data-grim-grid="on"] .haul-tag,
${G}[data-grim-grid="on"] .haul-row {
  font-size: 11px !important;
  line-height: 1.2 !important;
  text-shadow: none !important;
}
${G} .haul-head { color: ${T.red} !important; }
${G} .haul-sub,
${G} .haul-row { color: ${T.inkSoft} !important; }
${G} .haul-tag {
  background: ${WOOD_DARK} !important;
  border: 1px solid ${T.woodMid} !important;
  color: ${T.yellow} !important;
  text-shadow: ${WOOD_SHADOW} !important;
}

/* Loot Banner */
${G} .lootbanner {
  background: ${PAGE} !important;
  border: 2px solid ${T.woodMid} !important;
  border-right: 5px solid var(--rar, ${T.red}) !important;
  box-shadow: 0 0 0 1px ${T.outline}, 3px 4px 10px rgba(0,0,0,0.5) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
}
${G}[data-grim-pages="scroll"] .lootbanner {
  background: ${SCROLL} !important;
}
${G} .lootbanner .lb-icon {
  background: rgba(58, 36, 20, 0.22) !important;
  border-color: var(--rar, ${T.woodMid}) !important;
}
${G} .lootbanner .lb-name {
  color: ${T.ink} !important;
  text-shadow: none !important;
  line-height: 1.2 !important;
}
${G} .lootbanner .lb-kicker,
${G}[data-grim-grid="on"] .lootbanner .lb-kicker {
  color: ${T.red} !important;
  text-shadow: none !important;
  font-size: 11px !important;
  line-height: 1.2 !important;
}
${G} .lootbanner .lb-sub,
${G}[data-grim-grid="on"] .lootbanner .lb-sub {
  color: ${T.inkSoft} !important;
  text-shadow: none !important;
  font-size: 11px !important;
  line-height: 1.2 !important;
}
${G} .lootbanner .lb-codex,
${G}[data-grim-grid="on"] .lootbanner .lb-codex {
  background: ${WOOD_DARK} !important;
  border: 1px solid ${T.goldLeaf} !important;
  color: ${T.yellow} !important;
  text-shadow: ${WOOD_SHADOW} !important;
  font-size: 10px !important;
  line-height: 1.2 !important;
}

/* 9. Tab Dial hover/focus caption pill */
${G} .px-dial .px-arm[data-grim-icon][data-dial-label]:is(:hover, :focus-visible, .pad-focus, .on)::after,
${G}[data-grim-grid="on"] .px-dial .px-arm[data-grim-icon][data-dial-label]:is(:hover, :focus-visible, .pad-focus, .on)::after {
  content: attr(data-dial-label);
  position: absolute;
  left: 50%;
  top: calc(100% + 4px);
  transform: translateX(-50%);
  padding: 2px 8px;
  background: ${WOOD_DARK};
  border: 1px solid ${T.goldLeaf};
  box-shadow: 0 0 0 1px ${T.outline}, 1px 2px 4px rgba(0,0,0,0.65);
  color: ${T.yellow};
  font-size: 13px !important;
  line-height: 1.15 !important;
  white-space: nowrap;
  text-shadow: ${WOOD_SHADOW};
  pointer-events: none;
  z-index: 5;
}
`;
}
