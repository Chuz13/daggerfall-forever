// @ts-check
// ENEMY-EFFECTS-VIEW: Pure collector of active effects, statuses, and boss traits on a target foe/unit.
// Shared by the HUD target frame (enhancedHud.js) and the Unit Inspect modal (inspectModal.js).

import { liveBundles } from '../../systems/mysticism.js';
import { maxRoundsRemaining } from './hudActiveSpells.js';
import { shownSpellName } from '../../systems/loot/loot.js';
import { bossTraitsOf, bossTraitWords, bossTraitRules, WRATH_X } from '../../systems/bossTraits.js';
import { t } from '../../systems/textManager.js';

const BENEFICIAL_KINDS = new Set([
  'shield', 'boneArmor', 'spellReflection', 'spellResistance', 'elementalResistance',
  'regenerate', 'freeAction', 'fortifyAttribute', 'chronoHaste',
  'invisNormal', 'invisTrue', 'chameleonNormal', 'chameleonTrue', 'shadeNormal', 'shadeTrue',
  'dffMageArmor', 'dffSanctuary', 'dffElementalCloak', 'dffArcaneSurge', 'dffFeather',
]);

const HARMFUL_KINDS = new Set([
  'paralyze', 'silenced', 'continuousDamage', 'continuousDamageFatigue', 'continuousDamageSpellPoints',
  'drainAttribute', 'transferAttribute', 'soulTrap', 'chronoSlow', 'chronoStasis',
  'dffWeakness', 'dffMarkedForDeath', 'dffDemoralized', 'dffTurnUndead',
  'planarMark', 'hemorrhage', 'bloodBoil', 'crimsonSiphon', 'poison', 'disease',
]);

function classifyBundle(bundle) {
  let hasBuff = false;
  let hasDebuff = false;
  for (const e of bundle?.entries ?? []) {
    if (!e || e.ended) continue;
    if (HARMFUL_KINDS.has(e.kind)) hasDebuff = true;
    else if (BENEFICIAL_KINDS.has(e.kind)) hasBuff = true;
  }
  if (hasDebuff && !hasBuff) return 'debuff';
  if (hasBuff && !hasDebuff) return 'buff';
  return bundle?.selfCast ? 'buff' : 'debuff';
}

function isFriendlyUnit(foe, entity) {
  if (!foe && !entity) return false;
  if (foe?.companion != null) return true;
  if (foe?._pupMine === false && foe?.puppet) return false;
  return !!(
    foe?.isCompanion ||
    foe?.isMinion ||
    foe?.isConjured ||
    foe?.isAllied ||
    foe?.playerSummon ||
    entity?.isMinion ||
    entity?.isConjured ||
    entity?.playerSummon
  );
}

/**
 * Collect normalized effect chips for a foe record or bare entity.
 * @param {any} foeOrEntity
 * @param {{ poise?: { state?: string } | null, nowMs?: number }} [opts]
 */
