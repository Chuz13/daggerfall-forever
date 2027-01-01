// @ts-check
// GROWTH1 (2026-10-17, the owner: "instead of having ascend in one place and the firmament trees in another (including
// the new naval tree), I want to give the firmament, level up page, and specializations its own tab within the pause
// menu"; asked: "Growth", the skies "drawn in the tab", the old doors moved, the classic skin let in; bible/10-UI/
// Growth.md) - THE GROWTH TAB of the pause window (ui/enhanced/enhancedMenu.js PAUSE_TABS): one rail for how a character
// grows -
//   Level            the Ascension (ui/enhanced/enhancedLevelUp.js) drawn in the pane: a level owed spent here, else
//                    the view of its stars (ASCEND-ANYTIME's) - was the Stats page's Ascend button and F5's level-up
//   Specialisations  the guide to both families' thirty paths (ui/growth/specGuide.js) - was two cards on Master Skills
//   Firmament        the online sky (ui/firmamentWindow.js) drawn in the pane - was the Stats page's Firmament button;
//                    offline, the page says what it is and why it waits
//   Captain's Stars  the captain's sky (ui/captainTreeWindow.js) drawn in the pane, where there are ships to captain -
//                    was the Holdings Captain page's "Open the stars"
// The rail's journal bones are the Holdings and Family tabs' (PX6). The page this visit stands on, the guide's choices
// and the face on the stage (ui/growth/growthStage.js) are this module's; the window resets them on every mount and
// drops the face when the tab or the window goes.

import { drawSpecGuide, resetSpecGuide, SPEC_GUIDE_CSS } from './specGuide.js';
import { pathChoices } from '../../systems/arcanePaths.js';
import { martialChoices } from '../../systems/martialPaths.js';
import { drawStage, dropStage, stageBack, stageAsks, stageLive, STAGE_CSS } from './growthStage.js';
import { firmamentBook } from '../../net/firmament/firmamentBook.js';
import { pointsLeft } from '../../net/firmament/firmamentLaw.js';   // FIRM-STARS: the stars not yet placed, on the rail
import { t } from '../../systems/textManager.js';
import { atLevelCap, LEVEL_CAP } from '../../systems/levelCap.js';   // LEVEL-45 (AUDIT FB1026d II C3): the Level page at the cap
import { pvp30Asks, pvp30Said, pvp30Rows, pvp30No, pvp30Owed, pvp30Go } from '../levelUp/pvp30Ask.js';   // PVP-30
import { usesVirtueLeveling } from '../../systems/oblivionLeveling.js';   // ORL1: which bar the view of the stars reads
import { GROWTH_PAGE_SECTIONS, SPEC_LANDINGS, growthPageAt } from './growthPages.js';   // the leaf the boot doors read
import { getAllPerks, getUnlockedPerks } from '../../systems/perks/perkRegistry.js';
import { getAllRegisteredPerks } from '../../systems/mods/modPluginApi.js';
import {
  waysMasterOn,
  waysOathLimitMode,
  waysOathLimitMax,
  waysTenetsMode,
  getWayEntry,
  getWaysState,
} from '../../systems/ways/waysStore.js';
import {
  WAY_LIST,
  wayDef,
  wayStatus,
  activeWayIds,
  wayProgressInfo,
  rankThresholdsFor,
  rankGatesFor,
  harmonyTier,
  availableSynergies,
  activeSynergyDef,
  availableEpithets,
  waysDueCount,
  swearWay,
  releaseWay,
  makePrimaryWay,
  chooseWayBoon,
  setActiveSynergy,
  setSelectedEpithet,
  getWaysUiActions,
} from '../../systems/ways/waysCore.js';
import {
  DRUID_WILDCRAFT_LIST,
  BOTANICAL_FAMILIES,
  druidHerbalismOn,
  countBotanicalFamily,
  craftWildcraftItem,
  forageFloraStandalone,
} from '../../systems/ways/druidWildcraft.js';

export { GROWTH_PAGE_SECTIONS, growthPageAt };

/** The rail's words in the player's language. */
const LABEL = Object.freeze({
  level: () => t('growth.rail.level', 'Level'),
  specs: () => t('growth.rail.specs', 'Specializations'),
  ways: () => t('growth.rail.ways', 'Ways'),
  firmament: () => t('growth.rail.firmament', 'Firmament'),
  captain: () => t('growth.rail.captain', 'Captain\'s Stars'),
});
/** GROWTH-BOOK: each page's one line under its name on the rail. */
const SUB = Object.freeze({
  level: () => t('growth.rail.levelSub', 'Attributes and skills'),
  specs: () => t('growth.rail.specsSub', 'Mastery paths'),
  ways: () => t('growth.rail.waysSub', 'Vocations of Tamriel'),
  firmament: () => t('growth.rail.firmamentSub', 'Online star tree'),
  captain: () => t('growth.rail.captainSub', 'Ship and crew'),
});

let sec = 'level';
let selectedWayId = 'ranger';
let wayNotice = null;
/** A new visit (the window mounted): its landing's page, the guide fresh, no face up. */
export function resetGrowthTab(at = null) {
  const fam = Object.hasOwn(SPEC_LANDINGS, at ?? '') ? SPEC_LANDINGS[at] : null;   // GROWTH4: a family's guide by name
  sec = fam ? 'specs' : GROWTH_PAGE_SECTIONS.some(([id]) => id === at) ? at : 'level';
  wayNotice = null;
  resetSpecGuide(fam);
  dropStage();
}

/** The tab or the window left: the face goes (its pending stars with it - its own Escape asked first). */
export function releaseGrowthTab() { dropStage(); }
/** The page standing now. */
export const growthSection = () => sec;
/** Go to a page of the rail (another tab's door into it - the Master Skills page's to the guide). */
export function setGrowthSection(id) { if (GROWTH_PAGE_SECTIONS.some(([x]) => x === id)) { if (sec !== id) dropStage(); sec = id; } }
/** The window's Escape, ahead of its own back stack (growthStage.js stageBack): whether the tab took it. */
export function growthBack() { return stageBack(); }
/** GROWTH5: a press that leaves the face (another tab, the sheet's or the QuickDial's key) asks it first (stageAsks). */
export function growthAsks() { return stageAsks(); }

/** The pages drawn for this host: the Captain's Stars where the host hands a captain's sky over (the world host, Come
 *  Sail Away on), every other always - a page with nothing to show says why. */
export function growthSections(ctx) {
  return GROWTH_PAGE_SECTIONS.filter(([id]) => id !== 'captain' || typeof ctx?.captain?.stars === 'function');
}

/** What waits on each page - the rail's mark: a level owed, each family with a path to choose (AUDIT GROWTH LANE1-10: a
 *  choice, as the Master Skills door counted it - three schools mastered open three paths, one choice), the captain's
 *  points unspent. Pure. */
export function growthDue(ctx) {
  const e = ctx?.entity;
  const due = { level: e?.readyToLevelUp ? 1 : 0, specs: 0, ways: 0, firmament: 0, captain: 0 };
  if (e) {
    due.specs = (pathChoices(e).length ? 1 : 0) + (martialChoices(e).length ? 1 : 0);
    due.ways = waysDueCount(e);
  }
  // FIRM-STARS: the Firmament's stars not yet placed, as the book last said its purses (the HUD's tile beside the Renown bar
  // says the same number)
  const fb = firmamentBook()?.state;
  if (fb?.open === true) { const left = pointsLeft(fb.sending?.keys ?? fb.tree?.keys ?? [], Number(fb.stars) || 0, Number(fb.craft) || 0); due.firmament = Math.max(0, left.stars | 0) + Math.max(0, left.craft | 0); }
  const s = ctx?.captain?.model?.()?.stars;
  if (s) due.captain = Math.max(0, (s.points ?? 0) - (s.set ?? 0));
  return due;
}

