// GRIM-PARITY (Wave 2): Extra core window role selectors and parity CSS appended by src/ui/grimoireDress.js.
// Leaf module imported only by grimoireDress.js (+0 to main.js static boot graph / BOOT2).

export const GRIM_CORE_EXTRA_ROLES = Object.freeze({
  window: [
    'dialog.ctl-prompt',
    '.dth-shell .dth-log-win',
  ],
  panel: [
    '.dth-shell .dth-card',
    '.hmapoleg',
    '#enhanced-book-study-bar',
    '.svtile',
    '.lvl-opt',
    '.stc-opt',
    '.stc-detail',
  ],
  button: [
    '.px-qrail .packsearch-clear',
    '.port-search-clear',
    '.dth-log-btn',
    '.dth-log-close',
    '.stc-pick',
  ],
  chip: [],
  input: [
    '.storesearch',
    '.storecat',
    '.storerarity',
    '.storemat',
    'select.act.sortmode',
    '.goldfield input',
    'select.act.langsel',
    '.look-fontname',
    '.field input',
    '.hours-field',
    'textarea.classio-text',
    '.port-spinfield',
    '.ptrade-shell .goldbox input',
  ],
  tabs: [],
  well: [],
  header: [
    '.dth-log-head',
  ],
});

export const grimoireCoreParityCss = ({ G, T, px, pxs, pk, v, SB }) => {
  const PAGE = `${v('page')} 0 0 / 355px auto repeat, ${T.page}`;
  const CREAM = `${v('cream')} 0 0 / 355px auto repeat, ${T.cream}`;
  const SCROLL = `${v('scroll')} 0 0 / 355px auto repeat, ${T.scroll}`;
  const WOOD = `${v('wood')} 0 0 / 256px auto repeat, ${T.wood}`;
  const BORDER_WOOD = `2px solid; border-color: ${T.woodLit} ${T.outline} ${T.outline} ${T.woodMid}`;
  const BORDER_PAGE = `2px solid rgba(60,34,14,0.55)`;

  return `
/* ── INVENTORY (pack) PARITY ─────────────────────────────────────────────── */
@media (min-width: 1000px) {
  ${G} .pack-shell .pack {
    grid-template-columns: 132px minmax(0, 1fr) minmax(230px, 290px);
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    grid-template-areas:
      "tabs tabs tabs"
      "shelf doll filter"
      "shelf doll list"
      "shelf doll foot";
  }
  ${G} .pack-shell .pack-dock > .storefilter.packfilter {
    grid-area: filter;
    margin: 0;
    padding: 4px 6px;
    background: rgba(14,8,3,0.52);
    border: 2px solid;
    border-color: ${T.outline} ${T.woodLit} ${T.woodLit} ${T.woodMid};
    box-sizing: border-box;
    min-width: 0;
  }
  ${G} .pack-shell .pack-dock > .stashfoot {
    grid-area: foot;
    margin: 0;
    display: flex;
    justify-content: center;
    padding: 2px 0;
  }
}
@media (min-width: 1000px) and (max-width: 1180px) {
  ${G} .pack-shell .packcats { overflow-x: auto; }
  ${G} .pack-shell .pack-dock .packcats .packtabs,
  ${G} .pack-shell .packtabs {
    grid-template-columns: repeat(9, minmax(68px, 1fr));
    gap: 3px;
  }
  ${G} .pack-shell .pack-dock .packtab {
    padding: 2px 4px;
    font-size: 12px;
    white-space: nowrap;
  }
}
${G} .pack-shell .pack-dock.dragover .packlists,
${G} .pack-shell.dragover .packlists {
  outline: 2px solid ${T.goldLeaf};
  outline-offset: -2px;
  box-shadow: inset 0 0 0 2px ${T.redHi}, 0 0 12px rgba(216,176,74,0.45);
}
${G} .pack-shell .equipped .wornrow {
  overflow: visible;
}
${G} .pack-shell .equipped .wornrow .worntext {
  min-width: 0;
  max-width: 100%;
  overflow: visible;
}
${G} .pack-shell .equipped .wornrow .wornname {
  white-space: normal !important;
  overflow: visible;
  text-overflow: clip;
  overflow-wrap: anywhere;
  line-height: 1.15;
}

/* ── SPELLBOOK PACK (SPBK00I0) & BOOK PARITY ─────────────────────────────── */
${SB} {
  display: flex !important;
  align-items: center;
  justify-content: center;
  padding: 8px;
  box-sizing: border-box;
  overflow: hidden;
}
${SB} > .px-win {
  max-width: min(100vw - 16px, ${pk(777)}) !important;
  max-height: min(100dvh - 56px, ${pk(492)}) !important;
  transform-origin: center center;
}
@media (max-width: 1050px), (max-height: 760px) {
  ${SB} > .px-win {
    transform: scale(0.86);
  }
}
@media (max-width: 860px), (max-height: 640px) {
  ${SB} > .px-win {
    transform: scale(0.72);
  }
}
${SB} .px-qdetail > .sb-acts {
  width: ${pk(622)} !important;
  min-height: ${pk(36)};
  height: auto !important;
  max-height: ${pk(52)};
  flex-wrap: wrap !important;
  align-content: center;
  gap: ${pk(2)} ${pk(4)} !important;
  padding-right: ${pk(6)} !important;
  box-sizing: border-box;
  overflow: visible;
}
${SB} .px-qdetail > .sb-acts .act {
  font-size: 14px !important;
  line-height: 18px !important;
  padding: 0 ${pk(4)} !important;
}
${SB} .px-qdetail > .sb-acts .act:nth-child(4) {
  margin-left: 0 !important;
}
${SB} .px-qdetail > .px-qmeta {
  left: ${pk(426)} !important;
  top: ${pk(32)} !important;
  width: ${pk(108)} !important;
  height: ${pk(66)} !important;
  flex-direction: column;
  padding: ${pk(2)} ${pk(4)};
  box-sizing: border-box;
  overflow: hidden;
}
${SB} .px-qmeta .px-qtimer {
  font-size: 13px !important;
  line-height: 14px !important;
  white-space: normal !important;
  overflow-wrap: break-word;
  text-align: center;
}
${SB} .px-qdetail > .sb-effects {
  display: flex !important;
  flex-direction: column !important;
  gap: ${pk(4)} !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
  padding-right: ${pk(4)};
  box-sizing: border-box;
}
${SB} .sb-effects .sb-effect {
  flex: 0 0 auto;
  overflow: visible !important;
}
${SB} .px-qdetail > .sb-search-empty-detail,
${SB} > .px-win > .px-body > .px-note {
  position: absolute !important;
  left: ${pk(430)} !important;
  top: ${pk(124)} !important;
  width: ${pk(312)} !important;
  margin: 0 !important;
  padding: ${pk(10)} ${pk(12)};
  box-sizing: border-box;
  color: ${T.inkSoft} !important;
  text-align: center;
  background: transparent;
}
${SB} .px-qdetail > .sb-rename,
${SB} .px-qdetail > .sheet-notice {
  z-index: 6;
  background: ${CREAM} !important;
  color: ${T.ink} !important;
  border: ${BORDER_PAGE} !important;
  box-shadow: 0 4px 12px rgba(0,0,0,0.45) !important;
  padding: ${pk(6)} ${pk(8)} !important;
  box-sizing: border-box;
}
${SB} .px-qdetail > .sheet-notice {
  top: ${pk(340)} !important;
}
${SB} .px-qdetail > .sb-rename {
  top: ${pk(386)} !important;
}
${G}[data-grim-spellbook="book"] .sb-shell .sb-search,
${G}:not([data-grim-spellbook="pack"]) .sb-shell .sb-search {
  background: ${CREAM} !important;
  border-bottom: 1px solid rgba(60,34,14,0.35) !important;
  position: sticky;
  top: 0;
  z-index: 3;
}
${G}[data-grim-pages="scroll"][data-grim-spellbook="book"] .sb-shell .sb-search,
${G}[data-grim-pages="scroll"]:not([data-grim-spellbook="pack"]) .sb-shell .sb-search {
  background: ${SCROLL} !important;
}

/* ── REST (5-BUTTON GRID INCL. SHORT REST 2H) ────────────────────────────── */
${G} .rest-shell .acts.selection-acts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
${G} .rest-shell .acts.selection-acts > .act {
  font-size: clamp(14px, 1.3vw, 18px) !important;
  line-height: 1.2 !important;
  white-space: normal;
  text-align: center;
  padding: 8px 10px !important;
}
${G} .rest-shell .acts.selection-acts > .act:last-child:nth-child(5) {
  grid-column: 1 / -1;
  justify-self: center;
  min-width: 50%;
  color: ${T.yellow} !important;
  background: ${T.red} !important;
  border-color: ${T.goldLeaf} ${T.redDeep} ${T.redDeep} ${T.redHi} !important;
}

/* ── CONTROLS PROMPT ─────────────────────────────────────────────────────── */
${G} dialog.ctl-prompt {
  background: ${CREAM} !important;
  color: ${T.ink} !important;
  border: 2px solid ${T.woodMid} !important;
  box-shadow: 0 0 0 2px ${T.outline}, 0 10px 28px rgba(0,0,0,0.65) !important;
  text-shadow: none !important;
}
${G} dialog.ctl-prompt::backdrop {
  background: rgba(14,8,3,0.62);
}

/* ── ALCHEMY & SPELLMAKER ────────────────────────────────────────────────── */
${G} .port-btn.port-chip {
  background: rgba(239,220,174,0.88) !important;
  color: ${T.ink} !important;
  border: 1px solid rgba(60,34,14,0.55) !important;
  box-shadow: inset 0 1px 0 rgba(255,250,235,0.6) !important;
  text-shadow: none !important;
  padding: 3px 8px !important;
  margin: 2px !important;
}
${G} .port-btn.port-chip:hover,
${G} .port-btn.port-chip:focus-visible {
  background: ${T.page} !important;
  color: ${T.red} !important;
  border-color: ${T.red} !important;
}
${G} .port-search-clear {
  background: rgba(239,220,174,0.8) !important;
  color: ${T.ink} !important;
  border: 1px solid rgba(60,34,14,0.5) !important;
  text-shadow: none !important;
}
${G} .port-search-clear:hover,
${G} .port-search-clear:focus-visible {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border-color: ${T.redDeep} !important;
}

/* ── EMBEDDED LEVELUP (Pause > Growth) ───────────────────────────────────── */
@media (min-width: 1000px) and (min-height: 620px) {
  ${G} .lv-sky.lv-embed {
    position: relative !important;
    inset: auto !important;
    width: 100% !important;
    height: auto !important;
    min-height: 0 !important;
    display: flex !important;
    flex-direction: column !important;
    gap: 12px !important;
    padding: 12px 14px !important;
    background: ${PAGE} !important;
    border: ${BORDER_PAGE} !important;
    box-sizing: border-box !important;
    overflow: visible !important;
  }
  ${G} .lv-sky.lv-embed::before,
  ${G} .lv-sky.lv-embed::after {
    display: none !important;
    content: none !important;
  }
  ${G} .lv-sky.lv-embed .lv-stage,
  ${G} .lv-sky.lv-embed .lv-ribbonwrap,
  ${G} .lv-sky.lv-embed .lv-plate,
  ${G} .lv-sky.lv-embed .lv-choice,
  ${G} .lv-sky.lv-embed .lv-foot {
    position: static !important;
    grid-column: auto !important;
    grid-row: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    background: none !important;
    filter: none !important;
  }
  ${G} .lv-sky.lv-embed .lv-ribbonwrap {
    container-type: normal !important;
  }
}

/* ── DEATH SCREEN (.dth* + .dth-log-win) ─────────────────────────────────── */
${G} .dth .dth-band {
  background: linear-gradient(90deg, transparent, rgba(28,17,8,0.92) 16%, rgba(42,24,12,0.96) 50%, rgba(28,17,8,0.92) 84%, transparent) !important;
}
${G} .dth .dth-title {
  color: ${T.redHi} !important;
  text-shadow: 2px 2px 0 ${T.outline}, 0 0 18px rgba(142,26,16,0.6) !important;
}
${G} .dth .dth-line,
${G} .dth .dth-count,
${G} .dth .dth-wild-line {
  color: ${T.cream} !important;
  text-shadow: 1px 1px 0 ${T.outline} !important;
}
${G} .dth .dth-key {
  background: ${WOOD} !important;
  border: ${BORDER_WOOD} !important;
  color: ${T.cream} !important;
}
${G} .dth .dth-cap {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border: 1px solid ${T.goldLeaf} !important;
}
${G} .dth .dth-log-btn {
  background: ${WOOD} !important;
  color: ${T.cream} !important;
  border: ${BORDER_WOOD} !important;
  box-shadow: 0 2px 6px rgba(0,0,0,0.55) !important;
}
${G} .dth .dth-log-btn:hover {
  color: ${T.yellow} !important;
  border-color: ${T.goldLeaf} !important;
}
${G} .dth-shell .dth-card,
${G} .dth-shell .dth-log-win {
  background: ${PAGE} !important;
  color: ${T.ink} !important;
  border: ${BORDER_WOOD} !important;
  box-shadow: 0 0 0 2px ${T.outline}, 0 12px 32px rgba(0,0,0,0.7) !important;
  text-shadow: none !important;
}
${G} .dth-shell .dth-log-head {
  background: ${WOOD} !important;
  color: ${T.goldLeaf} !important;
  border-bottom: 2px solid ${T.outline} !important;
}
${G} .dth-shell .dth-log-close {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border: 1px solid ${T.goldLeaf} !important;
}

/* ── SKILL BOOKS, HELD MAP & SAVE TILE ───────────────────────────────────── */
${G} #enhanced-book-study-bar,
${G} #enhanced-book-study-bar.book-study-bar {
  background: ${WOOD} !important;
  color: ${T.cream} !important;
  border: ${BORDER_WOOD} !important;
  box-shadow: 0 0 0 2px ${T.outline}, 0 6px 22px rgba(0,0,0,0.6) !important;
  text-shadow: 1px 1px 0 ${T.outline} !important;
}
${G} #enhanced-book-study-bar button {
  background: ${T.red} !important;
  border: 1px solid ${T.goldLeaf} !important;
  color: ${T.yellow} !important;
}
${G} .hmapoleg {
  background: ${PAGE} !important;
  color: ${T.ink} !important;
  border: ${BORDER_PAGE} !important;
  box-shadow: 0 2px 8px rgba(0,0,0,0.45) !important;
  text-shadow: none !important;
}
${G} .svtile {
  background: ${PAGE} !important;
  color: ${T.ink} !important;
  border: ${BORDER_PAGE} !important;
  box-shadow: 0 2px 6px rgba(0,0,0,0.35) !important;
  text-shadow: none !important;
}
${G} .svtile .svface {
  border-color: ${T.woodMid} !important;
  background: ${T.woodDark} !important;
}

/* ── CONTRAST & POLISH ───────────────────────────────────────────────────── */
${G} .dlg-win .dlg-btn {
  color: ${T.ink} !important;
  background: ${CREAM} !important;
  border: 2px solid ${T.woodMid} !important;
  text-shadow: none !important;
}
${G} .dlg-win .dlg-btn:hover,
${G} .dlg-win .dlg-btn:focus-visible {
  color: ${T.red} !important;
  border-color: ${T.red} !important;
}
${G} .dlg-win .dlg-btn.primary {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border-color: ${T.goldLeaf} ${T.redDeep} ${T.redDeep} ${T.redHi} !important;
  text-shadow: 1px 1px 0 ${T.outline} !important;
}
${G} .lvl-opt,
${G} .stc-opt,
${G} .stc-detail {
  background: ${PAGE} !important;
  color: ${T.ink} !important;
  border: ${BORDER_PAGE} !important;
  text-shadow: none !important;
}
${G} .lvl-opt.is-on,
${G} .stc-opt.is-on {
  background: ${CREAM} !important;
  border-color: ${T.red} !important;
  box-shadow: inset 0 0 0 1px ${T.red} !important;
  color: ${T.red} !important;
}
${G} .stc-pick {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border: 1px solid ${T.goldLeaf} !important;
}
${G} .wplaque-all {
  color: #1f4f9e !important;
  font-weight: 600;
}
${G} .wplaque.tone-private {
  border-color: #6b3b8c !important;
  box-shadow: inset 0 0 0 1px rgba(107,59,140,0.45) !important;
}
${G} .talk-entry.q,
${G} .talk-entry.q * {
  color: #142a66 !important;
  text-shadow: none !important;
}
${G} .talk-entry.a,
${G} .talk-entry.a * {
  color: #3f2400 !important;
  text-shadow: none !important;
}
${G}[data-grim-pages="scroll"] .talk-entry.q,
${G}[data-grim-pages="scroll"] .talk-entry.q * {
  color: #102459 !important;
  text-shadow: none !important;
}
${G}[data-grim-pages="scroll"] .talk-entry.a,
${G}[data-grim-pages="scroll"] .talk-entry.a * {
  color: #361e00 !important;
  text-shadow: none !important;
}
${G}:not([data-grim-backdrop="map"]) .px-home:not(.px-over):not(.lv-sky):not(.px-title) .px-menu .door-sub,
${G}:not([data-grim-backdrop="map"]) .px-home:not(.px-over):not(.lv-sky):not(.px-title) .px-menu .px-pagenote {
  color: ${T.ink} !important;
  text-shadow: none !important;
  opacity: 0.92;
}
${G} .ft-tile-dep {
  color: ${T.inkSoft} !important;
  border-color: rgba(60,34,14,0.35) !important;
  background: rgba(179,131,74,0.16) !important;
  text-shadow: none !important;
}
${G} .opt-search-stored {
  background: rgba(179,131,74,0.18) !important;
  border: 1px solid rgba(60,34,14,0.45) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
}
${G} .opt-search-stored-head {
  color: ${T.red} !important;
  border-bottom: 1px solid rgba(60,34,14,0.3) !important;
  text-shadow: none !important;
}

/* ── INLINE-STYLE REPLACEMENT CLASSES (GRIMOIRE OVERRIDES) ────────────────── */
${G} .perk-desc-text {
  color: ${T.inkSoft} !important;
  text-shadow: none !important;
}
${G} .perk-desc-text.is-unlocked {
  color: ${T.ink} !important;
}
${G} .look-offline-title {
  color: ${T.red} !important;
  text-shadow: none !important;
}
${G} .qrail-util-btn {
  color: ${T.ink} !important;
  text-shadow: none !important;
}
${G} .chargen-race-div {
  border-top-color: rgba(60,34,14,0.35) !important;
}
${G} .statcard-race-note {
  color: ${T.inkSoft} !important;
  text-shadow: none !important;
}

/* ── SELECT DROPDOWNS (Language, Sort, etc.) ──────────────────────────────── */
${G} select.act,
${G} select.act.langsel,
${G} select.act.sortmode,
${G} .px-setwrap select {
  background: #efe1be !important;
  color: ${T.ink} !important;
  border: 2px solid ${T.woodMid} !important;
  box-shadow: inset 1px 1px 0 rgba(255,245,220,0.6), 0 1px 2px rgba(0,0,0,0.35) !important;
  text-shadow: none !important;
  border-radius: 0 !important;
}
${G} select.act option,
${G} .px-setwrap select option {
  background: #efe1be;
  color: ${T.ink};
}
`;
};