export function collectEnemyEffects(foeOrEntity, { poise = null, nowMs = Date.now() } = {}) {
  const foe = foeOrEntity?.entity ? foeOrEntity : null;
  const entity = foe ? foe.entity : foeOrEntity;
  if (!entity) return [];

  const out = [];
  const bundledKinds = new Set();

  for (const bundle of liveBundles(entity)) {
    if (!bundle.showIcon) continue;
    const rounds = maxRoundsRemaining(bundle);
    const permanent = !!(bundle.permanent || bundle.entries?.some((e) => e.permanent) || rounds === null);
    for (const e of bundle.entries ?? []) if (e?.kind) bundledKinds.add(e.kind);
    const name = String(shownSpellName({ index: bundle.spellIndex, name: bundle.name }) ?? '').replace(/^!+/, '') ||
      t('foeFx.unnamedSpell', 'Spell Effect');
    out.push({
      key: `b:${bundle.bundleId}`,
      kind: classifyBundle(bundle),
      name,
      iconIndex: bundle.icon ?? 0,
      glyph: null,
      foot: permanent ? '∞' : `${Math.max(1, Math.ceil(rounds))}r`,
      expiring: !permanent && rounds < 2,
      permanent,
      bundleId: bundle.bundleId,
      sourceKind: bundle.entries?.[0]?.kind ?? null,
      description: null,
    });
  }

  // Bleed (blowEffects.js)
  if (entity.bleed && entity.bleed.left > 0) {
    const left = Math.max(1, Math.ceil(entity.bleed.left));
    out.push({
      key: 'bleed',
      kind: 'debuff',
      name: t('foeFx.bleed.name', 'Bleeding'),
      iconIndex: 0,
      glyph: 'bleed',
      foot: `${left}r`,
      expiring: left < 2,
      permanent: false,
      bundleId: null,
      sourceKind: 'bleed',
      description: t('foeFx.bleed.desc', 'Losing health every tick from deep wounds.'),
    });
  }

  // Non-bundled poison / disease activeEffects
  for (const a of entity.activeEffects ?? []) {
    if (!a || a.ended || a.bundleId != null) continue;
    if (a.kind === 'poison' || a.kind === 'disease') {
      const rounds = Number.isFinite(a.roundsRemaining) ? Math.max(1, Math.ceil(a.roundsRemaining)) : null;
      out.push({
        key: `raw:${a.kind}:${a.id ?? out.length}`,
        kind: 'debuff',
        name: a.kind === 'poison' ? t('foeFx.poison.name', 'Poisoned') : t('foeFx.disease.name', 'Diseased'),
        iconIndex: 0,
        glyph: a.kind,
        foot: rounds != null ? `${rounds}r` : '',
        expiring: rounds != null && rounds < 2,
        permanent: rounds == null,
        bundleId: null,
        sourceKind: a.kind,
        description: a.kind === 'poison'
          ? t('foeFx.poison.desc', 'Suffering ongoing poison damage and attribute drain.')
          : t('foeFx.disease.desc', 'Afflicted by a debilitating disease.'),
      });
    }
  }

  // Ways Ranger special arrow DoTs (#770 bleed, #772 poison, #773 burn) — read off non-serialized entity field (BOOT2 safe)
  if (Array.isArray(entity._waysArrowDots)) {
    for (const d of entity._waysArrowDots) {
      if (!d || !(d.remainingS > 0)) continue;
      const secs = Math.max(1, Math.ceil(d.remainingS));
      const kind = d.kind === 'bleed' ? 'bleed' : d.kind === 'burn' ? 'fire' : 'poison';
      out.push({
        key: `wayDot:${d.kind}`,
        kind: 'debuff',
        name: kind === 'bleed'
          ? t('foeFx.bleed.name', 'Bleeding')
          : kind === 'fire'
            ? t('foeFx.burn.name', 'Burning')
            : t('foeFx.poison.name', 'Poisoned'),
        iconIndex: 0,
        glyph: kind,
        foot: `${secs}s`,
        expiring: d.remainingS < 2,
        permanent: false,
        bundleId: null,
        sourceKind: kind,
        description: kind === 'bleed'
          ? t('foeFx.bleed.desc', 'Losing health every tick from deep wounds.')
          : kind === 'fire'
            ? t('foeFx.burn.desc', 'Taking ongoing fire damage.')
            : t('foeFx.poison.desc', 'Suffering ongoing poison damage and attribute drain.'),
      });
    }
  }

  // Staggered state
  if (poise?.state === 'staggered') {
    out.push({
      key: 'staggered',
      kind: 'debuff',
      name: t('foeFx.staggered.name', 'Staggered'),
      iconIndex: 0,
      glyph: 'staggered',
      foot: '',
      expiring: true,
      permanent: false,
      bundleId: null,
      sourceKind: 'staggered',
      description: t('foeFx.staggered.desc', 'Off balance: vulnerable to incoming attacks and unable to strike.'),
    });
  }

  // Pacified state (non-hostile non-allied enemy)
  if (foe?.ai && !foe.ai.isHostile && !isFriendlyUnit(foe, entity) && (foe._bestiaryPacified || foe.ai.pacified)) {
    out.push({
      key: 'pacified',
      kind: 'neutral',
      name: t('foeFx.pacified.name', 'Pacified'),
      iconIndex: 0,
      glyph: 'zone_safe',
      foot: '',
      expiring: false,
      permanent: false,
      bundleId: null,
      sourceKind: 'pacified',
      description: t('foeFx.pacified.desc', 'Will not attack unless provoked.'),
    });
  }

  // Boss Wrathful active
  if (entity.bossWrath) {
    out.push({
      key: 'wrathful',
      kind: 'buff',
      name: t('foeFx.wrathful.name', 'Wrathful'),
      iconIndex: 0,
      glyph: 'hot',
      foot: `${WRATH_X}x`,
      expiring: false,
      permanent: true,
      bundleId: null,
      sourceKind: 'wrathful',
      description: t('foeFx.wrathful.desc', 'Enraged: deals {mult}x damage.', { mult: WRATH_X }),
    });
  }

  // Apotheosis Avatar Aegis invulnerability
  if (entity.apotheosisAvatar) {
    const invulnUntil = Number(entity._avatarInvulnUntilMs) || 0;
    if (nowMs < invulnUntil) {
      const sec = Math.max(1, Math.ceil((invulnUntil - nowMs) / 1000));
      out.push({
        key: 'aegis',
        kind: 'buff',
        name: t('foeFx.aegis.name', 'Aegis'),
        iconIndex: 0,
        glyph: 'rules',
        foot: `${sec}s`,
        expiring: sec <= 3,
        permanent: false,
        bundleId: null,
        sourceKind: 'aegis',
        description: t('foeFx.aegis.desc', 'Temporarily invulnerable to all damage.'),
      });
    }
  }

  return out;
}

/**
 * Collect boss traits with their localized words and rules for hoverable trait badges.
 * @param {any} entity
 * @returns {{ id: string, word: string, rule: string }[]}
 */
export function collectEnemyTraits(entity) {
  if (!entity) return [];
  const ids = bossTraitsOf(entity);
  const words = bossTraitWords(entity);
  const rules = bossTraitRules(entity);
  return ids.map((id, i) => ({
    id,
    word: words[i] ?? id,
    rule: rules[i] ?? '',
  }));
}

/**
 * Bind click handlers for the HUD Inspect and Tactical Pause Resume buttons outside enhancedHud.js.
 */
export function bindFoeInspectButtons(inspectBtn, resumeBtn, { onInspect = null, onResume = null } = {}) {
  const onInspectClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onInspect?.();
  };
  const onResumeClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onResume?.();
  };
  inspectBtn?.addEventListener?.('click', onInspectClick);
  resumeBtn?.addEventListener?.('click', onResumeClick);
  return () => {
    inspectBtn?.removeEventListener?.('click', onInspectClick);
    resumeBtn?.removeEventListener?.('click', onResumeClick);
  };
}