/**
 * THE TAB into `body`. `ctx` the window's: `{ el, divider, skillMeter, askCard, entity, render, hooks, captain,
 * openMaster }` - `hooks.ascendScreen()` the door's level-up screen (ui/charSheetDoor.js levelUpScreenFor), `captain`
 * the Holdings provider's (its `stars()` the captain's sky's deps, `model()` its level and points), `openMaster()` the
 * Stats tab's Master Skills page.
 */
export function drawGrowthTab(body, ctx) {
  ensureGrowthStyle();
  const { el } = ctx;
  const secs = growthSections(ctx);
  if (!secs.some(([id]) => id === sec)) sec = secs[0][0];
  const due = growthDue(ctx);
  // GROWTH-BOOK (2026-10-20, Dudey: "it looks very messy changing its sizes all the time ... structure it better so it
  // doesnt change the window each time you click an option in the growth tab"): one window size for every page
  // (enhancedMenu.js pauseWindow's px-win-growth), the rail always the journal's left column (the Grimoire's left page),
  // and each page the same bones - its title, its line, then its stage or its text
  const wrap = el('div', 'px-journal gr-book');
  const rail = el('div', 'px-qrail');
  for (const [id] of secs) {
    const b = el('button', `px-qrow${id === sec ? ' on' : ''}`);
    const words = el('span', 'gr-railtext');
    words.append(el('span', 'gr-railname', LABEL[id]()), el('span', 'gr-railsub', SUB[id]()));
    b.append(el('span', 'px-c', '◆'), words);
    if (due[id]) b.append(el('span', 'gr-due', id === 'level' ? '!' : String(due[id])));
    b.onclick = () => { if (sec !== id && stageAsks()) return; if (sec !== id) dropStage(); sec = id; ctx.render(); };   // GROWTH5: unaccepted stars asked about once
    rail.append(b);
  }
  wrap.append(rail);
  const detail = el('div', 'px-qdetail px-sys gr-pane');
  ({ level: levelPage, specs: specsPage, ways: waysPage, firmament: firmamentPage, captain: captainPage })[sec]?.(detail, ctx);
  // a face on the stage fills the page below its title; a page of text scrolls in it (Ways pins its oath bar + grid above its own scroll body)
  if (sec === 'ways' && waysMasterOn()) {
    detail.className += ' gr-ways-fixed';
  } else {
    detail.className += stageLive() ? ' gr-staged' : ' gr-scrolls';
  }
  wrap.append(detail);
  body.append(wrap);
}

/** The stage's words. */
const stageWords = () => ({
  full: t('growth.stage.full', 'Full screen'), leave: t('growth.stage.leave', 'Leave full screen'),
  loading: t('growth.stage.loading', 'Loading...'), failed: t('growth.stage.failed', 'This page could not be loaded. Close the menu and try again.'),
  open: t('growth.stage.open', 'Open'),
});

// ── Level ───────────────────────────────────────────────────────────

/** AUDIT GROWTH LANE2-8: the Ascension's column is laid out for the whole screen (the figure's row is what gives, and the
 *  Grimoire's book is scaled to the screen), so it is drawn in the pane only where the pane holds it - a Plus window at
 *  least LEVEL_PANE_MIN_H tall (at 1366x768 the figure flattened to 28 px, the stars on top of each other; Ascend fell
 *  off a 1024x600 pane). Elsewhere the page is its line and the phone's door: the face full screen, laid out as it is
 *  over the world. */
const LEVEL_PANE_MIN_H = 1000;
const levelDoor = () => (globalThis.innerHeight ?? 720) < LEVEL_PANE_MIN_H || globalThis.document?.documentElement?.getAttribute?.('data-plus-dress') === 'grimoire';

function levelPage(detail, ctx) {
  const { el, divider, entity, hooks } = ctx;
  // a level owed is spent through the door's own rollout (ui/charSheetDoor.js levelUpScreenFor); a door that hands none
  // (or nothing owed) draws the view of the stars - the lazy chunk's own (levelUp/levelUpView.js viewOnlyScreen)
  const open = typeof hooks?.ascendScreen === 'function' ? hooks.ascendScreen : null;
  const owed = !!entity?.readyToLevelUp && !!open;
  if (owed && pvp30Asks(entity)) { pvp30Page(detail, ctx); return; }
  if (!entity) { dropStage(); detail.append(divider(t('growth.level.title', 'Level')), el('p', 'px-note', t('growth.level.none', 'Your level isn\'t available here.'))); return; }
  detail.append(divider(t('growth.level.title', 'Level')));
  drawStage(detail, `level:${owed ? 'owed' : 'view'}:${entity.level ?? 0}`, (host) => import('../enhanced/enhancedLevelUp.js').then(({ mountEnhancedLevelUp, viewOnlyScreen }) =>
    mountEnhancedLevelUp(host, { screen: (owed && open()) || viewOnlyScreen(entity, usesVirtueLeveling(entity)), entity, embed: true, owner: ctx.owner, onExit: () => { dropStage(); ctx.render(); } })), {
    el, ...stageWords(),
    door: levelDoor(),
    badge: String(entity.level ?? 1),
    heading: owed ? t('growth.level.owedHead', 'A level up is waiting') : t('growth.level.viewHead', 'Level {n}', { n: entity.level ?? 1 }),
    lead: owed ? t('growth.level.owed', 'You have a level up waiting. Place your points, then press {ascend}. If you leave first, the points stay unspent.', { ascend: t('levelup.ok.ascend', 'Ascend') })   // AUDIT GROWTH LANE5-2: the button's own word, in every language
      : atLevelCap(entity) ? t('charsheet.levelCap', 'The highest level is {level, number}: no more levels are gained.', { level: LEVEL_CAP })   // AUDIT FB1026d II C3: no next level at the cap - the sheet's own words
      : t('growth.level.view', 'Your attributes, skills and progress to the next level. When you level up, you spend your points here.'),
  });
}

/** PVP-30: the level that opens PvP, behind its ask (levelUp/pvp30Ask.js) - Yes draws the rollout, Not yet leaves it owed. */
function pvp30Page(detail, ctx) {
  const { el, divider, entity } = ctx;
  dropStage();
  const go = el('button', 'act primary', pvp30Go());   // PVP-HUD (the mockup): "Level 29 · 1 level owed", "Go to 30"
  go.type = 'button';
  go.onclick = () => ctx.askCard(pvp30Rows(), () => { pvp30Said(entity); ctx.render(); }, { no: pvp30No() });
  detail.append(divider(t('growth.level.title', 'Level')), el('h3', 'gr-doorhead', pvp30Owed(entity.level)), el('p', 'gr-lead', pvp30Rows()[0]), go);
}

// ── Specialisations ─────────────────────────────────────────────────

function specsPage(detail, ctx) {
  dropStage();
  drawSpecGuide(detail, ctx.render, { el: ctx.el, divider: ctx.divider, skillMeter: ctx.skillMeter, askCard: ctx.askCard, entity: ctx.entity, openMaster: ctx.openMaster });
  const { el, divider, entity } = ctx;
  if (!el || !divider) return;
  detail.append(divider(t('perks.ui.title', 'Perks & Milestones')));
  detail.append(el('p', 'gr-lead', t('perks.ui.lead', 'Passive combat, magic, and survival feats unlocked by mastering skills and surviving the Iliac Bay.')));
  const unlockedSet = new Set(entity ? getUnlockedPerks(entity) : []);
  const corePerks = getAllPerks();
  const modPerks = getAllRegisteredPerks();
  const allPerks = [...corePerks, ...modPerks.filter((mp) => !corePerks.some((cp) => cp.id === mp.id))];
  if (allPerks.length === 0) {
    const emptyMsg = el('p', 'meta', t('perks.ui.empty', 'No feats active. Enable perk mods in the Mod Manager to unlock character feats.'));
    emptyMsg.style.padding = '8px 0';
    emptyMsg.style.fontStyle = 'italic';
    detail.append(emptyMsg);
    return;
  }
  const listWrap = el('div', 'gr-perks-list');
  for (const p of allPerks) {
    const isUnlocked = unlockedSet.has(p.id);
    const row = el('div', isUnlocked ? 'card gr-perk-card on' : 'card gr-perk-card');
    const nameStr = p.name;
    const descStr = p.desc || p.description || '';
    const statusStr = isUnlocked ? t('perks.ui.unlocked', 'Unlocked') : t('perks.ui.locked', 'Locked');
    row.append(
      el('h4', 'gr-perk-head', `${isUnlocked ? '★' : '☆'} ${nameStr} [${statusStr}]`),
      el('p', 'meta', descStr),
    );
    listWrap.append(row);
  }
  detail.append(listWrap);
}

