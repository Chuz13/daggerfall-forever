// @ts-check
// BESTIARY-CARD: Shared dossier renderer for both live Unit Inspect and the Pause Menu Bestiary encyclopedia.

import { buildSpeciesDossier, loadSpeciesCareer, loadStandardSpellsCached } from '../../systems/bestiary/bestiaryCatalog.js';
import {
  bestiaryRecord, bestiaryTier, bestiaryEffectiveTier, isBestiaryFullData,
  isSpeciesMastered, isAlliedUnit,
} from '../../systems/bestiary/bestiaryStore.js';
import { collectEnemyEffects, collectEnemyTraits } from '../hud/enemyEffectsView.js';
import { foeEffectTip } from '../hud/statusTips.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { getPref } from '../../systems/uiPrefs.js';
import { t } from '../../systems/textManager.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
};

function hpConditionWord(pct) {
  if (pct >= 98) return t('bestiary.hp.uninjured', 'Uninjured');
  if (pct >= 65) return t('bestiary.hp.lightlyWounded', 'Lightly Wounded');
  if (pct >= 30) return t('bestiary.hp.wounded', 'Wounded');
  return t('bestiary.hp.nearDeath', 'Near Death');
}

function dispositionLabel(foe, entity) {
  if (isAlliedUnit(foe ?? entity)) return { cls: 'ally', label: t('bestiary.disp.ally', 'Allied') };
  if (foe?.ai && !foe.ai.isHostile) return { cls: 'peace', label: t('bestiary.disp.pacified', 'Pacified') };
  return { cls: 'hostile', label: t('bestiary.disp.hostile', 'Hostile') };
}

function sealedSection(tierNum, neededPts, summaryText) {
  const box = el('div', 'bst-sec bst-locked');
  box.append(
    el('div', 'bst-sec-head', t('bestiary.tierSealed', 'Tier {tier} — Sealed Knowledge', { tier: tierNum })),
    el('div', 'bst-locked-msg', summaryText),
    el('div', 'bst-locked-req', t('bestiary.studyMore', 'Earn {n} more study point(s) by defeating, pacifying, soul-trapping, or harvesting this species.', { n: neededPts })),
  );
  return box;
}

/**
 * Render a creature's complete dossier into `container`.
 * @param {HTMLElement} container
 * @param {{
 *   mobileType: number,
 *   playerEntity: any,
 *   liveFoe?: any,
 *   liveEntity?: any,
 *   fetchBytes?: ((name: string) => Promise<Uint8Array>) | null,
 *   onOpenBestiary?: ((mobileType: number) => void) | null,
 * }} opts
 */
