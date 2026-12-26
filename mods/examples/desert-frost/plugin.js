function init(api) {
  api.events.on('worldTick', (evt) => {
    const isNight = api.world.isNight();
    const isInterior = api.world.isInterior();
    const biome = api.world.getCurrentBiome();
    const deltaMin = evt?.deltaMinutes;
    if (Number.isFinite(deltaMin) && (deltaMin <= 0 || deltaMin > 120)) return;

    if (isNight && !isInterior && (biome === 'desert' || biome === 'mountain')) {
      if (!api.player.hasEffect('resistFrost') && !api.player.hasEffect('climateWard') && (api.world.getWarmth?.() ?? 0) < 10) {
        const baseDrain = Number(api.settings?.get?.('frostFatigueDrain')) || 5;
        const stepMult = Number.isFinite(deltaMin) ? Math.max(1, Math.min(4, Math.round(deltaMin / 5))) : 1;
        api.player.damageFatigue(baseDrain * stepMult);
        const coldCount = (api.storage.get('freezeTicks', 0)) + 1;
        api.storage.set('freezeTicks', coldCount);

        if (api.settings?.get?.('enableAlerts') !== false && coldCount % 6 === 1) {
          api.ui.notify('The freezing night wind bites at your skin! Seek shelter or warmth.');
        }
      }
    }
  });
}