// ── Ways of Tamriel ─────────────────────────────────────────────────

const ROMAN_RANK = Object.freeze(['', 'I', 'II', 'III', 'IV', 'V']);

function wayStatusLabel(status, rank) {
  const r = ROMAN_RANK[Math.max(1, Math.min(5, rank || 1))] || 'I';
  if (status === 'active') return t('ways.ui.statusActive', 'Active · R-{roman}', { roman: r });
  if (status === 'dormant_limit') return t('ways.ui.statusDormantLimit', 'Dormant (Limit) · R-{roman}', { roman: r });
  if (status === 'dormant_released') return t('ways.ui.statusDormant', 'Dormant · R-{roman}', { roman: r });
  if (status === 'discovered') return t('ways.ui.statusDiscovered', 'Discovered');
  if (status === 'disabled') return t('ways.ui.statusDisabled', 'Disabled');
  return t('ways.ui.statusRumor', 'Rumor');
}

function harmonyLabel(tier) {
  if (tier === 'attuned') return t('ways.ui.harmonyAttuned', 'Attuned');
  if (tier === 'discordant') return t('ways.ui.harmonyDiscordant', 'Discordant');
  return t('ways.ui.harmonyBalanced', 'Balanced');
}

function waysPage(detail, ctx) {
  dropStage();
  const { el, divider, entity } = ctx;
  detail.append(divider(t('ways.ui.title', 'Ways of Tamriel')));
  if (!waysMasterOn()) {
    detail.append(el('p', 'gr-lead', t('ways.ui.masterOff', 'Ways of Tamriel is currently switched off. Your sworn progress rests safely dormant until you re-enable it under Settings › DFF › Ways of Tamriel.')));
    return;
  }

  const st = getWaysState();
  const canReflect = Boolean(ctx.waysReflect);
  const activeIds = activeWayIds();
  if (!WAY_LIST.some((w) => w.id === selectedWayId)) selectedWayId = activeIds[0] ?? WAY_LIST[0]?.id ?? 'ranger';

  // 1. Sticky Active Oath Bar + 1 Active Synergy selector + Epithet selector
  const oathBar = el('div', 'way-oath-bar');
  const oathRow = el('div', 'way-oath-row');
  const limitMode = waysOathLimitMode();
  const limitMax = waysOathLimitMax();
  const limitText = limitMode === 'unbound'
    ? t('ways.ui.oathSummaryUnbound', 'Active Oaths: {count} (Unbound)', { count: activeIds.length })
    : t('ways.ui.oathSummaryLimited', 'Active Oaths: {count} / {max}', { count: activeIds.length, max: limitMax });
  oathRow.append(el('span', 'way-oath-label', limitText));
  const chipsWrap = el('div', 'way-oath-chips');
  if (!activeIds.length) {
    chipsWrap.append(el('span', 'way-muted', t('ways.ui.noActiveOaths', 'No oaths sworn yet')));
  } else {
    for (const id of activeIds) {
      const def = wayDef(id);
      const entry = getWayEntry(id);
      if (!def || !entry) continue;
      const isPrimary = entry.order === 1;
      const chip = el('button', `way-pill active${isPrimary ? ' primary' : ''}`, `${isPrimary ? '★ ' : ''}${t(def.nameKey, def.nameFallback)} ${ROMAN_RANK[entry.rank] || 'I'}`);
      chip.type = 'button';
      chip.onclick = () => { selectedWayId = id; wayNotice = null; ctx.render(); };
      chipsWrap.append(chip);
    }
  }
  oathRow.append(chipsWrap);
  oathBar.append(oathRow);

  // Synergy & Epithet controls
  const selectorsRow = el('div', 'way-selectors-row');
  const synergies = availableSynergies();
  const activeSyn = activeSynergyDef();
  const synBox = el('label', 'way-selector-box');
  synBox.append(el('span', 'way-sub', t('ways.ui.activeSynergy', 'Active Synergy')));
  const synSel = el('select', 'way-select');
  const noneOpt = el('option', null, synergies.length
    ? t('ways.ui.synergyNone', 'None')
    : t('ways.ui.synergyNeedTwo', 'Swear 2 active Ways'));
  noneOpt.value = '';
  synSel.append(noneOpt);
  for (const syn of synergies) {
    const opt = el('option', null, t(syn.nameKey, syn.nameFallback));
    opt.value = syn.id;
    if (activeSyn?.id === syn.id) opt.selected = true;
    synSel.append(opt);
  }
  if (!activeSyn) noneOpt.selected = true;
  synSel.disabled = !canReflect || synergies.length === 0;
  synSel.onchange = () => { if (!canReflect) return; setActiveSynergy(synSel.value || null, { entity }); ctx.render(); };
  synBox.append(synSel);
  selectorsRow.append(synBox);

  const epithets = availableEpithets();
  const epBox = el('label', 'way-selector-box');
  epBox.append(el('span', 'way-sub', t('ways.ui.sheetEpithet', 'Character Epithet')));
  const epSel = el('select', 'way-select');
  const epNone = el('option', null, t('ways.ui.epithetNone', 'None'));
  epNone.value = '';
  epSel.append(epNone);
  for (const ep of epithets) {
    const opt = el('option', null, ep.label);
    opt.value = ep.id;
    if (st.epithet === ep.id) opt.selected = true;
    epSel.append(opt);
  }
  if (!st.epithet) epNone.selected = true;
  epSel.disabled = !canReflect || epithets.length === 0;
  epSel.onchange = () => { if (!canReflect) return; setSelectedEpithet(epSel.value || null); ctx.render(); };
  epBox.append(epSel);
  selectorsRow.append(epBox);
  oathBar.append(selectorsRow);

  if (activeSyn) {
    oathBar.append(el('p', 'way-synergy-note', `${t(activeSyn.nameKey, activeSyn.nameFallback)}: ${t(activeSyn.descKey, activeSyn.descFallback)}`));
  }
  oathBar.append(el('p', canReflect ? 'way-synergy-note' : 'way-muted', canReflect
    ? t('ways.ui.reflectActive', 'Reflecting in stillness — you may swear or release Ways, switch Synergies, and change your Epithet.')
    : t('ways.ui.reflectRequired', 'Rest at a Camp, Sacred Grove, Shrine, Owned Home, or Rented Inn Room (Rest › Reflect on Your Ways) to change oaths, synergies, or your epithet.')));
  const stickyHead = el('div', 'way-sticky-head');
  stickyHead.append(oathBar);

  // 2. Compact 2x3 6-Way Selector Grid
  const grid = el('div', 'way-grid');
  for (const def of WAY_LIST) {
    const status = wayStatus(def.id);
    const entry = getWayEntry(def.id);
    const isSel = def.id === selectedWayId;
    const cls = [
      'way-card',
      isSel ? 'sel' : '',
      status === 'active' ? 'active' : '',
      status === 'dormant_limit' || status === 'dormant_released' ? 'dormant' : '',
      status === 'rumor' ? 'rumor' : '',
      status === 'disabled' ? 'disabled' : '',
    ].filter(Boolean).join(' ');
    const card = el('button', cls);
    card.type = 'button';
    const top = el('div', 'way-card-top');
    const titlePrefix = status === 'active' && entry?.order === 1 ? '★ ' : '';
    top.append(
      el('span', 'way-card-name', `${titlePrefix}${t(def.nameKey, def.nameFallback)}`),
      el('span', `way-pill${status === 'active' ? ' active' : ''}`, wayStatusLabel(status, entry?.rank)),
    );
    card.append(top);
    card.append(el('div', 'way-card-short', t(def.shortKey, def.shortFallback)));
    if (!def.implemented) {
      card.append(el('span', 'way-coming-soon', t('ways.ui.comingSoon', 'In the chronicles ahead')));
    }
    card.onclick = () => { selectedWayId = def.id; wayNotice = null; ctx.render(); };
    grid.append(card);
  }
  stickyHead.append(grid);
  detail.append(stickyHead);

  // 3. Focused Detail Panel inside independently scrolling body
  const scrollBody = el('div', 'way-scroll-body');
  const def = wayDef(selectedWayId) ?? WAY_LIST[0];
  if (!def) { detail.append(scrollBody); return; }
  const status = wayStatus(def.id);
  const entry = getWayEntry(def.id);
  const prog = wayProgressInfo(def.id, entity);

  const panel = el('div', 'way-detail');
  const head = el('div', 'way-detail-head');
  const headLeft = el('div', 'way-detail-headleft');
  headLeft.append(
    el('h3', 'way-title', t(def.nameKey, def.nameFallback)),
    el('p', 'way-desc', t(def.descKey, def.descFallback)),
  );
  head.append(headLeft, el('span', `way-badge${status === 'active' ? ' attuned' : ''}`, wayStatusLabel(status, entry?.rank)));
  panel.append(head);

  if (wayNotice) {
    panel.append(el('p', 'way-notice', wayNotice));
  }

  if (!def.implemented) {
    panel.append(el('p', 'way-coming-block', t('ways.ui.comingSoonDesc', 'Whispers of this calling travel the roads of Tamriel, though its rites, tools, and trials have not yet unfolded in full.')));
  } else {
    const acts = el('div', 'way-actions');
    if (status === 'discovered' || status === 'dormant_released' || status === 'dormant_limit') {
      const swearBtn = el('button', 'act primary way-btn', status === 'discovered'
        ? t('ways.ui.btnSwear', 'Swear Oath')
        : t('ways.ui.btnReaffirm', 'Reaffirm Oath'));
      swearBtn.type = 'button';
      swearBtn.disabled = !canReflect;
      if (!canReflect) swearBtn.title = t('ways.ui.reflectRequired', 'Rest at a Camp, Sacred Grove, Shrine, Owned Home, or Rented Inn Room (Rest › Reflect on Your Ways) to change oaths, synergies, or your epithet.');
      swearBtn.onclick = () => {
        if (!canReflect) return;
        const res = swearWay(def.id, { entity });
        wayNotice = res?.ok ? null : (
          res?.reason === 'oath_limit'
            ? t('ways.ui.oathLimitReached', 'Your active Oath Limit is full. Release an active Way or raise the limit in Settings.')
            : t('ways.ui.oathBlocked', 'This oath cannot be sworn right now.')
        );
        ctx.render();
      };
      acts.append(swearBtn);
    } else if (status === 'active') {
      if (entry && entry.order !== 1 && activeIds.length > 1) {
        const primBtn = el('button', 'act way-btn', t('ways.ui.btnMakePrimary', 'Make Primary'));
        primBtn.type = 'button';
        primBtn.disabled = !canReflect;
        primBtn.onclick = () => { if (!canReflect) return; makePrimaryWay(def.id); wayNotice = null; ctx.render(); };
        acts.append(primBtn);
      }
      const relBtn = el('button', 'act way-btn', t('ways.ui.btnRelease', 'Rite of Release'));
      relBtn.type = 'button';
      relBtn.disabled = !canReflect;
      relBtn.onclick = () => {
        if (!canReflect) return;
        const doRelease = () => { releaseWay(def.id, { entity }); wayNotice = null; ctx.render(); };
        if (typeof ctx.askCard === 'function') {
          ctx.askCard([
            t('ways.ui.releaseAsk', 'Release your oath to {way}?', { way: t(def.nameKey, def.nameFallback) }),
            t('ways.ui.releaseNote', 'Your rank, deeds, and boons stay safely dormant and may be reaffirmed later.'),
          ], doRelease);
        } else {
          doRelease();
        }
      };
      acts.append(relBtn);
    } else if (status === 'rumor') {
      acts.append(el('span', 'way-muted', t('ways.ui.rumorHint', 'Uncover this calling through field deeds, world signs, or treatise primers found across Tamriel.')));
    } else if (status === 'disabled') {
      acts.append(el('span', 'way-muted', t('ways.ui.disabledHint', 'This Way is toggled off under Settings › DFF › Ways of Tamriel.')));
    }
    if (acts.children.length) panel.append(acts);
  }

  // Option 2: Direct Quick Actions bar inside Growth -> Ways (no console needed!)
  if (status === 'active' && (def.id === 'druid' || def.id === 'ranger')) {
    const uiActs = getWaysUiActions();
    const curRankQ = entry?.rank ?? 0;
    panel.append(el('div', 'way-section-head', t('ways.ui.quickActionsTitle', 'Quick Actions')));
    const qRow = el('div', 'way-actions');
    const addAct = (label, handler, { primary = false, title = '' } = {}) => {
      const btn = el('button', `act way-btn${primary ? ' primary' : ''}`, label);
      btn.type = 'button';
      btn.disabled = !uiActs;
      if (title) btn.title = title;
      btn.onclick = () => {
        const res = handler?.();
        wayNotice = res?.message || (res?.ok === false ? (res?.reason ?? null) : null);
        ctx.render();
      };
      qRow.append(btn);
    };
    if (def.id === 'druid') {
      const activeF = uiActs?.activeForm?.() ?? null;
      const forms = [
        ['wolf', 1, t('ways.druid.form.wolf', 'Forest Wolf')],
        ['bear', 2, t('ways.druid.form.bear', 'Great Bear')],
        ['bat', 3, t('ways.druid.form.bat', 'Giant Bat')],
        ['spriggan', 4, t('ways.druid.form.spriggan', 'Thorn Spriggan')],
      ];
      for (const [fId, minR, fLabel] of forms) {
        if (curRankQ >= Number(minR)) {
          addAct(String(fLabel), () => uiActs?.shiftForm?.(String(fId)), { primary: activeF === fId });
        }
      }
      if (activeF) {
        addAct(t('ways.ui.actRevertForm', 'Revert Form'), () => uiActs?.revertForm?.());
        addAct(
          activeF === 'bat'
            ? t('ways.druid.ability.sonar.name', 'Aerial Sonar')
            : activeF === 'bear'
              ? t('ways.druid.ability.roar.name', 'Bear Roar')
              : activeF === 'spriggan'
                ? t('ways.druid.ability.spriggan.name', 'Nature Sense')
                : t('ways.druid.ability.howl.name', 'Pack Howl'),
          () => uiActs?.triggerFormAbility?.(),
        );
      }
      addAct(t('ways.druid.commune.name', 'Commune with the Land'), () => uiActs?.communeWithLand?.());
      if (curRankQ >= 3) {
        addAct(t('ways.druid.weather.name', 'Weather Harmony'), () => uiActs?.weatherHarmony?.());
      }
    } else if (def.id === 'ranger') {
      const arrowName = uiActs?.selectedArrowLabel?.() || 'Arrow';
      addAct(t('ways.ui.actCycleArrow', 'Arrow: {name}', { name: arrowName }), () => uiActs?.cycleArrow?.());
      addAct(
        t('ways.ui.actLockQuarry', 'Lock Quarry'),
        () => uiActs?.lockQuarry?.(),
        { title: t('ways.ui.actLockQuarryTip', 'Marks the nearest enemy or track (45m) as your Quarry for 120s: compass tracking + Ranger/Wolf combat bonuses.') },
      );
      addAct(t('ways.ui.actBlazeTrail', 'Blaze Trail'), () => uiActs?.blazeTrail?.());
      if (uiActs?.craftTrap) {
        addAct(t('ways.trap.craftJaw', 'Craft Jaw Trap (20g)'), () => uiActs.craftTrap(785));
        addAct(t('ways.trap.craftCaltrops', 'Craft Caltrops (20g)'), () => uiActs.craftTrap(786));
        addAct(t('ways.trap.craftLure', 'Craft Lure (20g)'), () => uiActs.craftTrap(788));
        if (curRankQ >= 2) {
          addAct(t('ways.trap.craftFirepot', 'Craft Firepot (35g)'), () => uiActs.craftTrap(787));
          addAct(t('ways.trap.craftSnare', 'Craft Snare (35g)'), () => uiActs.craftTrap(789));
        }
      }
    }
    if ((uiActs?.wildBondCount?.() ?? 0) > 0) {
      addAct(t('ways.ui.actWhistle', 'Beast Whistle'), () => uiActs?.triggerBeastWhistle?.());
    }
    panel.append(qRow);
    if (!uiActs) {
      panel.append(el('p', 'way-muted', t('ways.ui.actWorldOnly', 'Available in live play.')));
    }
  }

  // Rank I-V Ladder (adaptive to effective level cap: 45/100/1000 vs classic 30/95/900)
  panel.append(el('div', 'way-section-head', t('ways.ui.rankLadder', 'Ranks I – V')));
  const ladder = el('div', 'way-rank-ladder');
  const curRank = entry?.rank ?? 0;
  const thresholds = rankThresholdsFor(entity);
  const gates = rankGatesFor(entity);
  for (const r of def.ranks ?? []) {
    const idx = Math.max(0, Math.min(4, (r.rank | 0) - 1));
    const thr = thresholds[idx] ?? r.threshold;
    const gate = gates[idx] ?? { level: r.minLevel, skill: r.minSkill };
    const reached = curRank >= r.rank;
    const isCur = curRank === r.rank;
    const step = el('div', `way-rank-step${reached ? ' reached' : ''}${isCur ? ' cur' : ''}`);
    step.append(
      el('span', 'way-rank-num', ROMAN_RANK[r.rank] || String(r.rank)),
      el('span', 'way-rank-title', t(r.titleKey, r.titleFallback)),
      el('span', 'way-rank-req', r.rank === 1
        ? t('ways.ui.rankGateInit', 'Lv.{lv}', { lv: gate.level })
        : t('ways.ui.rankGate', '{deeds} deeds · Lv.{lv} / Skill {sk}', { deeds: thr, lv: gate.level, sk: gate.skill })),
    );
    ladder.append(step);
  }
  panel.append(ladder);

  // Rank I-V Unlocks Roadmap & How to Use Abilities (Druid & Ranger)
  if (def.id === 'druid' || def.id === 'ranger') {
    const unlockFallbacks = def.id === 'druid'
      ? [
          'Forest Wolf form (+30% speed, Night Vision), Pack Howl, Commune with the Land, Wild-Bond (1 beast), Poultice, Wildheart Lure & Hearthbloom Steep.',
          'Great Bear form (+35% HP, Bear Roar), Gentle Harvest (+1 herb), Sacred Grove Seed & Wyrd Pitch Resin.',
          'Giant Bat form (native flight, Aerial Sonar, 4s Feather-Fall), Weather Harmony.',
          'Thorn Spriggan form (-25% MP, +20% cast speed, Beast Peace), Tide-Skin (water breathing, +60% swim; R-III Argonian), 2nd Wild-Bond beast.',
          'Primal Evolution (peak form stats & Daedric-tier claws; +20% unarmed/claw scaling).',
        ]
      : [
          'Broadhead, Silver-Bodkin (Silver), Venom & Aether-Flare arrows; Iron Jaw Trap, Briar Caltrops, Hunter\'s Lure; Wild-Bond (1 beast); Spoor 660 m; Windward stealth (-15%).',
          'Pitch-Fire & Hoarfrost arrows; Pitch Firepot & Frost-Venom Snare; Pinning Shot; Scout\'s Bivouac; Cold-Draft secrets; Spoor 720 m.',
          'Silver-Bodkin → Mithril; Quarry +10% armor pierce & Flank Ambush; Windward (-22%); Spoor 780 m.',
          'Max deployed traps 4 → 5; Spoor 840 m.',
          'Silver-Bodkin → Daedric; Quarry +20 to-hit & +35% ambush; Windward (-30%); Spoor 900 m.',
        ];
    panel.append(el('div', 'way-section-head', t('ways.ui.unlocksTitle', 'Unlocked by Rank')));
    const uList = el('div', 'way-unlocks-list');
    for (let r = 1; r <= 5; r++) {
      const row = el('div', `way-unlock-row${curRank >= r ? ' reached' : ''}`);
      row.append(
        el('span', 'way-boon-rank', `R-${ROMAN_RANK[r]}`),
        el('span', 'way-unlock-text', t(`ways.${def.id}.unlock.r${r}`, unlockFallbacks[r - 1])),
      );
      uList.append(row);
    }
    panel.append(uList);

    const howFallbacks = def.id === 'druid'
      ? [
          'Wild Forms, Pack Howl/Roar/Sonar, Commune, Weather Harmony & Beast Whistle appear automatically in your Spellbook (Cast Spell) — drag them onto Hotbar slots 1–0.',
          'Cast a Wild Form spell once to transform (3rd person); cast the same form again to return to mortal shape.',
          'Gather herbs and craft remedies in the Wildcraft Field Satchel below, then use them from Inventory or Hotbar.',
        ]
      : [
          'Select specialty arrows via Inventory → Use, Hotbar, the CycleArrow key (Settings › Controls), or by clicking the HUD arrow counter; craft batches in Fletching.',
          'Deploy field traps via Inventory → Use or Hotbar; press E on a triggered Iron Jaw Trap to reclaim it, or shoot Firepots/Snares to detonate them.',
          'Press E or Info on 3D tracks to lock Quarry; Blaze Trail and Beast Whistle appear automatically in your Spellbook (bind to Hotbar).',
        ];
    panel.append(el('div', 'way-section-head', t('ways.ui.howToUseTitle', 'How to Use Abilities')));
    const hList = el('ul', 'way-tenets way-howto');
    for (let i = 1; i <= 3; i++) {
      hList.append(el('li', 'way-tenet-item', t(`ways.${def.id}.howto.${i}`, howFallbacks[i - 1])));
    }
    panel.append(hList);
  }

  // 3-Bucket Deed Progress Bar (when sworn)
  if (entry && prog) {
    panel.append(el('div', 'way-section-head', t('ways.ui.deedsTitle', 'Deeds & Progression')));
    const meterWrap = el('div', 'way-meter-wrap');
    const meterTop = el('div', 'way-meter-top');
    const pct = Math.max(0, Math.min(100, Math.round(prog.progressPct ?? 0)));
    const summaryText = prog.rank >= prog.maxRank
      ? t('ways.ui.maxRankReached', 'Rank V Mastery ({deeds} deeds)', { deeds: prog.deeds })
      : t('ways.ui.deedProgress', '{deeds} / {next} deeds ({pct}%)', { deeds: prog.deeds, next: prog.nextThreshold, pct });
    meterTop.append(el('span', null, summaryText));
    if (prog.rank < prog.maxRank && !prog.gateMet && prog.gateReason) {
      meterTop.append(el('span', 'way-muted', prog.gateReason));
    }
    const track = el('div', 'way-meter-track');
    const fill = el('div', 'way-meter-fill');
    fill.style.width = `${pct}%`;
    track.append(fill);
    meterWrap.append(meterTop, track);
    panel.append(meterWrap);

    const buckets = el('div', 'way-buckets');
    const bCraft = el('div', 'way-bucket-card');
    bCraft.append(
      el('div', 'way-bucket-name', t('ways.ui.bucketCraft', 'Craft & Practice')),
      el('div', 'way-bucket-val', `${prog.buckets?.[0] ?? 0} / ${prog.bucketCaps?.[0] ?? 0}`),
      el('div', 'way-bucket-meta', t('ways.ui.dailyCraft', 'Today: {day} / {cap}', { day: prog.dayDeeds ?? 0, cap: prog.dailyCraftCap ?? 30 })),
    );
    const bField = el('div', 'way-bucket-card');
    bField.append(
      el('div', 'way-bucket-name', t('ways.ui.bucketField', 'Field Deeds')),
      el('div', 'way-bucket-val', `${prog.buckets?.[1] ?? 0} / ${prog.bucketCaps?.[1] ?? 0}`),
      el('div', 'way-bucket-meta', t('ways.ui.bucketFieldNote', 'Worthwhile foes & field acts')),
    );
    const bMile = el('div', 'way-bucket-card');
    bMile.append(
      el('div', 'way-bucket-name', t('ways.ui.bucketMilestone', 'World Milestones')),
      el('div', 'way-bucket-val', `${prog.buckets?.[2] ?? 0}`),
      el('div', 'way-bucket-meta', t('ways.ui.bucketMilestoneNote', 'Uncapped · Groves, bounties, hotspots')),
    );
    buckets.append(bCraft, bField, bMile);
    panel.append(buckets);
  }

  // Tenets & Harmony
  if (waysTenetsMode() !== 'off') {
    panel.append(el('div', 'way-section-head', t('ways.ui.tenetsTitle', 'Tenets & Harmony')));
    const hVal = entry?.harmony ?? 0;
    const hTier = harmonyTier(hVal);
    const harmRow = el('div', 'way-harmony-row');
    harmRow.append(
      el('span', `way-badge ${hTier}`, `${harmonyLabel(hTier)} (${hVal > 0 ? `+${hVal}` : hVal})`),
    );
    const hTrack = el('div', 'way-meter-track way-harmony-track');
    const hZero = el('div', 'way-harmony-zero');
    const hFill = el('div', `way-meter-fill way-harmony-fill ${hTier}`);
    if (hVal > 0) {
      hFill.style.left = '50%';
      hFill.style.width = `${Math.min(50, hVal / 2)}%`;
    } else if (hVal < 0) {
      const w = Math.min(50, -hVal / 2);
      hFill.style.left = `${50 - w}%`;
      hFill.style.width = `${w}%`;
    } else {
      hFill.style.left = 'calc(50% - 2px)';
      hFill.style.width = '4px';
    }
    hTrack.append(hZero, hFill);
    harmRow.append(hTrack);
    panel.append(harmRow);
    panel.append(el('p', 'way-muted way-harmony-note', t('ways.ui.harmonyExplain', '+30 Attuned: +10% Way deeds · −30 Discordant: passive Way bonuses halved.')));
    if (Array.isArray(def.tenets) && def.tenets.length) {
      const tList = el('ul', 'way-tenets');
      for (const ten of def.tenets) {
        tList.append(el('li', 'way-tenet-item', t(ten.key, ten.fallback)));
      }
      panel.append(tList);
    }
  }

  // Boons (Rank I-V choices, shown for implemented Ways)
  if (def.implemented && def.boons && Object.keys(def.boons).length) {
    panel.append(el('div', 'way-section-head', t('ways.ui.boonsTitle', 'Boons by Rank')));
    const boonsWrap = el('div', 'way-boons');
    for (let rank = 1; rank <= 5; rank++) {
      const pair = def.boons[rank];
      if (!Array.isArray(pair) || !pair.length) continue;
      const unlocked = !!entry && entry.rank >= rank && def.implemented;
      const chosenSet = new Set(Array.isArray(entry?.boons) ? entry.boons : []);
      const row = el('div', `way-boon-row${unlocked ? '' : ' locked'}`);
      row.append(el('span', 'way-boon-rank', `R-${ROMAN_RANK[rank]}`));
      const pairWrap = el('div', 'way-boon-pair');
      for (const b of pair) {
        const isChosen = chosenSet.has(b.id);
        const card = el('button', `way-boon-card${isChosen ? ' chosen' : ''}`);
        card.type = 'button';
        card.disabled = !unlocked;
        card.append(
          el('div', 'way-boon-name', `${isChosen ? '◆ ' : ''}${t(b.nameKey, b.nameFallback)}`),
          el('div', 'way-boon-desc', t(b.descKey, b.descFallback)),
        );
        if (unlocked) {
          card.onclick = () => { chooseWayBoon(def.id, rank, b.id, { entity }); ctx.render(); };
        }
        pairWrap.append(card);
      }
      row.append(pairWrap);
      boonsWrap.append(row);
    }
    panel.append(boonsWrap);
  }

  // Druid Wildcraft Field Satchel & Standalone Forage Flora (real-player UI without console)
  if (def.id === 'druid' && status === 'active' && druidHerbalismOn()) {
    panel.append(el('div', 'way-section-head', t('ways.wildcraft.ui.satchel', 'Wildcraft Field Satchel')));
    const satchelWrap = el('div', 'way-satchel');
    const forageRow = el('div', 'way-actions');
    const forageBtn = el('button', 'act way-btn', t('ways.wildcraft.ui.forage', 'Forage Wild Flora'));
    forageBtn.type = 'button';
    forageBtn.onclick = () => {
      const uiActs = getWaysUiActions();
      const res = uiActs?.forageFlora
        ? uiActs.forageFlora({})
        : forageFloraStandalone(entity, { px: 0, py: 0, day: 0, climate: 231 });
      wayNotice = res?.message || (res?.ok ? t('ways.wildcraft.forage.found', 'You gather {count} wild herbs from the undergrowth.', { count: res.count ?? 1 }) : null);
      ctx.render();
    };
    forageRow.append(forageBtn);
    satchelWrap.append(forageRow);

    const uiActsForCount = getWaysUiActions();
    const recGrid = el('div', 'way-boons');
    for (const rDef of DRUID_WILDCRAFT_LIST) {
      const rankOk = (entry?.rank ?? 0) >= rDef.minRank;
      const reqParts = (rDef.ingredients ?? []).map((ing) => {
        const fam = BOTANICAL_FAMILIES[ing.family];
        const famLabel = fam ? t(fam.nameKey, fam.nameFallback) : ing.family;
        const have = typeof uiActsForCount?.countBotanicalFamily === 'function'
          ? uiActsForCount.countBotanicalFamily(ing.family)
          : (entity ? countBotanicalFamily(entity, ing.family) : 0);
        return { text: `${famLabel} (${have}/${ing.count})`, ok: have >= ing.count };
      });
      const canCraft = rankOk && reqParts.every((x) => x.ok);
      const card = el('div', `way-bucket-card way-satchel-row${rankOk ? '' : ' locked'}`);
      const info = el('div', 'way-satchel-info');
      info.append(
        el('div', 'way-boon-name', `${t(rDef.nameKey, rDef.name)} (R-${ROMAN_RANK[rDef.minRank] || 'I'})`),
        el('div', 'way-boon-desc', t(rDef.descKey, rDef.descFallback)),
        el('div', 'way-bucket-meta', reqParts.map((x) => x.text).join(' · ')),
      );
      const cBtn = el('button', `act way-btn${canCraft ? ' primary' : ''}`, t('ways.wildcraft.ui.prepare', 'Prepare'));
      cBtn.type = 'button';
      cBtn.disabled = !canCraft;
      cBtn.onclick = () => {
        const uiActs = getWaysUiActions();
        const res = uiActs?.craftWildcraft
          ? uiActs.craftWildcraft(rDef.index, { free: false })
          : craftWildcraftItem(rDef.index, entity, { free: false });
        wayNotice = res?.message || null;
        ctx.render();
      };
      card.append(info, cBtn);
      recGrid.append(card);
    }
    satchelWrap.append(recGrid);
    panel.append(satchelWrap);
  }

  scrollBody.append(panel);
  detail.append(scrollBody);
}

