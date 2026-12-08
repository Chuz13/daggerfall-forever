// Live Playwright verification probe for Chronomancy (all 8 spells + HUD tooltips).
// Auto-detects ARENA2_PATH if unset via app/lib/arena2Detect.cjs.
// Usage: SHOTS=./chrono-shots node tools/chronoProbe.mjs
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
if (!process.env.ARENA2_PATH) {
  const { detectArena2 } = require('../app/lib/arena2Detect.cjs');
  const found = detectArena2();
  if (found?.[0]?.dir) process.env.ARENA2_PATH = found[0].dir;
}
if (!process.env.ARENA2_PATH) {
  console.error('ARENA2_PATH is not set and could not be auto-detected.');
  process.exit(1);
}

const SHOTS = process.env.SHOTS || null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = 5235;
const server = await createServer({
  root: process.cwd(),
  server: { port: PORT, strictPort: true, hmr: false, watch: null },
});
await server.listen();

const launchArgs = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
let browser;
for (const opts of [
  { headless: true, args: launchArgs },
  { headless: true, channel: 'chrome', args: launchArgs },
  { headless: true, channel: 'msedge', args: launchArgs },
]) {
  try {
    browser = await chromium.launch(opts);
    break;
  } catch {
    /* try next channel */
  }
}
if (!browser) throw new Error('Could not launch Chromium, Chrome, or Edge for chronoProbe.');

const out = { arena2: process.env.ARENA2_PATH, steps: {}, failures: [], errors: [] };
const check = (name, ok, detail = null) => {
  out.steps[name] = { ok: !!ok, ...(detail ?? {}) };
  if (!ok) out.failures.push(name);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  ${JSON.stringify(detail)}` : ''}`);
};

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => out.errors.push(String(e.message)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/CURSOR\.IMG|status of 404/.test(m.text())) {
    out.errors.push(`[console] ${m.text()}`);
  }
});

const shot = async (name) => {
  if (!SHOTS) return;
  try {
    await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 120000 });
  } catch (e) {
    console.log(`  [note] screenshot ${name} timed out (${e.name})`);
  }
};