export function renderBestiaryCard(container, opts) {
  if (!container) return;
  const { mobileType, playerEntity, liveFoe = null, liveEntity = null, fetchBytes = null, onOpenBestiary = null } = opts;
  const entity = liveEntity ?? liveFoe?.entity ?? null;
  const rec = bestiaryRecord(playerEntity, mobileType);
  const realTier = bestiaryTier(playerEntity, mobileType);
  const effTier = bestiaryEffectiveTier(playerEntity, mobileType);
  const fullData = isBestiaryFullData();
  const mastered = isSpeciesMastered(playerEntity, mobileType);
  const bonusOn = getPref('dffBestiaryMasteryBonus') !== false;

  const paint = (career = null, spellsMap = null) => {
    container.replaceChildren();
    const d = buildSpeciesDossier(mobileType, { career, entity, spellsByIndex: spellsMap });
    const studyPts = Number(rec?.s) || 0;
    const th = d.thresholds;

    // ── Header ──
    const head = el('div', 'bst-head');
    const titleWrap = el('div', 'bst-title-wrap');
    const title = el('h2', 'bst-title', entity?.name || d.name);
    const meta = el('div', 'bst-badges');
    meta.append(
      el('span', 'bst-badge', d.groupText),
      el('span', 'bst-badge', d.behaviourText),
      el('span', 'bst-badge', d.source === 'mw' ? 'Morrowind' : d.source === 'dex' ? 'Enemy Expansion' : 'Classic'),
    );
    if (liveFoe || entity) {
      const disp = dispositionLabel(liveFoe, entity);
      meta.append(el('span', `bst-badge bst-disp-${disp.cls}`, disp.label));
    }
    if (mastered) {
      meta.append(el('span', 'bst-badge bst-master-badge', t('bestiary.masteredBadge', 'Mastered')));
    } else if (fullData) {
      meta.append(el('span', 'bst-badge bst-full-badge', t('bestiary.fullDataBadge', 'Full Data')));
    }
    titleWrap.append(title, meta);
    head.append(titleWrap);
    if (onOpenBestiary) {
      const jump = el('button', 'bst-open-btn', t('bestiary.openInBestiary', 'Open in Bestiary'));
      jump.type = 'button';
      jump.addEventListener('click', () => onOpenBestiary(mobileType));
      head.append(jump);
    }
    container.append(head);

    // ── Live Unit Vitals & Always-Visible Effects ──
    if (entity) {
      const liveBox = el('div', 'bst-live');
      const maxHp = Math.max(1, Number(entity.maxHealth ?? entity.health ?? 1));
      const curHp = Math.max(0, Number(entity.health ?? 0));
      const pct = Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100)));
      const showExactHp = effTier >= 1;
      const hpText = showExactHp
        ? `${Math.round(curHp)} / ${Math.round(maxHp)} (${pct}%)`
        : `~${pct}% — ${hpConditionWord(pct)}`;
      const hpRow = el('div', 'bst-hp-row');
      hpRow.append(
        el('span', 'bst-hp-lbl', t('bestiary.health', 'Health')),
        el('span', 'bst-hp-val', hpText),
      );
      const hpBar = el('div', 'bst-hp-bar');
      const hpFill = el('i', 'bst-hp-fill');
      hpFill.style.width = `${pct}%`;
      hpBar.append(hpFill);
      liveBox.append(hpRow, hpBar);

      // Always-visible Boss Traits
      const traits = collectEnemyTraits(entity);
      if (traits.length) {
        const trBox = el('div', 'bst-traits');
        trBox.append(el('div', 'bst-subhead', t('bestiary.bossTraits', 'Traits')));
        for (const tr of traits) {
          const row = el('div', 'bst-trait-row');
          row.append(el('strong', null, tr.word), el('span', null, tr.rule ? ` — ${tr.rule}` : ''));
          trBox.append(row);
        }
        liveBox.append(trBox);
      }

      // Always-visible Active Effects & Statuses
      const fx = collectEnemyEffects(liveFoe ?? entity);
      const fxBox = el('div', 'bst-fx-box');
      fxBox.append(el('div', 'bst-subhead', t('bestiary.activeEffects', 'Active Effects & Statuses')));
      if (!fx.length) {
        fxBox.append(el('div', 'bst-muted', t('bestiary.noActiveEffects', 'No active spell or status effects.')));
      } else {
        const list = el('div', 'bst-fx-list');
        for (const c of fx) {
          const tip = foeEffectTip(c, entity);
          const item = el('div', `bst-fx-item ${c.kind}`);
          const topLine = el('div', 'bst-fx-top');
          topLine.append(
            el('span', 'bst-fx-name', c.name),
            el('span', 'bst-fx-dur', c.foot || (c.permanent ? '∞' : '')),
          );
          item.append(topLine);
          if (tip?.lines?.length) {
            item.append(el('div', 'bst-fx-desc', tip.lines.join(' ')));
          }
          list.append(item);
        }
        fxBox.append(list);
      }
      liveBox.append(fxBox);
      container.append(liveBox);
    }

    // ── Research Progress & Counters ──
    const prog = el('div', 'bst-prog');
    const dispTier = Math.max(0, realTier);
    const nextGoal = dispTier < 4 ? th[dispTier] : th[3];
    const progTitle = el('div', 'bst-prog-top');
    progTitle.append(
      el('span', null, t('bestiary.researchTier', 'Research Tier {tier} / 4', { tier: dispTier })),
      el('span', null, dispTier < 4
        ? t('bestiary.studyPtsNext', '{pts} / {next} Study Pts', { pts: studyPts, next: nextGoal })
        : t('bestiary.studyPtsDone', '{pts} Study Pts (Mastered)', { pts: studyPts })),
    );
    const pips = el('div', 'bst-pips');
    for (let i = 1; i <= 4; i++) {
      pips.append(el('i', `bst-pip${dispTier >= i ? ' on' : ''}`));
    }
    const counts = el('div', 'bst-counts');
    counts.append(
      el('span', null, `${t('bestiary.stat.killed', 'Slain')}: ${rec?.k ?? 0}`),
      el('span', null, `${t('bestiary.stat.pacified', 'Pacified')}: ${rec?.p ?? 0}`),
      el('span', null, `${t('bestiary.stat.soulTrapped', 'Soul Trapped')}: ${rec?.st ?? 0}`),
      el('span', null, `${t('bestiary.stat.harvested', 'Harvested')}: ${rec?.h ?? 0}`),
      el('span', null, `${t('bestiary.stat.slainBy', 'Slain By')}: ${rec?.d ?? 0}`),
    );
    prog.append(progTitle, pips, counts);
    if (mastered && bonusOn) {
      prog.append(el('div', 'bst-master-note', t('bestiary.masteryActive', 'Mastery Bonus Active: +5% damage & +5% pacification chance against this species.')));
    }
    container.append(prog);

    // ── Tier 1: Field Notes ──
    if (effTier >= 1) {
      const sec1 = el('div', 'bst-sec');
      sec1.append(el('div', 'bst-sec-head', t('bestiary.tier1Title', 'Tier 1 — Field Notes')));
      const grid = el('div', 'bst-kv-grid');
      const addKv = (k, v) => {
        const row = el('div', 'bst-kv');
        row.append(el('span', 'bst-k', k), el('span', 'bst-v', v));
        grid.append(row);
      };
      addKv(t('bestiary.field.minMetal', 'Min. Weapon Material'), d.minMetalText);
      addKv(t('bestiary.field.level', 'Base Level'), d.levelText);
      addKv(t('bestiary.field.hpRange', 'Health Range'), d.hpRangeText);
      addKv(t('bestiary.field.armor', 'Armor Value'), d.armorText);
      addKv(t('bestiary.field.speed', 'Speed'), d.speedText);
      addKv(t('bestiary.field.language', 'Pacification Language'), d.languageText);
      sec1.append(grid);
      container.append(sec1);
    } else {
      container.append(sealedSection(1, Math.max(1, th[0] - studyPts), t('bestiary.tier1Hint', 'Reveals weapon material requirements, level, armor, speed, and pacification language.')));
    }

    // ── Tier 2: Resistances & Senses ──
    if (effTier >= 2) {
      const sec2 = el('div', 'bst-sec');
      sec2.append(el('div', 'bst-sec-head', t('bestiary.tier2Title', 'Tier 2 — Elements & Senses')));
      const tolGrid = el('div', 'bst-tol-grid');
      for (const row of d.tolerances) {
        const cell = el('div', 'bst-tol');
        const stCls = row.tolKey === 'immune' ? 'immune' : row.tolKey === 'resistant' ? 'res' : row.tolKey === 'weak' ? 'weak' : 'norm';
        cell.append(
          el('span', 'bst-tol-elem', row.elemLabel),
          el('span', `bst-tol-val tol-st-${stCls}`, row.tolLabel),
        );
        tolGrid.append(cell);
      }
      sec2.append(tolGrid);
      const senses = [];
      if (d.seesInvisible) senses.push(t('bestiary.sense.invis', 'Sees through invisibility'));
      if (d.opensDoors) senses.push(t('bestiary.sense.doors', 'Can open doors'));
      if (senses.length) sec2.append(el('div', 'bst-senses', `${t('bestiary.senses', 'Senses')}: ${senses.join(' · ')}`));
      container.append(sec2);
    } else {
      container.append(sealedSection(2, Math.max(1, th[1] - studyPts), t('bestiary.tier2Hint', 'Reveals all 7 elemental/status immunities, resistances, weaknesses, and senses.')));
    }

    // ── Tier 3: Combat, Spells & Spoils ──
    if (effTier >= 3) {
      const sec3 = el('div', 'bst-sec');
      sec3.append(el('div', 'bst-sec-head', t('bestiary.tier3Title', 'Tier 3 — Combat, Magic & Spoils')));
      const grid = el('div', 'bst-kv-grid');
      const addKv = (k, v) => {
        const row = el('div', 'bst-kv');
        row.append(el('span', 'bst-k', k), el('span', 'bst-v', v));
        grid.append(row);
      };
      addKv(t('bestiary.field.attacks', 'Attack Damage'), d.attacks.length ? d.attacks.join(' / ') : t('bestiary.weaponBased', 'Weapon-based'));
      addKv(t('bestiary.field.soulPts', 'Soul Value'), d.soulPts > 0 ? String(d.soulPts) : t('bestiary.none', 'None'));
      addKv(t('bestiary.field.lootTable', 'Loot Table'), d.lootKey || t('bestiary.none', 'None'));
      addKv(t('bestiary.field.spells', 'Known Spells'), d.spellNames.length ? d.spellNames.join(', ') : t('bestiary.none', 'None'));
      sec3.append(grid);
      container.append(sec3);
    } else {
      container.append(sealedSection(3, Math.max(1, th[2] - studyPts), t('bestiary.tier3Hint', 'Reveals attack damage spans, spellbook, soul gem value, and loot tier.')));
    }

    // ── Tier 4: Mastery & Attributes ──
    if (effTier >= 4) {
      const sec4 = el('div', 'bst-sec');
      sec4.append(el('div', 'bst-sec-head', t('bestiary.tier4Title', 'Tier 4 — Mastery & Attributes')));
      if (d.attrs) {
        const attrRow = el('div', 'bst-attr-grid');
        for (const [k, v] of Object.entries(d.attrs)) {
          const cell = el('div', 'bst-attr');
          cell.append(el('span', 'bst-attr-k', k), el('span', 'bst-attr-v', String(v ?? 50)));
          attrRow.append(cell);
        }
        sec4.append(attrRow);
      } else {
        sec4.append(el('div', 'bst-muted', t('bestiary.noCareerAttrs', 'Base attributes scale dynamically with encounter level.')));
      }
      container.append(sec4);
    } else {
      container.append(sealedSection(4, Math.max(1, th[3] - studyPts), t('bestiary.tier4Hint', 'Reveals full 8-attribute profile and unlocks the +5% Mastery combat & pacification bonus.')));
    }

    // ── Tamriel Regional Sightings (71 Regions) ──
    if (rec?.r?.length) {
      const regBox = el('div', 'bst-sec');
      regBox.append(el('div', 'bst-sec-head', t('bestiary.regionsSeen', 'Sightings Across Tamriel ({n})', { n: rec.r.length })));
      const names = rec.r.map((idx) => REGION_NAMES?.[idx] ?? `#${idx}`);
      regBox.append(el('div', 'bst-regions', names.join(' · ')));
      container.append(regBox);
    }
  };

  paint(entity?.career ?? null, null);
  if (fetchBytes) {
    Promise.all([
      entity?.career ? Promise.resolve(entity.career) : loadSpeciesCareer(mobileType, fetchBytes),
      loadStandardSpellsCached(fetchBytes),
    ]).then(([car, spMap]) => {
      if (container.isConnected) paint(car, spMap);
    }).catch(() => {});
  }
}