// ── Firmament ───────────────────────────────────────────────────────

function firmamentPage(detail, ctx) {
  const { el, divider } = ctx;
  if (!firmamentBook()) {
    dropStage();
    detail.append(divider(t('growth.firm.title', 'Firmament')), el('p', 'gr-lead', t('growth.firm.offline', 'The Firmament is a tree of passive bonuses, online only. Choose a birthsign, then spend the stars you earn from Renown.')));
    return;
  }
  detail.append(divider(t('growth.firm.title', 'Firmament')));
  drawStage(detail, 'firmament', (host) => import('../firmamentWindow.js').then(({ mountFirmamentWindow }) =>
    mountFirmamentWindow(host, { embed: true })), { el, ...stageWords(), lead: t('growth.firm.lead', 'Passive bonuses for online play, bought with the stars you earn. Press {accept} to keep your changes.', { accept: t('firmament.accept', 'Accept') }) });
}

// ── Captain's Stars ─────────────────────────────────────────────────

function captainPage(detail, ctx) {
  const { el, divider, captain } = ctx;
  const deps = captain?.stars?.() ?? null;
  if (!deps?.ledger) { dropStage(); detail.append(divider(t('growth.captain.title', 'Captain\'s Stars')), el('p', 'px-note', t('growth.captain.none', 'Your captain\'s stars aren\'t available here.'))); return; }
  detail.append(divider(t('growth.captain.title', 'Captain\'s Stars')));
  drawStage(detail, 'captain', (host) => import('../captainTreeWindow.js').then(({ mountCaptainTreeWindow }) =>
    mountCaptainTreeWindow(host, { ledger: deps.ledger, changed: deps.changed, embed: true })), {
    el, ...stageWords(),
    lead: t('growth.captain.lead', 'Master stars improve sailing, cargo and trade. Commander stars improve guns and boarding.'),
  });
}

