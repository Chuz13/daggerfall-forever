function init(api) {
  // Process attack resolutions
  api.events.on('combatAttackResolved', (evt) => {
    const { attacker, target, weapon, damage, hit } = evt;
    if (!attacker?.isPlayer) return;
    if (!weapon) return;

    const matCfg = api.data?.getMaterialConfig?.(weapon.material) ?? {};

    // 9 = Daedric material (Curse)
    if (weapon.material === 9) {
      const missFat = Number.isFinite(matCfg.curseOnMissFatigue) ? matCfg.curseOnMissFatigue : 15;
      const backfireHp = Number.isFinite(matCfg.curseBackfireHealth) ? matCfg.curseBackfireHealth : 5;
      const threshold = Number.isFinite(matCfg.backfireHealthThreshold) ? matCfg.backfireHealthThreshold : 0.25;
      if (!hit) {
        api.player.damageFatigue(missFat);
        api.ui.notify(`The Daedric blade hungers! (-${missFat} Fatigue)`);
      } else {
        const hp = attacker.health ?? 100;
        const maxHp = attacker.maxHealth ?? 100;
        if (maxHp > 0 && hp / maxHp < threshold) {
          api.player.damageHealth(backfireHp);
          api.ui.notify(`The Daedric entity turns on its wounded bearer! (-${backfireHp} HP)`);
        }
      }
    }

    // 6 = Adamantium material (Sunder Armor chance: from materials.json, default 20%)
    if (weapon.material === 6 && hit && damage > 0 && target) {
      const sunderChance = Number.isFinite(matCfg.sunderArmorChance) ? matCfg.sunderArmorChance : 0.2;
      if (Math.random() < sunderChance) {
        const slots = target.equip?.slots ?? {};
        const armors = Object.values(slots).filter((it) => it && it.group === 'Armor');
        if (armors.length > 0) {
          const piece = armors[Math.floor(Math.random() * armors.length)];
          if (piece) {
            if (typeof api.items?.lowerCondition === 'function') {
              api.items.lowerCondition(piece, 25, { owner: target });
            } else if (piece.currentCondition !== undefined) {
              piece.currentCondition = Math.max(0, piece.currentCondition - 25);
            }
            api.ui.notify('Adamantium crushed enemy armor!');
          }
        } else if (Array.isArray(target.armorValues) && target.armorValues.length > 0) {
          const idx = Math.floor(Math.random() * target.armorValues.length);
          target.armorValues[idx] = Math.min(100, (target.armorValues[idx] ?? 0) + 2);
          api.ui.notify('Adamantium crushed enemy armor!');
        }
      }
    }

    // 7 = Ebony material (Stamina siphon: drain from living target and restore to player)
    if (weapon.material === 7 && hit && damage > 0 && target) {
      const drain = Number.isFinite(matCfg.staminaDrainOnHit) ? matCfg.staminaDrainOnHit : 10;
      const isLiving = typeof api.entities?.classify === 'function' ? api.entities.classify(target).isLiving : true;
      if (isLiving) {
        if (target.fatigue !== undefined && target.fatigue > 0) {
          const fatScale = (target.maxFatigue ?? target.fatigue) > 200 ? 64 : 1;
          target.fatigue = Math.max(0, target.fatigue - drain * fatScale);
        }
        api.player.restoreFatigue(drain);
        api.ui.notify('Ebony siphons stamina!');
      }
    }
  });

  // Process wall clank
  api.events.on('weaponWallClank', () => {
    api.ui.notify('Your weapon struck the stone wall! Watch your swings in narrow corridors.');
  });
}
