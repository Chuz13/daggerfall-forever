// Live Playwright verification probe for the Blood Magic mod (all 8 spells, Spellmaker, Spellbook HP cost, HUD tooltips, teardown).
// Auto-detects ARENA2_PATH if unset via app/lib/arena2Detect.cjs.
// Usage: SHOTS=./blood-shots node tools/bloodMagicProbe.mjs
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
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

// Read real Blood Magic mod files from mods/examples/blood-magic/
const modDir = path.resolve('mods/examples/blood-magic');
const modManifest = JSON.parse(readFileSync(path.join(modDir, 'manifest.json'), 'utf8'));
const modFiles = {};
for (const fname of readdirSync(modDir)) {
  if (fname === 'manifest.json') continue;
  const full = path.join(modDir, fname);
  if (statSync(full).isFile()) {
    modFiles[fname] = readFileSync(full, 'utf8');
  }
}

const PORT = 5236;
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
if (!browser) throw new Error('Could not launch Chromium, Chrome, or Edge for bloodMagicProbe.');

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
  await page.goto(`http://localhost:${PORT}/play/?shot&play&class=0`);
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 240000 });

  // 1. Load Blood Magic mod into live runtime
  const loaded = await page.evaluate(
    async ({ manifest, files }) => {
      const { registerVirtualMod, discoverMods } = await import('/src/systems/mods/modRegistry.js');
      const { syncModData, getModOfferedSpells } = await import('/src/systems/mods/modDataSync.js');
      const { loadActiveModPlugins, getAllPluginErrors } = await import('/src/systems/mods/modPluginLoader.js');
      const { setModApiContext } = await import('/src/systems/mods/modPluginApi.js');
      const { isSkillRegistered, isSkillActive, getSkillDef } = await import('/src/systems/skills.js');
      const { spellMakerGroups, spellMakerSubgroups } = await import('/src/systems/spell/spellEffects.js');

      setModApiContext({ player: window.__playerEntity });
      registerVirtualMod({ ...manifest, enabled: true }, files);
      discoverMods();
      syncModData();
      await loadActiveModPlugins();

      const def = getSkillDef('blood-magic:hemomancy');
      const groups = spellMakerGroups(window.__playerEntity);
      const subs = spellMakerSubgroups('Blood Magic', window.__playerEntity);
      const offered = getModOfferedSpells().filter((s) => s.customSchool === 'blood-magic:hemomancy');
      return {
        errors: getAllPluginErrors(),
        registered: isSkillRegistered('blood-magic:hemomancy'),
        active: isSkillActive('blood-magic:hemomancy'),
        attr: def?.primaryAttribute ?? null,
        hasGroup: groups.includes('Blood Magic'),
        subCount: subs.length,
        offeredCount: offered.length,
      };
    },
    { manifest: modManifest, files: modFiles },
  );
  check(
    'mod load: skill, Spellmaker 6 effects, 8 vendor spells, zero plugin errors',
    Object.keys(loaded.errors).length === 0 &&
      loaded.registered &&
      loaded.active &&
      loaded.attr === 'end' &&
      loaded.hasGroup &&
      loaded.subCount === 6 &&
      loaded.offeredCount === 8,
    loaded,
  );

  // 2. Console commands + Spellbook effectWords & castPayment formatting
  const bookCheck = await page.evaluate(async () => {
    const { getConsoleCommand } = await import('/src/systems/consoleCommands.js');
    const { spellEffects } = await import('/src/ui/spellbookWindow.js');
    const { effectWords } = await import('/src/ui/enhanced/enhancedSpellbook.js');
    const { resolveCastPayment } = await import('/src/systems/spell/castPayment.js');
    const { calculateCastCost } = await import('/src/systems/spellcost.js');

    const grantRes = getConsoleCommand('bloodspells')?.callback([]) ?? '';
    const statusRes = getConsoleCommand('bloodstatus')?.callback([]) ?? '';
    const bmSpells = (window.__playerEntity?.spells ?? []).filter((s) => s.customSchool === 'blood-magic:hemomancy');
    let badWords = 0;
    for (const sp of bmSpells) {
      for (const ef of spellEffects(sp)) {
        const w = effectWords(ef);
        if (!w || !w.group || /not found/i.test(w.group)) badWords++;
      }
    }
    const bloodletting = bmSpells.find((s) => s.index === 9201);
    const lash = bmSpells.find((s) => s.index === 9202);
    const payBloodletting = resolveCastPayment(window.__playerEntity, bloodletting, calculateCastCost(bloodletting, window.__playerEntity).sp);
    const payLash = resolveCastPayment(window.__playerEntity, lash, calculateCastCost(lash, window.__playerEntity).sp);
    return {
      grantRes,
      statusRes,
      count: bmSpells.length,
      badWords,
      payBloodletting,
      payLash,
    };
  });
  check(
    'console bloodspells + Spellbook words + HP/hybrid castPayment labels',
    bookCheck.count === 8 &&
      bookCheck.badWords === 0 &&
      bookCheck.payBloodletting.custom &&
      bookCheck.payBloodletting.magicka === 0 &&
      bookCheck.payBloodletting.health > 0 &&
      /HP/.test(bookCheck.payBloodletting.label ?? '') &&
      bookCheck.payLash.custom &&
      bookCheck.payLash.health > 0,
    bookCheck,
  );

  // 3. Bloodletting (9201) via createPlayerMagic.readySpell + suicide guard
  const ritualRes = await page.evaluate(async () => {
    const { resolveCastPayment } = await import('/src/systems/spell/castPayment.js');
    const { calculateCastCost } = await import('/src/systems/spellcost.js');
    const { createPlayerMagic } = await import('/src/scenes/hostMagic.js');
    const e = window.__playerEntity;
    const sp = (e.spells ?? []).find((s) => s.index === 9201);
    const magic = createPlayerMagic({
      playerEntity: e,
      playerSinks: { heal: (n) => { e.health = Math.min(e.maxHealth, e.health + n); } },
      say: () => {},
      surfacePlayer: () => {},
      foes: () => [],
      foeSinks: () => ({}),
      absorbCtx: () => ({ inside: true, day: true }),
      castBusy: () => false,
      renderer: {},
      audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
      flatAnims: { add() {}, remove() {}, tick() {} },
      getTexture: async () => null,
    });
    e.health = 80;
    e.maxHealth = Math.max(e.maxHealth ?? 100, 100);
    e.magicka = 10;
    e.maxMagicka = Math.max(e.maxMagicka ?? 80, 80);
    e.fatigue = 100;
    const pay = resolveCastPayment(e, sp, calculateCastCost(sp, e).sp);
    const hpBefore = e.health;
    const mpBefore = e.magicka;
    const fpBefore = e.fatigue;
    const ok = magic.readySpell(sp);
    const hpAfter = e.health;
    const mpAfter = e.magicka;
    const fpAfter = e.fatigue;
    const usesAfter = e.customSkills?.['blood-magic:hemomancy']?.uses ?? 0;

    // Suicide guard: set HP == pay.health -> readySpell must refuse
    e.health = pay.health;
    const denied = magic.readySpell(sp);
    e.health = 100;
    return {
      ok,
      denied,
      hpPaid: hpBefore - hpAfter,
      expectedHp: pay.health,
      spGained: mpAfter - mpBefore,
      fpGained: fpAfter - fpBefore,
      usesAfter,
    };
  });
  check(
    'Bloodletting (9201): pays HP, restores SP+FP, tallies skill, enforces suicide guard',
    ritualRes.ok === true &&
      ritualRes.denied === false &&
      ritualRes.hpPaid === ritualRes.expectedHp &&
      ritualRes.spGained > 0 &&
      ritualRes.spGained / ritualRes.hpPaid <= 1.2 &&
      ritualRes.fpGained > 0 &&
      ritualRes.usesAfter >= 1,
    ritualRes,
  );

  // 4. Crimson Lash (9202) + Veinburst (9203) on live dungeon foe
  const comboRes = await page.evaluate(async () => {
    const { applySpell, tickActiveEffects } = await import('/src/systems/effects.js');
    const live = window.__liveFoeRecords() ?? [];
    const e = window.__playerEntity;
    const lash = (e.spells ?? []).find((s) => s.index === 9202);
    const burst = (e.spells ?? []).find((s) => s.index === 9203);
    const target = live[0]?.ref;
    const foe = target ? target.entity : { health: 200, maxHealth: 200, careerIndex: 1, activeEffects: [] };
    const sinks = target ? window.__foeSinksFor(target) : {};

    foe.maxHealth = 200;
    foe.health = 200;
    applySpell(burst, 10, foe, sinks, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    const cleanDmg = 200 - foe.health;

    foe.health = 200;
    applySpell(lash, 10, foe, sinks, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    const hasBleed = foe.activeEffects.some((a) => a.tags?.includes('bleed'));
    const hpAfterLash = foe.health;
    tickActiveEffects(foe, sinks, () => 0.99);
    const hpAfterTick = foe.health;

    foe.health = 200;
    applySpell(burst, 10, foe, sinks, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    const primedDmg = 200 - foe.health;

    return { liveFoe: Boolean(target), cleanDmg, hasBleed, hpAfterLash, hpAfterTick, primedDmg };
  });
  check(
    'Crimson Lash + Veinburst: DoT ticks and +60% bleed finisher on live foe',
    comboRes.hasBleed && comboRes.hpAfterTick < comboRes.hpAfterLash && comboRes.primedDmg > comboRes.cleanDmg,
    comboRes,
  );

  // 5. Sanguine Chain (9204): hop scaling + actual-HP leech
  const chainRes = await page.evaluate(async () => {
    const { applySpell } = await import('/src/systems/effects.js');
    const { scaleSpellForChainHop } = await import('/src/systems/spell/chainSpell.js');
    const e = window.__playerEntity;
    const chain = (e.spells ?? []).find((s) => s.index === 9204);
    const hop1 = scaleSpellForChainHop(chain, 1);
    e.maxHealth = 120;
    e.health = 60;
    const dummy = { health: 10, maxHealth: 10, careerIndex: 1, activeEffects: [] };
    applySpell(chain, 10, dummy, {}, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    return {
      hopScaled: hop1.effects[0].magnitudeBaseHigh < chain.effects[0].magnitudeBaseHigh,
      dummyHp: dummy.health,
      playerHp: e.health,
    };
  });
  check(
    'Sanguine Chain (9204): hop scaling and actual-HP leech',
    chainRes.hopScaled && chainRes.dummyHp === 0 && chainRes.playerHp === 65,
    chainRes,
  );

  // 6. Crimson Aegis (9205): cures bleed/poison, HUD tip, damageShieldPool, endBundle
  const aegisRes = await page.evaluate(async () => {
    const { applySpell } = await import('/src/systems/effects.js');
    const { damageShieldPool } = await import('/src/characters/playerEntity.js');
    const { endBundle } = await import('/src/systems/mysticism.js');
    const { effectRows } = await import('/src/ui/enhanced/enhancedHud.js');
    const { statusTiles } = await import('/src/ui/hud/hudStatus.js');
    const { statusTip } = await import('/src/ui/hud/statusTips.js');

    const e = window.__playerEntity;
    e.maxHealth = 120;
    e.health = 48;
    e.bleed = { left: 3, per: 2, next: 100 };
    e.activeEffects = [{ kind: 'poison', roundsRemaining: 3 }];
    const aegis = (e.spells ?? []).find((s) => s.index === 9205);
    applySpell(aegis, 10, e, {}, () => 0.5, { entity: e });

    const tiles = statusTiles({ spells: effectRows(e) });
    const tile = tiles.find((t) => /aegis/i.test(t.name));
    const tipLines = tile ? (statusTip(tile, e)?.lines ?? []) : [];
    const bleedCleared = e.bleed === null;
    const poisonCleared = !e.activeEffects.some((a) => a.kind === 'poison' && !a.ended);
    const absorbed = damageShieldPool(e, 10);
    const ended = tile?.bundle != null ? endBundle(e, tile.bundle) : null;
    return { bleedCleared, poisonCleared, absorbed, tipLines, ended };
  });
  await frames(2);
  check(
    'Crimson Aegis (9205): cures bleed+poison, HUD tip, absorbs hit, endBundle',
    aegisRes.bleedCleared &&
      aegisRes.poisonCleared &&
      aegisRes.absorbed === 0 &&
      aegisRes.tipLines.some((l) => /Crimson Aegis: absorbs \d+ more damage/i.test(l)) &&
      Boolean(aegisRes.ended),
    aegisRes,
  );

  // 7. Pact of the Crimson Vein (9206): Spell Power/Pierce, HUD tip, 0-SP HP castPayment, endBundle
  const pactRes = await page.evaluate(async () => {
    const { applySpell } = await import('/src/systems/effects.js');
    const { spellPowerMult, spellPierce } = await import('/src/systems/spell/spellPower.js');
    const { resolveCastPayment } = await import('/src/systems/spell/castPayment.js');
    const { endBundle } = await import('/src/systems/mysticism.js');
    const { effectRows } = await import('/src/ui/enhanced/enhancedHud.js');
    const { statusTiles } = await import('/src/ui/hud/hudStatus.js');
    const { statusTip } = await import('/src/ui/hud/statusTips.js');

    const e = window.__playerEntity;
    const foe = { health: 100, maxHealth: 100, careerIndex: 1 };
    const powerBefore = spellPowerMult(e, foe);
    const pierceBefore = spellPierce(e, foe);

    const pact = (e.spells ?? []).find((s) => s.index === 9206);
    applySpell(pact, 10, e, {}, () => 0.5, { entity: e });

    const powerAfter = spellPowerMult(e, foe);
    const pierceAfter = spellPierce(e, foe);
    e.magicka = 0;
    e.health = 100;
    const payZeroSp = resolveCastPayment(e, { name: 'Fireball', rangeType: 2, element: 0, effects: [{ type: 4, subType: 0 }] }, 20);
    const tiles = statusTiles({ spells: effectRows(e) });
    const tile = tiles.find((t) => /pact/i.test(t.name));
    const tipLines = tile ? (statusTip(tile, e)?.lines ?? []) : [];
    const ended = tile?.bundle != null ? endBundle(e, tile.bundle) : null;
    return { powerBefore, powerAfter, pierceBefore, pierceAfter, payZeroSp, tipLines, ended };
  });
  check(
    'Sanguine Pact (9206): raises Spell Power/Pierce, 0-SP HP fallback, HUD tip, endBundle',
    pactRes.powerAfter > pactRes.powerBefore &&
      pactRes.pierceAfter > pactRes.pierceBefore &&
      pactRes.payZeroSp.ok &&
      pactRes.payZeroSp.health === 20 &&
      pactRes.tipLines.some((l) => /Sanguine Pact/i.test(l)) &&
      Boolean(pactRes.ended),
    pactRes,
  );

  // 8. Exsanguinate (9207) & Heartrend Nova (9208)
  const aoeRes = await page.evaluate(async () => {
    const { applySpell } = await import('/src/systems/effects.js');
    const e = window.__playerEntity;
    const exsang = (e.spells ?? []).find((s) => s.index === 9207);
    const nova = (e.spells ?? []).find((s) => s.index === 9208);
    const foe = { health: 150, maxHealth: 150, careerIndex: 1, stats: { strength: 50, endurance: 50 }, activeEffects: [] };
    applySpell(exsang, 10, foe, {}, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    const hasBleed = foe.activeEffects.some((a) => a.tags?.includes('bleed'));
    const hasDrain = foe.activeEffects.some((a) => a.kind === 'drainAttribute');
    applySpell(nova, 10, foe, {}, () => 0.99, { entity: e }, { bypassSavingThrows: true });
    const hasSiphon = foe.activeEffects.some((a) => a.tags?.includes('siphon'));
    return { hasBleed, hasDrain, hasSiphon, foeHp: foe.health };
  });
  check(
    'Exsanguinate (9207) & Heartrend Nova (9208): multi-effect bleed, drain, burst & siphon',
    aoeRes.hasBleed && aoeRes.hasDrain && aoeRes.hasSiphon && aoeRes.foeHp < 150,
    aoeRes,
  );

  // 9. Clean teardown on mod disable
  const teardownRes = await page.evaluate(async () => {
    const { setModEnabled } = await import('/src/systems/mods/modRegistry.js');
    const { syncModData, getModOfferedSpells } = await import('/src/systems/mods/modDataSync.js');
    const { unloadModPlugins, loadActiveModPlugins } = await import('/src/systems/mods/modPluginLoader.js');
    const { isSkillRegistered } = await import('/src/systems/skills.js');
    const { effectByKey } = await import('/src/systems/spell/spellEffects.js');

    setModEnabled('blood-magic', false);
    unloadModPlugins();
    syncModData();
    await loadActiveModPlugins();
    return {
      skillStillRegistered: isSkillRegistered('blood-magic:hemomancy'),
      effectStillPresent: effectByKey('blood-magic:hemorrhage') !== null,
      offeredCount: getModOfferedSpells().filter((s) => s.customSchool === 'blood-magic:hemomancy').length,
    };
  });
  check(
    'clean teardown on disable: skill, effects, and vendor spells removed',
    !teardownRes.skillStillRegistered && !teardownRes.effectStillPresent && teardownRes.offeredCount === 0,
    teardownRes,
  );

  check('zero page/console errors during Blood Magic probe', out.errors.length === 0, { errors: out.errors });
} finally {
  await browser.close();
  await server.close();
}

console.log(`\nSummary: ${Object.keys(out.steps).length} checks, ${out.failures.length} failed, ${out.errors.length} page/console errors.`);
if (out.failures.length > 0 || out.errors.length > 0) {
  process.exitCode = 1;
}