// ── the dress ───────────────────────────────────────────────────────

const GROWTH_STYLE_ID = 'growth-tab-style';
const GROWTH_CSS = `
/* GROWTH-BOOK: the counts on the rail - the pixel font at its own 16px (12px blurred it), no shadow (the row's doubled
   it), a gold plaque in whole pixels */
.px-qrow .gr-due { margin-left: auto; flex: none; box-sizing: border-box; min-width: 26px; height: 22px; padding: 0 6px; font-size: 16px; line-height: 20px;
  letter-spacing: 0; text-align: center; color: #15120a; text-shadow: none; background: #e0c36a; border: 1px solid #10120f;
  box-shadow: inset 0 1px 0 #f6e6a6, inset 0 -2px 0 #a8892f, 0 0 0 1px rgba(224,195,106,0.25); }
.px-qrow.on .gr-due { background: rgb(243,239,44); box-shadow: inset 0 1px 0 #fffbb0, inset 0 -2px 0 #b5a414, 0 0 0 1px rgba(243,239,44,0.3); }
/* GROWTH-BOOK: one window for every page of the tab - the size never changes as the rail is pressed */
.px-win.px-win-growth { width: min(1320px, 96vw); height: min(860px, calc(100dvh - 64px)); }
.px-win-growth > .px-body { padding: 10px 14px 12px; overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
.px-journal.gr-book { flex: 1 1 auto; min-height: 0; height: auto; }
.gr-book > .px-qrail { flex: 0 0 256px; display: flex; flex-direction: column; gap: 2px; padding: 4px 12px 4px 0; overflow-y: auto; }
.gr-book > .px-qrail .px-qrow { align-items: flex-start; min-height: 54px; padding: 8px 8px; }
.gr-book > .px-qrail .px-qrow .px-c { margin-top: 4px; }
.gr-book .gr-railtext { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.gr-book .gr-railname { line-height: 1.15; }
.gr-book .gr-railsub { font-size: 12px; letter-spacing: 0.04em; text-transform: none; color: #9c937d; text-shadow: none; line-height: 1.2; }
.gr-book > .px-qrail .px-qrow .gr-due { margin-top: 0; }
.gr-book > .px-qdetail.gr-pane { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 4px 6px 4px 22px; }
.gr-book > .gr-pane.gr-staged { overflow: hidden; }
.gr-book > .gr-pane.gr-scrolls { overflow-y: auto; overflow-x: hidden; display: block; }
.gr-book > .gr-pane.gr-ways-fixed { overflow: hidden; display: flex; flex-direction: column; }
.gr-book > .gr-pane > .px-divider { flex: none; }
.gr-staged > .gr-frame { flex: 1 1 auto; min-height: 220px; }
.gr-staged > .gr-stagebar { flex: none; }
@media (max-width: 480px) {
  .gr-book > .px-qrail { flex: 0 0 auto; max-height: 34%; }
  .gr-book > .px-qrail .px-qrow { min-height: 44px; padding: 4px 8px; }
  .gr-book .gr-railsub { display: none; }
  .gr-book > .px-qdetail.gr-pane { padding: 8px 2px 4px; }
}
/* the Grimoire: the same book - the page list on the left page, the page on the right - in the same window */
:root[data-plus-dress="grimoire"] .px-win.px-win-growth > .px-body { overflow: hidden !important; }
:root[data-plus-dress="grimoire"] .px-journal.gr-book > .px-qrail { width: 25%; min-width: min(230px, 40%); max-width: 32%; flex: 0 0 auto; }
:root[data-plus-dress="grimoire"] .px-journal.gr-book > .px-qdetail.gr-pane { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
:root[data-plus-dress="grimoire"] .px-journal.gr-book > .gr-pane.gr-staged { overflow: hidden; }
:root[data-plus-dress="grimoire"] .px-journal.gr-book > .gr-pane.gr-scrolls { overflow-y: auto; display: block; }
:root[data-plus-dress="grimoire"] .px-journal.gr-book > .gr-pane.gr-ways-fixed { overflow: hidden; display: flex; flex-direction: column; }
:root[data-plus-dress="grimoire"] .gr-book .gr-railsub { color: rgba(60,36,18,0.72); }
:root[data-plus-dress="grimoire"] .px-qrow .gr-due { color: #f3e2b8; background: #8e1a10; border-color: #3a0904; font-family: inherit;
  box-shadow: inset 0 1px 0 rgba(255,190,150,0.35), inset 0 -2px 0 #5c0f08, 0 1px 0 rgba(0,0,0,0.25); }
:root[data-plus-dress="grimoire"] .px-qrow.on .gr-due { background: #a8231a; box-shadow: inset 0 1px 0 rgba(255,200,160,0.45), inset 0 -2px 0 #6b120a, 0 1px 0 rgba(0,0,0,0.25); }
:root[data-plus-dress="grimoire"] .gr-book .px-qrow.on .gr-railsub { color: rgba(122,30,18,0.8); }
@media (max-width: 480px) { :root[data-plus-dress="grimoire"] .px-journal.gr-book > .px-qrail { width: auto; max-width: none; max-height: 34%; } }
${SPEC_GUIDE_CSS}
${STAGE_CSS}
/* WAYS OF TAMRIEL (Pause -> Growth -> Ways) */
.way-sticky-head { flex: none; display: flex; flex-direction: column; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid rgba(212, 180, 106, 0.22); }
.way-scroll-body { flex: 1 1 0; min-height: 0; overflow-y: auto; overflow-x: hidden; padding-top: 10px; }
.way-oath-bar { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
  background: rgba(18, 20, 24, 0.96); border: 1px solid rgba(212, 180, 106, 0.32); }
.way-unlocks-list { display: flex; flex-direction: column; gap: 4px; }
.way-unlock-row { display: flex; align-items: baseline; gap: 8px; padding: 4px 8px; background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(212, 180, 106, 0.14); font-size: 12px; color: #a69d88; }
.way-unlock-row.reached { border-color: rgba(224, 195, 106, 0.38); color: #e8dfc6; }
.way-unlock-text { flex: 1 1 0; line-height: 1.35; }
.way-howto .way-tenet-item { color: #d8cfa8; }
.way-oath-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.way-oath-label { font-size: 13px; letter-spacing: 0.05em; color: #e0c36a; text-transform: uppercase; }
.way-oath-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.way-selectors-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.way-selector-box { display: flex; align-items: center; gap: 6px; }
.way-select { background: #14171c; color: #ece4cf; border: 1px solid rgba(212, 180, 106, 0.38); padding: 4px 8px; font-size: 13px; min-width: 150px; }
.way-synergy-note { margin: 0; font-size: 12px; color: #cfc5a8; line-height: 1.35; }
.way-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
@media (max-width: 820px) { .way-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .way-grid { grid-template-columns: 1fr; } }
.way-card { display: flex; flex-direction: column; gap: 5px; text-align: left; padding: 9px 10px; cursor: pointer;
  background: rgba(24, 27, 32, 0.88); border: 1px solid rgba(212, 180, 106, 0.22); color: #ece4cf; }
.way-card:hover { border-color: rgba(224, 195, 106, 0.55); background: rgba(34, 38, 46, 0.94); }
.way-card.sel { border-color: #e0c36a; background: rgba(54, 46, 26, 0.55); }
.way-card.active { border-left: 3px solid #63c987; }
.way-card.dormant, .way-card.rumor, .way-card.disabled { opacity: 0.78; }
.way-card-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
.way-card-name { font-weight: 700; font-size: 14px; color: #f0dfaa; }
.way-card-short { font-size: 12px; color: #b7ae98; line-height: 1.3; }
.way-coming-soon { font-size: 11px; font-style: italic; color: #a89878; }
.way-pill, .way-badge { display: inline-flex; align-items: center; padding: 2px 7px; font-size: 11px; letter-spacing: 0.03em;
  background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(212, 180, 106, 0.3); color: #d8cfa8; }
.way-pill.active, .way-badge.attuned { background: rgba(45, 118, 70, 0.28); border-color: #63c987; color: #b6f5ca; }
.way-badge.discordant { background: rgba(156, 44, 36, 0.28); border-color: #d9584a; color: #ffb9b0; }
.way-detail { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; background: rgba(20, 22, 27, 0.9);
  border: 1px solid rgba(212, 180, 106, 0.26); }
.way-detail-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.way-detail-headleft { flex: 1 1 260px; min-width: 0; }
.way-title { margin: 0 0 4px; font-size: 18px; color: #f2dfa0; }
.way-desc { margin: 0; font-size: 13px; color: #cfc6b0; line-height: 1.4; }
.way-sub, .way-muted { font-size: 12px; color: #a69d88; }
.way-notice { margin: 0; padding: 6px 10px; font-size: 12px; color: #ffd7a6; background: rgba(168, 72, 34, 0.22); border: 1px solid rgba(224, 134, 72, 0.45); }
.way-coming-block { margin: 0; padding: 8px 10px; font-size: 13px; font-style: italic; color: #c7bca2; border-left: 2px solid rgba(212, 180, 106, 0.45); }
.way-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.way-section-head { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #e0c36a; border-bottom: 1px solid rgba(212, 180, 106, 0.22); padding-bottom: 3px; margin-top: 2px; }
.way-rank-ladder { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
@media (max-width: 720px) { .way-rank-ladder { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.way-rank-step { display: flex; flex-direction: column; gap: 2px; padding: 6px 7px; background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(212, 180, 106, 0.16); color: #9c9482; }
.way-rank-step.reached { border-color: rgba(224, 195, 106, 0.45); background: rgba(224, 195, 106, 0.09); color: #e8dfc6; }
.way-rank-step.cur { border-color: #e0c36a; color: #fff1bc; }
.way-rank-num { font-weight: 700; font-size: 13px; }
.way-rank-title { font-size: 12px; line-height: 1.2; }
.way-rank-req { font-size: 11px; opacity: 0.8; }
.way-meter-wrap { display: flex; flex-direction: column; gap: 5px; }
.way-meter-top { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; color: #dfd6be; }
.way-meter-track { height: 8px; background: rgba(0, 0, 0, 0.45); border: 1px solid rgba(212, 180, 106, 0.3); overflow: hidden; }
.way-meter-fill { height: 100%; background: linear-gradient(90deg, #b88a32, #ebd07a); }
.way-harmony-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.way-harmony-track { flex: 1 1 160px; position: relative; }
.way-harmony-zero { position: absolute; left: 50%; top: -2px; bottom: -2px; width: 1px; background: rgba(232, 223, 198, 0.55); pointer-events: none; z-index: 2; }
.way-harmony-fill { position: absolute; top: 0; bottom: 0; }
.way-harmony-fill.attuned { background: linear-gradient(90deg, #3a8c58, #7ae09c); }
.way-harmony-fill.discordant { background: linear-gradient(90deg, #8c2a24, #e06858); }
.way-harmony-note { margin: 2px 0 4px; font-size: 11px; }
.way-buckets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 640px) { .way-buckets { grid-template-columns: 1fr; } }
.way-bucket-card { padding: 7px 9px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(212, 180, 106, 0.2); }
.way-bucket-name { font-size: 12px; color: #e0c36a; }
.way-bucket-val { font-size: 15px; font-weight: 700; color: #f2ead4; margin: 2px 0; }
.way-bucket-meta { font-size: 11px; color: #a69d88; }
.way-tenets { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.way-tenet-item { font-size: 12px; color: #cfc6b0; line-height: 1.35; }
.way-boons { display: flex; flex-direction: column; gap: 6px; }
.way-boon-row { display: flex; align-items: stretch; gap: 8px; }
.way-boon-row.locked { opacity: 0.62; }
.way-boon-rank { flex: 0 0 38px; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; color: #e0c36a; }
.way-boon-pair { flex: 1 1 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
@media (max-width: 640px) { .way-boon-pair { grid-template-columns: 1fr; } }
.way-boon-card { text-align: left; padding: 7px 9px; cursor: pointer; background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(212, 180, 106, 0.22); color: #e4dcc6; }
.way-boon-card:disabled { cursor: default; }
.way-boon-card.chosen { border-color: #e0c36a; background: rgba(224, 195, 106, 0.14); }
.way-boon-name { font-size: 13px; font-weight: 700; color: #f2dfa0; margin-bottom: 2px; }
.way-boon-desc { font-size: 12px; color: #bfb6a0; line-height: 1.3; }
.way-satchel { display: flex; flex-direction: column; gap: 8px; }
.way-satchel-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.way-satchel-row.locked { opacity: 0.62; }
.way-satchel-info { flex: 1 1 240px; min-width: 0; }
.way-sheet-epithet { color: #e0c36a; font-style: italic; }
`;
/** The tab's own dress, once a document. */
export function ensureGrowthStyle(doc = typeof document === 'undefined' ? null : document) {
  if (!doc?.getElementById || doc.getElementById(GROWTH_STYLE_ID)) return;
  const st = doc.createElement('style');
  st.id = GROWTH_STYLE_ID;
  st.textContent = GROWTH_CSS;
  (doc.head ?? doc.body)?.append(st);
}
/** Is a face up full screen (the window's Escape asks the tab first)? */
export const growthFull = () => !!stageLive()?.full;