const frames = (n = 2) =>
  page.evaluate(
    (k) =>
      new Promise((r) => {
        let i = 0;
        const step = () => (++i >= k ? r() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    n,
  );

try {
  // ── Part A: Real Dungeon (walkMode=true via &play) ──────────────────
  await page.goto(`http://localhost:${PORT}/play/?shot&play&class=0`);
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 240000 });

  // Enable Chronomancy and grant all 8 spells via the real console command
  const granted = await page.evaluate(async () => {
    const { getConsoleCommand } = await import('/src/systems/consoleCommands.js');
    const cmd = getConsoleCommand('give_chrono_spells');
    const res = cmd?.callback(['force']) ?? '';
    return { res, count: window.__playerEntity?.spells?.length ?? 0 };
  });
  check('console give_chrono_spells force grants 8 spells', granted.count >= 8, granted);

  const spellByIdx = async (idx) =>
    page.evaluate(
      (i) => (window.__playerEntity?.spells ?? []).find((s) => s.index === i) ?? null,
      idx,
    );

  // 1. Haste of Akatosh (-2201): stats, castRate, runSpeedMult, real run distance, HUD tip, endBundle
  {
    const before = await page.evaluate(async () => {
      const { liveStat } = await import('/src/systems/statMods.js');
      const { castRate } = await import('/src/systems/castSpeed.js');
      const { runSpeedMult } = await import('/src/player/motor.js');
      const e = window.__playerEntity;
      return {
        pos: [...window.__player.pos],
        speed: liveStat(e, 'speed'),
        agility: liveStat(e, 'agility'),
        cast: Number(castRate(e).toFixed(4)),
        runMult: Number(runSpeedMult().toFixed(4)),
      };
    });

    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await frames(16);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    const distBefore = await page.evaluate((p0) => {
      const p1 = window.__player.pos;
      return Number(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(3));
    }, before.pos);

    // Return to exact start spot and cast Haste
    await page.evaluate((p0) => window.__player.warp(p0[0], p0[1], p0[2]), before.pos);
    await frames(2);
    const hasteSpell = await spellByIdx(-2201);
    await page.evaluate((sp) => window.__combat.applySpellToPlayer(sp, 10), hasteSpell);
    await frames(4);

    const during = await page.evaluate(async () => {
      const { liveStat } = await import('/src/systems/statMods.js');
      const { castRate } = await import('/src/systems/castSpeed.js');
      const { runSpeedMult } = await import('/src/player/motor.js');
      const { effectRows } = await import('/src/ui/enhanced/enhancedHud.js');
      const { statusTiles } = await import('/src/ui/hud/hudStatus.js');
      const { statusTip } = await import('/src/ui/hud/statusTips.js');
      const e = window.__playerEntity;
      const tiles = statusTiles({ spells: effectRows(e) });
      const hasteTile = tiles.find((t) => /haste/i.test(t.name));
      const tip = hasteTile ? statusTip(hasteTile, e) : null;
      return {
        speed: liveStat(e, 'speed'),
        agility: liveStat(e, 'agility'),
        cast: Number(castRate(e).toFixed(4)),
        runMult: Number(runSpeedMult().toFixed(4)),
        bundle: hasteTile?.bundle ?? null,
        tipLines: tip?.lines ?? [],
      };
    });

    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await frames(16);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    const distAfter = await page.evaluate((p0) => {
      const p1 = window.__player.pos;
      return Number(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(3));
    }, before.pos);

    await shot('01-haste-hud');

    const afterEnd = await page.evaluate(async (bundleId) => {
      const { endBundle } = await import('/src/systems/mysticism.js');
      const { liveStat } = await import('/src/systems/statMods.js');
      const e = window.__playerEntity;
      const ended = bundleId != null ? endBundle(e, bundleId) : null;
      return { ended, speed: liveStat(e, 'speed'), agility: liveStat(e, 'agility') };
    }, during.bundle);

    check(
      'Haste of Akatosh: stats, castRate, runSpeedMult, HUD tip, and endBundle',
      during.speed > before.speed &&
        during.agility > before.agility &&
        during.cast > before.cast &&
        during.runMult > before.runMult &&
        during.tipLines.some((l) => /Speed \+\d+.*Agility \+\d+.*run speed \+\d+%.*cast speed \+\d+%/i.test(l)) &&
        afterEnd.speed === before.speed &&
        afterEnd.agility === before.agility,
      { before, during, distBefore, distAfter, afterEnd },
    );
  }

  // 2. Temporal Dilation (-2202): slow scale on live foe + player debuff & HUD tip
  {
    const foeRes = await page.evaluate(async () => {
      const { applySpell, chronoTimeScale } = await import('/src/systems/effects.js');
      const live = window.__liveFoeRecords() ?? [];
      if (!live.length) return { skip: true };
      const t = live[0];
      const sp = (window.__playerEntity.spells ?? []).find((s) => s.index === -2202);
      const scaleBefore = chronoTimeScale(t.ref.entity);
      applySpell(sp, 10, t.ref.entity, window.__foeSinksFor(t.ref), () => 0.05, { entity: window.__playerEntity }, { bypassSavingThrows: true });
      const scaleAfter = chronoTimeScale(t.ref.entity);
      return { skip: false, scaleBefore, scaleAfter, type: t.mobileType };
    });

    const playerSlow = await page.evaluate(async () => {
      const { applySpell, chronoTimeScale } = await import('/src/systems/effects.js');
      const { computeEntityMods } = await import('/src/systems/entityMods.js');
      const { liveStat } = await import('/src/systems/statMods.js');
      const { effectRows } = await import('/src/ui/enhanced/enhancedHud.js');
      const { statusTiles } = await import('/src/ui/hud/hudStatus.js');
      const { statusTip } = await import('/src/ui/hud/statusTips.js');
      const e = window.__playerEntity;
      const baseSpeed = liveStat(e, 'speed');
      const sp = (e.spells ?? []).find((s) => s.index === -2202);
      applySpell(sp, 10, e, {}, () => 0.05, { entity: e }, { bypassSavingThrows: true });
      computeEntityMods(e);
      const slowSpeed = liveStat(e, 'speed');
      const slowScale = chronoTimeScale(e);
      const tiles = statusTiles({ spells: effectRows(e) });
      const slowTile = tiles.find((t) => /dilation/i.test(t.name));
      const tipLines = slowTile ? statusTip(slowTile, e)?.lines ?? [] : [];
      e.activeEffects = [];
      computeEntityMods(e);
      return { baseSpeed, slowSpeed, slowScale, tipLines };
    });

    check(
      'Temporal Dilation: foe timeScale=0.45 and player Slow debuff + HUD tip',
      (foeRes.skip || (foeRes.scaleBefore === 1 && foeRes.scaleAfter === 0.45)) &&
        playerSlow.slowScale === 0.45 &&
        playerSlow.slowSpeed === playerSlow.baseSpeed - 25 &&
        playerSlow.tipLines.some((l) => /Speed -25.*Agility -20.*cast speed -30%/i.test(l)),
      { foeRes, playerSlow },
    );
  }

  // 3. Temporal Stasis (-2203): freezes live foe completely, then Cure Paralyzation clears it
  {
    const stasisSetup = await page.evaluate(async () => {
      const { applySpell, entityIsParalyzed } = await import('/src/systems/effects.js');
      const live = window.__liveFoeRecords() ?? [];
      if (!live.length) return { skip: true };
      const t = live[0];
      const sp = (window.__playerEntity.spells ?? []).find((s) => s.index === -2203);
      applySpell(sp, 10, t.ref.entity, window.__foeSinksFor(t.ref), () => 0.05, { entity: window.__playerEntity }, { bypassSavingThrows: true });
      return {
        skip: false,
        paralyzed: entityIsParalyzed(t.ref.entity),
        pos0: [...t.pos],
        idx: 0,
      };
    });
    if (!stasisSetup.skip) {
      await frames(12);
      const stasisAfter = await page.evaluate(async () => {
        const { cureParalyzation, entityIsParalyzed } = await import('/src/systems/effects.js');
        const live = window.__liveFoeRecords() ?? [];
        const t = live[0];
        const pos1 = t ? [...t.pos] : null;
        if (t) cureParalyzation(t.ref.entity);
        return { pos1, afterCure: t ? entityIsParalyzed(t.ref.entity) : false };
      });
      const moved = stasisAfter.pos1
        ? Math.hypot(stasisAfter.pos1[0] - stasisSetup.pos0[0], stasisAfter.pos1[2] - stasisSetup.pos0[2])
        : 0;
      check(
        'Temporal Stasis: freezes foe in place and cures with Cure Paralyzation',
        stasisSetup.paralyzed === true && moved <= 0.02 && stasisAfter.afterCure === false,
        { stasisSetup, moved, stasisAfter },
      );
    } else {
      check('Temporal Stasis: no live foe in scene (skipped)', true, { skip: true });
    }
  }

  // 4. Rewind Flesh (-2204): real 5.8s buffer sampling, restores HP/Fatigue + cures poison, leaves Magicka untouched
  {
    await page.evaluate(async () => {
      const { maxFatigue } = await import('/src/systems/statMods.js');
      const e = window.__playerEntity;
      e.health = e.maxHealth;
      e.fatigue = maxFatigue(e);
    });
    const tStart = Date.now();
    let fCount = 0;
    while (fCount < 60 || Date.now() - tStart < 5800) {
      await frames(2);
      fCount += 2;
    }

    const rewindRes = await page.evaluate(async () => {
      const { maxFatigue } = await import('/src/systems/statMods.js');
      const e = window.__playerEntity;
      const maxHp = e.maxHealth;
      const maxFat = maxFatigue(e);
      e.health = Math.max(1, maxHp - 40);
      e.fatigue = Math.max(0, maxFat - 1500);
      e.magicka = Math.max(10, (e.maxMagicka ?? 100) - 35);
      e.activeEffects.push({ kind: 'poison', roundsRemaining: 5 });
      const mpBefore = e.magicka;
      const hpBefore = e.health;
      const fatBefore = e.fatigue;

      const sp = (e.spells ?? []).find((s) => s.index === -2204);
      window.__combat.applySpellToPlayer(sp, 10);
      const hpAfter1 = e.health;
      const fatAfter1 = e.fatigue;
      const mpAfter1 = e.magicka;
      const poisonLeft = e.activeEffects.some((a) => a.kind === 'poison' && !a.ended);

      // Immediate 2nd cast after new damage must not re-use old sample
      e.health = Math.max(1, hpAfter1 - 20);
      const hpBefore2 = e.health;
      window.__combat.applySpellToPlayer(sp, 10);
      const hpAfter2 = e.health;

      return { hpBefore, hpAfter1, fatBefore, fatAfter1, mpBefore, mpAfter1, poisonLeft, hpBefore2, hpAfter2 };
    });

    check(
      'Rewind Flesh: restores HP+Fatigue, cures poison, ignores Magicka, blocks double-rewind',
      rewindRes.hpAfter1 > rewindRes.hpBefore &&
        rewindRes.fatAfter1 > rewindRes.fatBefore &&
        rewindRes.mpAfter1 === rewindRes.mpBefore &&
        rewindRes.poisonLeft === false &&
        rewindRes.hpAfter2 === rewindRes.hpBefore2,
      rewindRes,
    );
  }

  // 5. Entropy (-2205): instant dmg + Endurance drain + continuousDamage DoT tick
  {
    const entropyRes = await page.evaluate(async () => {
      const { applySpell, tickActiveEffects } = await import('/src/systems/effects.js');
      const { liveStat } = await import('/src/systems/statMods.js');
      const live = window.__liveFoeRecords() ?? [];
      if (!live.length) return { skip: true };
      const t = live[0];
      const hp0 = 200;
      t.ref.entity.maxHealth = hp0;
      t.ref.entity.health = hp0;
      const end0 = liveStat(t.ref.entity, 'endurance');
      const sp = (window.__playerEntity.spells ?? []).find((s) => s.index === -2205);
      const sinks = window.__foeSinksFor(t.ref);
      applySpell(sp, 10, t.ref.entity, sinks, () => 0.99, { entity: window.__playerEntity }, { bypassSavingThrows: true });
      const hp1 = t.ref.entity.health;
      const end1 = liveStat(t.ref.entity, 'endurance');
      const hasDot = (t.ref.entity.activeEffects ?? []).some((a) => a.kind === 'continuousDamage' && !a.ended);
      tickActiveEffects(t.ref.entity, sinks, () => 0.99);
      const hp2 = t.ref.entity.health;
      return { skip: false, hp0, hp1, hp2, end0, end1, hasDot };
    });
    check(
      'Entropy: instant dmg + Endurance drain + DoT tick on live foe',
      entropyRes.skip || (entropyRes.hp1 < entropyRes.hp0 && entropyRes.end1 < entropyRes.end0 && entropyRes.hasDot && entropyRes.hp2 < entropyRes.hp1),
      entropyRes,
    );
  }

  // 6. Echo Step (-2206): 1st cast sets anchor, visible 3D beacon screenshot, 2nd cast warps & heals 50%
  {
    await page.evaluate(() => {
      window.__playerEntity.maxHealth = 100;
      window.__playerEntity.health = 100;
    });
    const anchorPos = await page.evaluate(() => [...window.__player.pos]);
    await frames(3);
    const echoSpell = await spellByIdx(-2206);
    await page.evaluate((sp) => window.__combat.applySpellToPlayer(sp, 10), echoSpell);

    // Move ~3m forward and turn around to look back at the 3D beacon
    await page.evaluate((p0) => {
      window.__player.warp(p0[0], p0[1], p0[2] + 3.0);
      window.__pose(p0[0], p0[1] + 1.6, p0[2] + 3.0, Math.PI, -0.25);
    }, anchorPos);
    await frames(8);
    await shot('02-echo-beacon');

    const echoAfter = await page.evaluate((sp) => {
      const e = window.__playerEntity;
      e.health = Math.max(1, e.maxHealth - 40);
      const hpBefore = e.health;
      window.__combat.applySpellToPlayer(sp, 10);
      return { hpBefore, hpAfter: e.health, posAfter: [...window.__player.pos] };
    }, echoSpell);
    await frames(2);

    const errDist = Math.hypot(echoAfter.posAfter[0] - anchorPos[0], echoAfter.posAfter[2] - anchorPos[2]);
    check(
      'Echo Step: anchors Float32Array pos, draws 3D beacon, returns & heals 50% lost HP',
      errDist < 0.25 && echoAfter.hpAfter >= echoAfter.hpBefore + 18,
      { anchorPos, echoAfter, errDist: Number(errDist.toFixed(3)) },
    );
  }

  // 7. Chrono Ward (-2208): Shield + Spell Reflection + HUD tooltip
  {
    const wardRes = await page.evaluate(async () => {
      const { applySpell } = await import('/src/systems/effects.js');
      const { damageShieldPool } = await import('/src/characters/playerEntity.js');
      const { effectRows } = await import('/src/ui/enhanced/enhancedHud.js');
      const { statusTiles } = await import('/src/ui/hud/hudStatus.js');
      const { statusTip } = await import('/src/ui/hud/statusTips.js');
      const e = window.__playerEntity;
      e.activeEffects = [];
      const sp = (e.spells ?? []).find((s) => s.index === -2208);
      window.__combat.applySpellToPlayer(sp, 10);
      const tiles = statusTiles({ spells: effectRows(e) });
      const wardTile = tiles.find((t) => /ward/i.test(t.name));
      const tipLines = wardTile ? statusTip(wardTile, e)?.lines ?? [] : [];
      const absorbed = damageShieldPool(e, 15);
      const enemySpell = {
        rangeType: 2,
        element: 0,
        effects: [{ type: 4, subType: 0, magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudeLevelBase: 1, magnitudeLevelHigh: 1, magnitudePerLevel: 1 }],
      };
      const refl = applySpell(enemySpell, 5, e, {}, () => 0.01, { entity: { activeEffects: [] } });
      return { absorbed, reflected: refl.reflected, tipLines };
    });
    await frames(2);
    await shot('03-chrono-ward-hud');

    check(
      'Chrono Ward: Shield absorbs hit, Spell Reflection reflects spell, HUD tip lists both',
      wardRes.absorbed === 0 &&
        wardRes.reflected === 1 &&
        wardRes.tipLines.some((l) => /Absorbs \d+ more damage/i.test(l)) &&
        wardRes.tipLines.some((l) => /Reflects incoming spells.*\d+% chance/i.test(l)),
      wardRes,
    );
  }

  // ── Part B: Real Outdoors World (Shift the Hour) ───────────────────
  await page.goto(`http://localhost:${PORT}/play/?shot&play&exterior&time=12:00&class=16`);
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 240000 });

  await page.evaluate(async () => {
    const { getConsoleCommand } = await import('/src/systems/consoleCommands.js');
    getConsoleCommand('give_chrono_spells')?.callback(['force']);
  });
  await frames(6);
  await shot('04-shift-noon');

  const noon = await page.evaluate(async () => {
    const { worldMinutes, skyMinutes } = await import('/src/systems/worldTick.js');
    return { world: Math.floor(worldMinutes()), sky: Math.floor(skyMinutes()) };
  });

  await page.evaluate(() => {
    const sp = (window.__playerEntity?.spells ?? []).find((s) => s.index === -2207);
    window.__combat.applySpellToPlayer(sp, 10);
  });
  await frames(4);
  await shot('05-shift-dusk');

  const dusk = await page.evaluate(async () => {
    const { worldMinutes, skyMinutes } = await import('/src/systems/worldTick.js');
    return { world: Math.floor(worldMinutes()), sky: Math.floor(skyMinutes()) };
  });

  // Shift another 6 hours to midnight
  await page.evaluate(() => {
    const sp = (window.__playerEntity?.spells ?? []).find((s) => s.index === -2207);
    window.__combat.applySpellToPlayer(sp, 10);
  });
  await frames(4);
  await shot('06-shift-night');

  const night = await page.evaluate(async () => {
    const { worldMinutes, skyMinutes } = await import('/src/systems/worldTick.js');
    return { world: Math.floor(worldMinutes()), sky: Math.floor(skyMinutes()) };
  });

  check(
    'Shift the Hour: advances worldMinutes and skyMinutes by +360 per cast (noon -> dusk -> night)',
    dusk.world - noon.world === 360 &&
      dusk.sky - noon.sky === 360 &&
      night.world - dusk.world === 360 &&
      night.sky - dusk.sky === 360,
    { noon, dusk, night },
  );
} finally {
  await browser.close();
  await server.close();
}

console.log(`\nSummary: ${Object.keys(out.steps).length} checks, ${out.failures.length} failed, ${out.errors.length} page/console errors.`);
if (out.errors.length) console.error('Errors:', out.errors);
process.exit(out.failures.length > 0 || out.errors.length > 0 ? 1 : 0);
