// @ts-check
// Duelist's Flow: Rhythmic Combat Combo System & Feat
// Author: 13

export default function init(api) {
  // 1. Register perk
  api.perks.register({
    id: 'duelists_trance',
    name: 'Duelist\'s Trance',
    desc: 'Combo system is active while this mod is enabled. Unlocks permanently upon reaching a 10-hit combo streak (without missing, within 6s between hits). Grants +5% hit chance and halves combo-break fatigue penalty (5 FP instead of 10 FP).',
  });

  // Ephemeral in-memory combo state (never bloats save files)
  let currentStreak = 0;
  let decayRemaining = 0;
  const getComboTimeoutSec = () => Math.max(1, Number(api.settings?.get?.('decaySeconds')) || 6);
  const getTranceThreshold = () => Math.max(1, Number(api.settings?.get?.('tranceThreshold')) || 10);
  const isChipVisible = () => api.settings?.get?.('showChip') !== false;

  function syncFlowChip() {
    if (!isChipVisible()) {
      api.ui.clearStatusChip?.('flow');
      return;
    }
    const hasPerk = api.perks.has('duelists_trance');
    if (currentStreak >= 1) {
      const remSec = Math.max(1, Math.ceil(decayRemaining));
      api.ui.setStatusChip?.('flow', {
        name: api.ui.t('df.chip.name', "Duelist's Flow"),
        kind: hasPerk ? 'set' : 'buff',
        glyph: 'wild',
        foot: `x${currentStreak}`,
        meta: api.ui.t('df.chip.meta', 'Combat combo'),
        lines: [
          api.ui.t('df.chip.line.streak', 'Active streak: {streak} consecutive hit(s) ({sec}s left).', {
            streak: currentStreak,
            sec: remSec,
          }),
          api.ui.t(
            'df.chip.line.milestones',
            'Milestones: x3 (+12 FP), x5 (+5 HP/+25 FP), x7+ (+10 HP/+35 FP).',
          ),
          hasPerk
            ? api.ui.t(
                'df.chip.line.tranceOn',
                "Duelist's Trance active: +5% hit chance, halved miss penalty (-5 FP).",
              )
            : api.ui.t('df.chip.line.tranceOff', "Reach x10 streak to unlock Duelist's Trance (+5% hit chance)."),
        ],
        tipFoot: `${remSec}s`,
      });
      return;
    }

    if (hasPerk) {
      api.ui.setStatusChip?.('flow', {
        name: api.ui.t('df.chip.tranceName', "Duelist's Trance"),
        kind: 'set',
        glyph: 'wild',
        foot: '+5%',
        meta: api.ui.t('df.chip.tranceMeta', 'Combat feat'),
        lines: [
          api.ui.t(
            'df.chip.line.tranceOn',
            "Duelist's Trance active: +5% hit chance, halved miss penalty (-5 FP).",
          ),
          api.ui.t(
            'df.chip.line.milestones',
            'Milestones: x3 (+12 FP), x5 (+5 HP/+25 FP), x7+ (+10 HP/+35 FP).',
          ),
        ],
      });
      return;
    }

    api.ui.clearStatusChip?.('flow');
  }

  // 2. Listen to combat attack resolutions
  api.events.on('combatAttackResolved', (evt) => {
    const { attacker, hit } = evt;
    if (!attacker?.isPlayer) return;

    if (currentStreak > 0 && decayRemaining <= 0) {
      // Combo decayed naturally over unpaused time
      currentStreak = 0;
    }

    if (hit) {
      currentStreak++;
      decayRemaining = getComboTimeoutSec();

      // Update career best in persistent mod storage
      const best = api.storage.get('bestStreak', 0);
      if (currentStreak > best) {
        api.storage.set('bestStreak', currentStreak);
      }

      // Visual combo counter via native midScreen HUD
      if (currentStreak >= 2) {
        api.ui.showMidScreen(`⚔ COMBO x${currentStreak}`, 1.2);
      }

      // Tier 1: Flow State (3 hits)
      if (currentStreak === 3) {
        api.player.restoreFatigue(12);
        api.ui.notify(api.ui.t('combo.flow_state', 'Combo x3: Flow State! (+12 FP)'));
      }
      // Tier 2: Deadly Precision (5 hits)
      else if (currentStreak === 5) {
        api.player.heal(5);
        api.player.restoreFatigue(25);
        api.ui.notify(api.ui.t('combo.deadly_precision', 'Combo x5: Deadly Precision! (+5 HP, +25 FP)'));
      }
      // Tier 3: Master Duelist (7+ hits)
      else if (currentStreak >= 7 && currentStreak % 2 === 1) {
        api.player.heal(10);
        api.player.restoreFatigue(35);
        api.ui.notify(api.ui.t('combo.master_duelist', 'Combo x7: Master Duelist! Flow perfected! (+10 HP, +35 FP)'));
      }

      // Unlock feat milestone at configured streak (default 10)
      if (currentStreak >= getTranceThreshold() && !api.perks.has('duelists_trance')) {
        api.perks.unlock('duelists_trance');
        api.ui.notify(api.ui.t('combo.feat_unlocked', 'FEAT ACCOMPLISHED: Duelist\'s Trance unlocked!'));
      }
      syncFlowChip();
    } else {
      // Missed swing: break flow if combo was active
      if (currentStreak >= 2) {
        const hasPerk = api.perks.has('duelists_trance');
        const drain = hasPerk ? 5 : 10;
        api.player.damageFatigue(drain);
        api.ui.showMidScreen(api.ui.t('combo.broken', 'Flow broken!'), 1.0);
        api.ui.notify(api.ui.t('combo.broken_drain', 'Rhythm lost! (-{drain} FP)', { drain }));
      }
      currentStreak = 0;
      decayRemaining = 0;
      syncFlowChip();
    }
  });

  // 3. Pause-safe countdown driven by unpaused secondTick
  api.events.on('secondTick', ({ dt = 1 } = {}) => {
    if (currentStreak <= 0) return;
    decayRemaining = Math.max(0, decayRemaining - (Number.isFinite(dt) && dt > 0 ? dt : 1));
    if (decayRemaining <= 0) {
      currentStreak = 0;
    }
    syncFlowChip();
  });
  api.settings?.onChange?.(() => syncFlowChip());

  // Sync passive Duelist's Trance chip if already unlocked on loaded save
  syncFlowChip();

  // 4. Console test commands
  api.console?.register?.(
    'flow_set',
    "Set Duelist's Flow combo streak (0..12): flow_set <n>",
    'flow_set <0..12>',
    (args = []) => {
      const n = Number.parseInt(String(args[0] ?? ''), 10);
      if (!Number.isFinite(n) || n < 0 || n > 12) {
        return 'Usage: flow_set <0..12>';
      }
      currentStreak = n;
      decayRemaining = n > 0 ? getComboTimeoutSec() : 0;
      if (n >= getTranceThreshold() && !api.perks.has('duelists_trance')) {
        api.perks.unlock('duelists_trance');
      }
      syncFlowChip();
      return `Duelist's Flow streak set to x${currentStreak} (tranceUnlocked=${api.perks.has('duelists_trance')}).`;
    },
  );

  api.console?.register?.(
    'flow_status',
    "Show current Duelist's Flow combo streak and perk state",
    'flow_status',
    () =>
      `Duelist's Flow: streak=x${currentStreak}, tranceUnlocked=${api.perks.has('duelists_trance')}, bestStreak=${api.storage.get('bestStreak', 0)}.`,
  );
}

