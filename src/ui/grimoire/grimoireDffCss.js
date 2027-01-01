// GRIM-PARITY (Wave 2): Extra DFF feature role selectors and parity CSS appended by src/ui/grimoireDress.js.
// Leaf module imported only by grimoireDress.js (+0 to main.js static boot graph / BOOT2).

export const GRIM_DFF_EXTRA_ROLES = Object.freeze({
  window: ['.apo-picker-modal', '#enhanced-inspect .ins-win', '.dpw-root .dpw-box'],
  panel: [
    '.apo-pane .apo-card',
    '.apo-pane .apo-box',
    '.lich-pane .lich-card',
    '.lich-pane .lich-box',
    '.lich-pane .lich-stat-cell',
    '.lich-pane .lich-reagent-card',
    '.glog-pane .glog-detail',
    '.notice-panel',
    '.dfdecor-access',
    '.dfdecor-tip',
    '.dfchat-suggest',
    '.shot-tile',
    '.prof-craft',
    '.dfyard-card',
    '.skinpanel',
    '.skintile',
    '.way-oath-bar',
    '.way-card',
    '.way-detail',
    '.way-boon-card',
    '.way-bucket-card',
  ],
  button: [
    '.apo-btn',
    '.apo-picker-close',
    '.lich-btn',
    '.glog-chip',
    '.glog-act',
    '.bst-open-btn',
    '.ins-close',
    '.dpw-list button',
    '.dpw-acts button',
    '.repl-item',
    '.repl-slot',
    '.skinmodebtn',
    '.hld-step',
    '.way-btn',
  ],
  chip: [
    '.apo-badge',
    '.apo-pill',
    '.lich-badge',
    '.lich-pill',
    '.glog-dchip',
    '.bst-badge',
    '.px-sys .rvn-chip',
    '.hld-flag',
    '.way-badge',
    '.way-pill',
  ],
  input: [
    '.apo-input',
    '.apo-select',
    '.glog-search',
    '.bst-search',
    '.bst-select',
    '.tut-pane .tut-search',
    '.notice-input',
    '.notice-textarea',
    '.notice-select',
    '.repl-filter',
    '.repl-number',
    '.repl-metal-select',
    '.dfyard-name input',
    'select.dfyard-post',
    '.prof-search',
    '.prof-sort',
    '.prof-qty',
    '.prof-master-pick',
    '.px-sys .hld-field',
    '.dfchat-search',
    '.mod-setting-select',
    '.way-select',
  ],
  tabs: ['.notice-tab', '.repl-tab', '.dfyard-tab'],
  well: ['.sock-well', '.sock-pick'],
  header: ['.ins-win .ins-top', '.skinhead'],
});

