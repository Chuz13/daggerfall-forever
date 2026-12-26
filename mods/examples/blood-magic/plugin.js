// @ts-check
// Blood Magic (Hemomancy) — Pure Mod Showcase for CSF + Custom Magic Framework
// Author: 13

export default function init(api) {
  const SKILL_ID = 'blood-magic:hemomancy';
  const FX = {
    HEMORRHAGE: 'blood-magic:hemorrhage',
    CRIMSON_SIPHON: 'blood-magic:crimson_siphon',
    BLOOD_BOIL: 'blood-magic:blood_boil',
    SANGUINE_PACT: 'blood-magic:sanguine_pact',
    COAGULATE: 'blood-magic:coagulate',
    BLOOD_RITUAL: 'blood-magic:blood_ritual',
  };
  const SPELL_INDICES = [9201, 9202, 9203, 9204, 9205, 9206, 9207, 9208];

  const getHpCostScale = () => Math.max(0.25, Number(api.settings?.get?.('hpCostScale')) || 1);
  const getNonLivingMult = () => {
    const raw = api.settings?.get?.('nonLivingMult');
    const n = raw === undefined || raw === null || raw === '' ? 0.5 : Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
  };
  const getPactHpRatio = () => Math.max(0.25, Number(api.settings?.get?.('pactHpRatio')) || 1);

  const pactBonuses = (mag) => {
    const m = Math.max(0, Number(mag) || 20);
    return {
      powerPct: Math.min(40, 12 + Math.round(m * 0.45)),
      pierce: Math.min(20, 6 + Math.round(m * 0.25)),
    };
  };

  const isBloodSpell = (sp) =>
    sp?.customSchool === SKILL_ID ||
    (Array.isArray(sp?.effects) && sp.effects.some((e) => typeof e?.key === 'string' && e.key.startsWith('blood-magic:')));

  const bloodDiscount = () => {
    const val = api.skills.getValue(SKILL_ID) || 5;
    return Math.max(0.55, 1 - val * 0.004);
  };

  const ritualHpCost = (sp) => {
    const baseHp = Number(sp?.castMeta?.baseHp) || 22;
    return Math.max(8, Math.round(baseHp * bloodDiscount() * getHpCostScale()));
  };

  // 1. Register Blood Magic skill (Endurance-governed)
  api.skills.register({
    id: SKILL_ID,
    name: 'Blood Magic',
    getName: () => api.ui.t('bm.skill.name', 'Blood Magic'),
    description: () =>
      api.ui.t(
        'bm.skill.desc',
        'Hemomancy governed by Endurance: sacrifices vitality to fuel spells, inflicts execution bleeds, siphons life, and hardens blood into living armor.',
      ),
    category: 'magic',
    isMagic: true,
    primaryAttribute: 'end',
    advancementMultiplier: 2,
    chargen: true,
    trainers: ['MagesGuild', 'DarkBrotherhood'],
    guildRankSkills: ['MagesGuild', 'DarkBrotherhood'],
    enchantable: true,
    lootPool: true,
    startingValue: 5,
  });

  const groupName = () => api.ui.t('bm.group.name', 'Blood Magic');

  // 2. Register 6 Spellmaker + runtime effects
  api.spells.registerEffect({
    id: 'hemorrhage',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Hemorrhage',
    getSubgroup: () => api.ui.t('bm.fx.hemorrhage', 'Hemorrhage'),
    supports: ['duration', 'magnitude'],
    targetMode: 'other',
    magicOnly: true,
    hostile: true,
    tags: ['blood', 'bleed', 'dot'],
    cost: {
      duration: { A: 24, B: 10, offset: 0 },
      magnitude: { A: 26, B: 18, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.hemorrhage.desc1', 'Hemorrhage'),
      api.ui.t('bm.fx.hemorrhage.desc2', 'Tears open living veins each round (+40% damage below 50% HP).'),
    ],
    statusTip: (a) =>
      api.ui.t('bm.tip.hemorrhage', 'Hemorrhage: bleeding {dmg} per round (+40% below 50% HP).', {
        dmg: Math.max(1, Math.round(a?.magnitude ?? 6)),
      }),
    onApply: ({ target, helpers, duration, magnitude, savePercent }) => {
      if (!api.entities.classify(target).isLiving && getNonLivingMult() <= 0) return;
      const effMag = Math.max(1, Math.round((magnitude * savePercent) / 100));
      if (effMag <= 0) return;
      helpers.pushActive({ roundsRemaining: Math.max(1, duration), magnitude: effMag });
    },
    onTick: ({ entry, target, helpers }) => {
      const cls = api.entities.classify(target);
      let dmg = Math.max(1, Number(entry.magnitude) || 1);
      if (!cls.isLiving) {
        const mult = getNonLivingMult();
        if (mult <= 0) return;
        dmg = Math.max(1, Math.round(dmg * mult));
      }
      if (cls.hpPct < 0.5) dmg = Math.max(1, Math.round(dmg * 1.4));
      helpers.hurtTarget(dmg);
    },
  });

  api.spells.registerEffect({
    id: 'crimson_siphon',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Crimson Siphon',
    getSubgroup: () => api.ui.t('bm.fx.crimsonSiphon', 'Crimson Siphon'),
    supports: ['duration', 'magnitude'],
    targetMode: 'other',
    magicOnly: true,
    hostile: true,
    tags: ['blood', 'siphon', 'dot'],
    cost: {
      duration: { A: 26, B: 12, offset: 0 },
      magnitude: { A: 30, B: 22, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.crimsonSiphon.desc1', 'Crimson Siphon'),
      api.ui.t('bm.fx.crimsonSiphon.desc2', 'Drains life over time and returns 50% of actual damage dealt as HP.'),
    ],
    statusTip: (a) =>
      api.ui.t('bm.tip.crimsonSiphon', 'Crimson Siphon: draining {dmg} per round to the caster.', {
        dmg: Math.max(1, Math.round(a?.magnitude ?? 6)),
      }),
    onApply: ({ target, helpers, duration, magnitude, savePercent }) => {
      if (!api.entities.classify(target).isLiving && getNonLivingMult() <= 0) return;
      const effMag = Math.max(1, Math.round((magnitude * savePercent) / 100));
      if (effMag <= 0) return;
      helpers.pushActive({ roundsRemaining: Math.max(1, duration), magnitude: effMag });
    },
    onTick: ({ entry, target, caster, helpers }) => {
      const cls = api.entities.classify(target);
      let dmg = Math.max(1, Number(entry.magnitude) || 1);
      if (!cls.isLiving) {
        const mult = getNonLivingMult();
        if (mult <= 0) return;
        dmg = Math.max(1, Math.round(dmg * mult));
      }
      const dealt = helpers.hurtTarget(dmg);
      if (dealt > 0) {
        const leech = Math.max(1, Math.round(dealt * 0.5));
        const healed = helpers.healCaster(leech);
        if (caster?.isPlayer && healed < leech) {
          api.player.restoreFatigue(leech - healed);
        }
      }
    },
  });

  api.spells.registerEffect({
    id: 'blood_boil',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Blood Boil',
    getSubgroup: () => api.ui.t('bm.fx.bloodBoil', 'Blood Boil'),
    supports: ['magnitude'],
    targetMode: 'other',
    magicOnly: true,
    hostile: true,
    tags: ['blood', 'burst'],
    cost: {
      magnitude: { A: 22, B: 26, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.bloodBoil.desc1', 'Blood Boil'),
      api.ui.t('bm.fx.bloodBoil.desc2', 'Superheats target blood (+60% damage vs bleeding, siphoned, or <35% HP targets).'),
    ],
    onApply: ({ target, helpers, magnitude, savePercent }) => {
      const cls = api.entities.classify(target);
      const mult = cls.isLiving ? 1 : getNonLivingMult();
      if (mult <= 0) return;
      let dmg = Math.max(1, Math.round((magnitude * savePercent) / 100));
      if (!cls.isLiving) dmg = Math.max(1, Math.round(dmg * mult));
      const primed =
        api.effects.hasTag(target, 'bleed') ||
        api.effects.hasTag(target, 'siphon') ||
        cls.hpPct < 0.35;
      if (primed) {
        dmg = Math.max(1, Math.round(dmg * 1.6));
      }
      const dealt = helpers.hurtTarget(dmg);
      if (primed && dealt > 0) {
        helpers.say(api.ui.t('bm.msg.veinburstPrimed', 'Veinburst detonates the weakened blood! ({dmg} dmg)', { dmg: dealt }));
      }
    },
  });

  api.spells.registerEffect({
    id: 'sanguine_pact',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Sanguine Pact',
    getSubgroup: () => api.ui.t('bm.fx.sanguinePact', 'Sanguine Pact'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    endable: true,
    tags: ['blood', 'pact'],
    cost: {
      duration: { A: 24, B: 12, offset: 0 },
      magnitude: { A: 28, B: 20, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.sanguinePact.desc1', 'Sanguine Pact'),
      api.ui.t('bm.fx.sanguinePact.desc2', 'Raises Spell Power & Pierce and pays Magicka shortfalls with Health.'),
    ],
    statusTip: (a) => {
      const b = pactBonuses(a?.magnitude);
      return api.ui.t(
        'bm.tip.sanguinePact',
        'Sanguine Pact: +{power}% Spell Power, +{pierce} Spell Pierce; Health covers missing Magicka.',
        { power: b.powerPct, pierce: b.pierce },
      );
    },
    onApply: ({ helpers, duration, magnitude }) => {
      helpers.pushActive({ roundsRemaining: Math.max(1, duration), magnitude });
      helpers.say(api.ui.t('bm.msg.pactActive', 'Sanguine Pact sealed: your veins answer when Magicka runs dry.'));
    },
  });

  api.spells.registerEffect({
    id: 'coagulate',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Coagulate',
    getSubgroup: () => api.ui.t('bm.fx.coagulate', 'Coagulate'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isShieldPool: true,
    endable: true,
    tags: ['blood', 'shield'],
    cost: {
      duration: { A: 24, B: 10, offset: 0 },
      magnitude: { A: 36, B: 28, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.coagulate.desc1', 'Coagulate'),
      api.ui.t('bm.fx.coagulate.desc2', 'Purges bleeding and poison, then raises a blood shield stronger at low HP.'),
    ],
    statusTip: (a) =>
      api.ui.t('bm.tip.coagulate', 'Crimson Aegis: absorbs {shield} more damage.', {
        shield: Math.max(0, Math.round(a?.shieldRemaining ?? 0)),
      }),
    onApply: ({ target, helpers, duration, magnitude }) => {
      const curedBleed = api.effects.cure(target, 'bleed');
      const curedPoison = api.effects.cure(target, 'poison');
      const cls = api.entities.classify(target);
      const lowHpScale = 1 + (1 - cls.hpPct) * 0.5;
      const pool = Math.max(5, Math.round(magnitude * lowHpScale));
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: pool,
        startingShield: pool,
        shieldRemaining: pool,
      });
      if (curedBleed > 0 || curedPoison > 0) {
        helpers.say(api.ui.t('bm.msg.aegisCured', 'Your blood coagulates, sealing wounds and purging venom.'));
      }
    },
  });

  api.spells.registerEffect({
    id: 'blood_ritual',
    school: SKILL_ID,
    group: 'Blood Magic',
    getGroup: groupName,
    subgroup: 'Blood Ritual',
    getSubgroup: () => api.ui.t('bm.fx.bloodRitual', 'Blood Ritual'),
    supports: ['magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    absorbable: false,
    reflectable: false,
    resistible: false,
    tags: ['blood', 'ritual'],
    cost: {
      magnitude: { A: 18, B: 12, offset: 0 },
    },
    descriptionLines: () => [
      api.ui.t('bm.fx.bloodRitual.desc1', 'Blood Ritual'),
      api.ui.t('bm.fx.bloodRitual.desc2', 'Sacrifices Health to restore Magicka and Fatigue.'),
    ],
    onApply: ({ target, helpers, magnitude, ctx, paid }) => {
      const hpPaid = paid?.health ?? ctx?.paid?.health ?? 0;
      const hpBasis = hpPaid > 0 ? hpPaid : Math.max(8, Math.round(magnitude * getHpCostScale()));
      if (hpPaid <= 0 && target && (target.health ?? 0) > hpBasis) {
        target.health -= hpBasis;
      }
      const skill = api.skills.getValue(SKILL_ID) || 5;
      // Conversion ratio stays <= 1.15 SP/HP to prevent infinite Bloodletting + Heal out-of-combat mana loops.
      const spRatio = 0.85 + Math.min(0.3, skill * 0.003);
      const restoreSp = Math.max(8, Math.round(hpBasis * spRatio));
      const restoreFp = Math.max(10, Math.round(hpBasis * 1.2));
      if (target?.isPlayer) {
        api.player.restoreMagicka(restoreSp);
        api.player.restoreFatigue(restoreFp);
      } else if (target) {
        target.magicka = Math.min(target.maxMagicka ?? Infinity, (target.magicka ?? 0) + restoreSp);
      }
      helpers.say(api.ui.t('bm.msg.bloodletting', 'Blood fuels your mind (+{sp} SP, +{fp} FP).', { sp: restoreSp, fp: restoreFp }));
    },
  });

  // 3. Modifiers: Sanguine Pact power/pierce + Blood castPayment
  api.modifiers.spellPower('sanguine-pact', (caster) => {
    const pact = api.effects.get(caster, FX.SANGUINE_PACT);
    return pact ? pactBonuses(pact.magnitude).powerPct : 0;
  });

  api.modifiers.spellPierce('sanguine-pact', (caster) => {
    const pact = api.effects.get(caster, FX.SANGUINE_PACT);
    return pact ? pactBonuses(pact.magnitude).pierce : 0;
  });

  api.modifiers.castPayment('blood-casting', (entity, spell, payment, ctx) => {
    const pact = api.effects.get(entity, FX.SANGUINE_PACT);
    const blood = isBloodSpell(spell);
    if (!blood && !pact) return null;

    const denyText = api.ui.t('bm.deny.health', 'Your blood is too thin to pay that price.');
    const realEffects = Array.isArray(spell?.effects)
      ? spell.effects.filter((e) => e && ((e.type != null && e.type >= 0) || typeof e.key === 'string'))
      : [];
    const hasRitual = Boolean(spell?.castMeta?.hpOnly) ||
      (realEffects.length > 0 && realEffects.every((e) => e?.key === FX.BLOOD_RITUAL));

    // Bloodletting always requires a blood sacrifice (never free-mana via Arcane Overload)
    if (hasRitual) {
      const hp = ritualHpCost(spell);
      return { magicka: 0, health: hp, denyText };
    }

    if (blood) {
      if (ctx?.isFreeCast) {
        return { magicka: 0, health: 0, label: 'FREE' };
      }
      const total = Math.max(1, Number(payment.magicka) || 5);
      const hpShare = Math.max(0.2, Math.min(1, Number(spell?.castMeta?.hpShare ?? 0.55)));
      const spCost = Math.max(0, Math.round(total * (1 - hpShare)));
      let hpCost = Math.max(2, Math.round(total * hpShare * bloodDiscount() * getHpCostScale()));
      let finalSp = spCost;

      if (pact && (entity?.magicka ?? 0) < finalSp) {
        const deficit = finalSp - Math.max(0, Math.floor(entity?.magicka ?? 0));
        finalSp -= deficit;
        hpCost += Math.max(1, Math.round(deficit * getPactHpRatio()));
      }
      return { magicka: finalSp, health: hpCost, denyText };
    }

    // Non-blood spell under Sanguine Pact: pay SP shortfall in Health
    if (pact && !ctx?.isFreeCast && (entity?.magicka ?? 0) < payment.magicka) {
      const availSp = Math.max(0, Math.floor(entity?.magicka ?? 0));
      const deficit = payment.magicka - availSp;
      const hpCost = Math.max(1, Math.round(deficit * getPactHpRatio() * getHpCostScale()));
      return { magicka: availSp, health: hpCost, denyText };
    }

    return null;
  });

  // 4. Optional starter spell on init & live setting toggle
  if (api.settings?.get?.('grantStarterSpell') === true) {
    api.spells.grant(9201);
  }
  api.settings?.onChange?.('grantStarterSpell', (val) => {
    if (val === true) api.spells.grant(9201);
  });

  // 5. Console commands for testing
  api.console?.register?.(
    'bloodspells',
    'Grant all 8 Blood Magic spells to your spellbook',
    'bloodspells',
    () => {
      let added = 0;
      for (const idx of SPELL_INDICES) {
        if (api.spells.grant(idx)) added++;
      }
      return `Blood Magic: granted ${added} spell(s) (${SPELL_INDICES.length} total in school).`;
    },
  );

  api.console?.register?.(
    'bloodstatus',
    'Show Blood Magic skill level and active Pact/Aegis status',
    'bloodstatus',
    () => {
      const lvl = api.skills.getValue(SKILL_ID);
      const pact = api.effects.get(api.player.getEntity(), FX.SANGUINE_PACT);
      const aegis = api.effects.get(api.player.getEntity(), FX.COAGULATE);
      return `Blood Magic=${lvl}, Pact=${pact ? `${pact.roundsRemaining}r` : 'off'}, Aegis=${aegis ? `${Math.round(aegis.shieldRemaining ?? 0)}hp` : 'off'}.`;
    },
  );
}