export const grimoireDffParityCss = ({ G, T, px, pxs, pk, v, SB, INK_MARK, WOOD_MARK, bookPage, BG, BO }) => `
/* ── GRIM-PARITY (Wave 2): DFF Panes, Modals, Overlays & Inline-Rarity Ink ── */

/* 1. Opaque Apotheosis Modals */
${G} .apo-picker-backdrop { background: rgba(14, 9, 5, 0.72) !important; }
${G} .apo-picker-modal {
  background: ${T.page} !important;
  color: ${T.ink} !important;
  border: ${px(2)} solid ${T.woodDark} !important;
  box-shadow: inset 0 0 0 ${px(2)} ${T.tan}, 0 ${px(12)} ${px(32)} rgba(0, 0, 0, 0.78) !important;
  border-radius: 0 !important;
}
${G} .apo-picker-head { border-bottom: ${px(1)} solid rgba(92, 56, 24, 0.45) !important; }
${G} .apo-picker-title { color: ${T.red} !important; text-shadow: none !important; }
${G} .apo-picker-sub { color: ${T.inkSoft} !important; text-shadow: none !important; }
${G} .apo-picker-foot { border-top: ${px(1)} solid rgba(92, 56, 24, 0.45) !important; }
${G} .apo-picker-modal .apo-art-card {
  background: rgba(92, 56, 24, 0.08) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
  color: ${T.ink} !important;
}
${G} .apo-picker-modal .apo-art-card.sel {
  background: rgba(142, 26, 16, 0.14) !important;
  border-color: ${T.red} !important;
  color: ${T.ink} !important;
}
${G} .apo-picker-modal .apo-art-meta { color: ${T.inkSoft} !important; }

/* 2. All 5 Wrapped DFF Pause Tabs: Clean Two-Page Book Layout */
${G} :is(.apo-pane, .lich-pane, .glog-pane) {
  display: flex; flex-direction: column; flex: 1; height: 100%; min-height: 0; overflow: hidden;
}
${G} :is(.apo-pane, .lich-pane, .glog-pane) > .px-journal {
  flex: 1; height: 100%; min-height: 0; overflow: hidden; gap: 0 !important;
}
${G} :is(.apo-pane, .lich-pane, .glog-pane) .px-qrail {
  min-height: 0; overflow-y: auto; padding-right: ${px(6)};
}
${G} :is(.apo-main-col, .lich-main-col, .glog-main-col) {
  flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden;
  ${bookPage('right')}
  padding: ${px(2)} calc(${px(2)} + ${px(BG - BO)}) ${px(1)} ${px(2)} !important;
  box-shadow: none;
}
${G} :is(.apo-pane, .lich-pane) .px-qdetail {
  flex: 1 1 0; min-height: 0; overflow-y: auto; padding-right: ${px(6)};
  background: none !important; border: 0 !important; border-image: none !important; box-shadow: none !important;
}
${G} .glog-pane .glog-row {
  background: rgba(92, 56, 24, 0.05) !important;
  border: 0 !important;
  border-bottom: 1px solid rgba(92, 56, 24, 0.25) !important;
  color: ${T.ink} !important;
  box-shadow: none !important;
  border-radius: 0 !important;
}
${G} .glog-pane .glog-row:hover {
  background: rgba(142, 26, 16, 0.09) !important;
}
${G} .glog-pane .glog-sticky-head,
${G} .glog-pane .glog-sticky-head :is(button, span, div, label),
${G} .glog-pane .glog-date-hdr {
  color: ${T.ink} !important;
  text-shadow: none !important;
}
${G} .glog-pane .glog-sticky-head button.on {
  color: ${T.red} !important;
}
${G} .apo-pane .apo-aurbis-log {
  background: rgba(92, 56, 24, 0.08) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
  color: ${T.ink} !important;
  font-family: inherit !important;
  font-size: 16px !important;
  line-height: 1.35 !important;
}
${G} .apo-pane .apo-note-sm { font-size: 16px !important; line-height: 1.25 !important; }
${G} .apo-pane .apo-hero-title { color: ${T.red} !important; text-shadow: none !important; }
${G} .apo-pane .apo-qrail-group-hdr, ${G} .glog-pane .glog-rail-hdr {
  color: ${T.red} !important; border-bottom-color: rgba(92, 56, 24, 0.35) !important;
}

/* 3. Bestiary & Unit Inspect (F6): Solid Brown Rules, Breathable Grids, Red Ink Highlights */
${G} .bst-pane {
  display: flex !important; flex-direction: row !important;
  flex: 1; height: 100%; min-height: 0; overflow: hidden; gap: 0 !important;
  filter: drop-shadow(${px(1)} ${px(2)} 0 rgba(0,0,0,0.5)) drop-shadow(0 4px 10px rgba(0,0,0,0.35));
}
@media (max-width: 720px) {
  ${G} .bst-pane { flex-direction: column !important; }
  ${G} .bst-pane > .bst-rail { width: auto !important; max-width: none !important; height: auto !important; max-height: 36% !important; }
}
${G} .bst-pane > .bst-rail {
  ${bookPage('left')}
  flex: 0 0 auto; width: 31%; min-width: min(${px(84)}, 44%); max-width: 44%;
  display: flex; flex-direction: column; min-height: 0; height: 100%; overflow: hidden; box-shadow: none;
  padding: ${px(3)} ${px(2)} ${px(1)} ${px(2)} !important; border-right-width: ${px(BG - 7)};
}
${G} .bst-pane > .bst-detail {
  ${bookPage('right')}
  flex: 1 1 0; min-width: 0; min-height: 0; height: 100%; overflow-y: auto; overflow-x: hidden; box-shadow: none;
  padding: ${px(3)} calc(${px(2)} + ${px(BG - BO)}) ${px(1)} ${px(2)} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) :is(.bst-summary, .bst-title, .bst-subhead, .bst-sec-head, .bst-attr-v, .bst-row.on, .bst-row-tier, .bst-locked-req, .bst-fx-dur, .ins-hdr) {
  color: ${T.red} !important;
  text-shadow: none !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-row {
  background: rgba(92, 56, 24, 0.06) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.3) !important;
  color: ${T.ink} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-row.on {
  background: rgba(142, 26, 16, 0.12) !important;
  border-color: ${T.red} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-locked {
  border-style: solid !important;
  border-color: rgba(92, 56, 24, 0.45) !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-kv {
  border-bottom: ${px(1)} solid rgba(92, 56, 24, 0.28) !important;
}
${G} :is(.bst-pane, #enhanced-inspect) :is(.bst-empty, .bst-unknown-card) {
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
  color: ${T.inkSoft} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-attr-grid {
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)) !important;
  gap: ${px(6)} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-tol-grid {
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)) !important;
  gap: ${px(6)} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) :is(.bst-attr, .bst-tol) {
  background: rgba(92, 56, 24, 0.08) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.35) !important;
  padding: ${px(4)} ${px(8)} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) :is(.bst-k, .bst-attr-k, .bst-muted, .bst-fx-desc, .bst-trait-row) {
  color: ${T.inkSoft} !important;
}
${G} :is(.bst-pane, #enhanced-inspect) .bst-v { color: ${T.ink} !important; }
${G} #enhanced-inspect .ins-hdr { color: ${T.yellow} !important; }
${G} #enhanced-inspect .ins-win { border-radius: 0 !important; }

/* 4. Game Log: Avoid 16px Crowding */
${G} .glog-pane .glog-enc-btn {
  min-height: ${px(50)} !important;
  padding: ${px(6)} ${px(8)} !important;
  gap: ${px(4)} !important;
}
${G} .glog-pane .glog-enc-top { line-height: 1.25 !important; }
${G} .glog-pane .glog-enc-sub { line-height: 1.25 !important; color: ${T.inkSoft} !important; }
${G} .glog-pane .glog-row.tone-player-crit .glog-dmg { color: ${T.red} !important; }
${G} .glog-pane .glog-prob-mark { background: ${T.red} !important; }

/* 5. Tutorials: Book Layout & Emphasized Title Rows */
${G} .tut-pane { flex: 1; height: 100%; min-height: 0; }
${G} .tut-pane .tut-journal { height: 100%; min-height: 0; gap: 0 !important; }
${G} .tut-pane .tut-rail { min-height: 0; overflow: hidden; padding-right: ${px(6)}; border-right: ${px(1)} solid rgba(92, 56, 24, 0.35); }
${G} .tut-pane .tut-list { flex: 1; min-height: 0; overflow-y: auto; }
${G} .tut-pane .tut-detail { min-height: 0; overflow-y: auto; padding-left: ${px(6)}; }
${G} .tut-pane .notice-row.tut-title {
  color: ${T.red} !important;
  font-weight: 700 !important;
  letter-spacing: 0.04em !important;
  text-shadow: none !important;
  border-bottom: ${px(1)} solid rgba(92, 56, 24, 0.35) !important;
  padding-bottom: ${px(4)} !important;
  margin-bottom: ${px(4)} !important;
}

/* 6. Replacements Pane: Dark Preview Wells + Parchment vs Desk Context */
${G} .repl-pic, ${G} .repl-preview {
  background: #0b0c10 !important;
  border: ${px(1)} solid ${T.woodDark} !important;
}
${G} ${INK_MARK} .repl-caption, ${G} ${INK_MARK} .repl-file, ${G} ${INK_MARK} .repl-file-name { color: ${T.inkSoft} !important; }
${G} ${INK_MARK} .repl-label { color: ${T.ink} !important; }
${G} [data-grim-desk] .repl-caption, ${G} [data-grim-desk] .repl-file, ${G} [data-grim-desk] .repl-file-name { color: ${T.cream} !important; }
${G} [data-grim-desk] .repl-label { color: ${T.yellow} !important; }

/* 7. Gem Sockets & Event Board: High-Contrast Dark Ink on Parchment (>= 4.5:1) */
${G} ${INK_MARK} .sock-well[data-gem-grade="chipped"], ${G} ${INK_MARK} .sock-pick[data-gem-grade="chipped"] { --gem-ring: #4e463a; border-color: #4e463a !important; }
${G} ${INK_MARK} .sock-well[data-gem-grade="flawed"], ${G} ${INK_MARK} .sock-pick[data-gem-grade="flawed"] { --gem-ring: #5a4630; border-color: #5a4630 !important; }
${G} ${INK_MARK} .sock-well[data-gem-grade="plain"], ${G} ${INK_MARK} .sock-pick[data-gem-grade="plain"] { --gem-ring: #3b2a1a; border-color: #3b2a1a !important; }
${G} ${INK_MARK} .sock-well[data-gem-grade="flawless"], ${G} ${INK_MARK} .sock-pick[data-gem-grade="flawless"] { --gem-ring: #0e5872; border-color: #0e5872 !important; }
${G} ${INK_MARK} .sock-well[data-gem-grade="perfect"], ${G} ${INK_MARK} .sock-pick[data-gem-grade="perfect"] { --gem-ring: #7a4c00; border-color: #7a4c00 !important; }
${G} ${INK_MARK} .sock-pick { color: ${T.ink} !important; }

${G} ${INK_MARK} .evboard .ev-gate { --ev-kind: #8e1a10; }
${G} ${INK_MARK} .evboard .ev-serpent { --ev-kind: #1f4f7a; }
${G} ${INK_MARK} .evboard .ev-super { --ev-kind: #5e2a96; }
${G} ${INK_MARK} .evboard .ev-star { --ev-kind: #4b2478; }
${G} ${INK_MARK} .evboard .ev-raid { --ev-kind: #7a4a00; }
${G} ${INK_MARK} .evboard .ev-festival { --ev-kind: #27591d; }
${G} ${INK_MARK} .evboard .ev-season { --ev-kind: #6b4300; }

/* 8. Decor Panel: Preserve Active Highlight */
${G} .dfdecor-mark.dfdecor-btn[aria-pressed="true"] {
  background: ${T.red} !important;
  color: ${T.yellow} !important;
  border-color: ${T.yellowDeep} !important;
  text-shadow: 1px 1px 0 ${T.outline} !important;
}

/* 9. Mod Manager: Sharp Grimoire Borders, Tags, Dep Error & Custom Panel Contract */
${G} :is(.mod-card, .mod-tag, .mod-settings-box, .mod-setting-select, .mod-custom-panel) {
  border-radius: 0 !important;
}
${G} .mod-tag.tag-shared-assets {
  background: rgba(92, 56, 24, 0.14) !important;
  border: ${px(1)} solid #5b3b1f !important;
  color: ${T.ink} !important;
}
${G} .mod-dep-error {
  color: ${T.red} !important;
  background: rgba(142, 26, 16, 0.1) !important;
  border: ${px(1)} solid ${T.red} !important;
  padding: ${px(4)} ${px(8)} !important;
}
${G} .px-sys .mod-custom-panel, ${G} .mod-custom-panel {
  background: rgba(92, 56, 24, 0.08) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
}

/* 10. Growth / Spec Guide / Family Tree / Mode Wheel / Notice Heraldry */
${G} .px-sys .gr-swap select.act {
  border: ${px(1)} solid ${T.woodDark} !important;
  background: ${T.wood} !important;
  color: ${T.cream} !important;
  border-radius: 0 !important;
  padding: ${px(4)} ${px(8)} !important;
}
${G} .px-sys .gr-perks-list { gap: ${px(8)} !important; }
${G} .px-sys .gr-perk-card.on {
  border: ${px(1)} solid ${T.red} !important;
  background: rgba(142, 26, 16, 0.1) !important;
}
${G} .px-sys .fam-node {
  height: auto !important;
  min-height: ${px(88)} !important;
  padding-bottom: ${px(6)} !important;
}
${G} .px-sys .fam-node .fam-nname { line-height: 1.2 !important; }
${G} .px-sys .fam-node.on { outline: ${px(2)} solid ${T.red} !important; }
${G} .px-sys .fam-node:focus-visible { outline: ${px(2)} solid ${T.redHi} !important; }
${G} .notice-heraldry-label { color: ${T.ink} !important; }
${G} .mode-wheel {
  background: radial-gradient(circle, rgba(28, 17, 8, 0.2) 0 22%, rgba(28, 17, 8, 0.92) 23% 100%) !important;
  border: ${px(2)} solid ${T.goldLeaf} !important;
  box-shadow: 0 0 ${px(20)} rgba(0, 0, 0, 0.65), inset 0 0 0 ${px(1)} ${T.woodDark} !important;
  color: ${T.cream} !important;
}
${G} .mode-wheel > div { color: ${T.cream} !important; border-radius: 0 !important; }

/* 11. Inline-Rarity Ink on Parchment (offlineMarketTab, companionRoster, bountyWindow, chatItemLink) */
${G} ${INK_MARK} [data-grim-rarity="magic"] { color: #1f4f9e !important; }
${G} ${INK_MARK} [data-grim-rarity="rare"] { color: #5c4600 !important; }
${G} ${INK_MARK} [data-grim-rarity="legendary"] { color: #9a4210 !important; }
${G} ${INK_MARK} [data-grim-rarity="aetheric"] { color: #1d6a86 !important; }
${G} ${INK_MARK} [data-grim-rarity="artifact"] { color: #5e2a96 !important; }
${G} ${INK_MARK} [data-grim-rarity="gilded"] { color: #a3122e !important; }
${G} .grim-rarity-ink { text-shadow: none !important; }

/* 12. Framed Deck Plan Window */
${G} .dpw-root .dpw-box { border-radius: 0 !important; }

/* 13. Ways of Tamriel (Pause -> Growth -> Ways): Parchment & Ink Parity */
${G} .way-oath-bar,
${G} .way-detail,
${G} .way-card,
${G} .way-boon-card,
${G} .way-bucket-card {
  background: rgba(92, 56, 24, 0.07) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.42) !important;
  color: ${T.ink} !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}
${G} .way-oath-bar {
  background: ${T.page} !important;
  border-bottom: ${px(1)} solid rgba(92, 56, 24, 0.5) !important;
}
${G} .way-card:hover {
  background: rgba(142, 26, 16, 0.08) !important;
  border-color: rgba(142, 26, 16, 0.55) !important;
}
${G} .way-card.sel,
${G} .way-boon-card.chosen {
  background: rgba(142, 26, 16, 0.13) !important;
  border-color: ${T.red} !important;
  color: ${T.ink} !important;
}
${G} .way-card.active {
  border-left: ${px(3)} solid ${T.red} !important;
}
${G} .way-card.dormant,
${G} .way-card.rumor,
${G} .way-card.disabled {
  opacity: 0.78;
}
${G} :is(.way-title, .way-card-name, .way-section-head, .way-rank-step.cur, .way-epithet-label, .way-sheet-epithet) {
  color: ${T.red} !important;
  text-shadow: none !important;
}
${G} :is(.way-sub, .way-muted, .way-desc, .way-tenet-item, .way-bucket-meta, .way-coming-soon) {
  color: ${T.inkSoft} !important;
  text-shadow: none !important;
}
${G} :is(.way-badge, .way-pill) {
  background: rgba(92, 56, 24, 0.14) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
  color: ${T.ink} !important;
  text-shadow: none !important;
  border-radius: 0 !important;
}
${G} .way-pill.active,
${G} .way-badge.attuned {
  background: rgba(39, 89, 29, 0.16) !important;
  border-color: #27591d !important;
  color: #1f4b16 !important;
}
${G} .way-badge.discordant {
  background: rgba(142, 26, 16, 0.14) !important;
  border-color: ${T.red} !important;
  color: ${T.red} !important;
}
${G} .way-meter-track {
  background: rgba(92, 56, 24, 0.18) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.45) !important;
}
${G} .way-meter-fill {
  background: ${T.red} !important;
}
${G} .way-harmony-fill.attuned { background: #27591d !important; }
${G} .way-harmony-fill.discordant { background: ${T.red} !important; }
${G} .way-rank-step {
  background: rgba(92, 56, 24, 0.08) !important;
  border: ${px(1)} solid rgba(92, 56, 24, 0.35) !important;
  color: ${T.inkSoft} !important;
}
${G} .way-rank-step.reached {
  background: rgba(142, 26, 16, 0.12) !important;
  border-color: rgba(142, 26, 16, 0.55) !important;
  color: ${T.ink} !important;
}
${G} .way-select {
  background: ${T.page} !important;
  border: ${px(1)} solid ${T.woodDark} !important;
  color: ${T.ink} !important;
  border-radius: 0 !important;
}
${G} .way-btn {
  border-radius: 0 !important;
}
`;
