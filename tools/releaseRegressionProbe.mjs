import { isMain } from './lib/isMain.mjs';
import {
  bootWorldPage,
  createCheckLedger,
  dismissNoticesAndDialogs,
  runDebugConsoleCommand,
  startLiveSession,
  waitFrames,
} from './lib/liveE2e.mjs';

const EXT_QUERY = '/play/?world&shot&play&region=Daggerfall&loc=Arkbridge&class=1&novideo&nofoes&grass=off&skin=enhanced';
const HOLD_QUERY = '/play/?world&shot&play&class=1&novideo&grass=off&skin=enhanced';

export async function runReleaseRegressionProbe({ port = 5231, shotsDir = process.env.SHOTS?.trim() || null } = {}) {
  const { check, summary } = createCheckLedger();
  const session = await startLiveSession({ port, requireArena2: true, shotsDir });

  try {
    // 1. Exterior checks: #1 (conjuration save), #5 (MW Bestiary minMetalToHit), #13 (F1 + F11 QuickLoad reset)
    const { context: ctx1, page: p1 } = await session.openPage({ viewport: { width: 1280, height: 800 } });
    await bootWorldPage(p1, `${session.baseUrl}${EXT_QUERY}`, { label: 'ext-boot' });

    await runDebugConsoleCommand(p1, 'conjure_spells');
    await p1.evaluate(async () => {
      const { playerEntity } = await import('/src/characters/playerEntity.js');
      const { conjureBoundWeapon } = await import('/src/systems/skills/builtinConjuration.js');
      const { worldMinutes } = await import('/src/systems/worldTick.js');
      conjureBoundWeapon(playerEntity, 1, { nowMinutes: worldMinutes(), rounds: 10 });
    });
    await waitFrames(p1, 2);

    // QuickSave (F5) must NOT clear playerEntity.conjuration (clear any quest/tutorial notice first so F5 actually saves)
    await dismissNoticesAndDialogs(p1, { label: 'ext-pre-f5' });
    await p1.keyboard.press('F5');
    await p1.waitForTimeout(400);
    const conjAfterSave = await p1.evaluate(async () => {
      const { playerEntity } = await import('/src/characters/playerEntity.js');
      const { quickLoadSlot } = await import('/src/systems/save/saveSlots.js');
      const snap = quickLoadSlot(playerEntity.name, undefined, playerEntity.characterId ?? null);
      return {
        uid: playerEntity.conjuration?.boundWeaponUid ?? null,
        hasSnap: Boolean(snap),
      };
    });
    check(
      '#1 QuickSave preserves playerEntity.conjuration',
      typeof conjAfterSave.uid === 'string' && conjAfterSave.uid.length > 0 && conjAfterSave.hasSnap,
      `boundWeaponUid=${conjAfterSave.uid} hasSnap=${conjAfterSave.hasSnap}`,
    );

    // #13 F1 Tactical Pause -> F9 QuickLoad must clear Tactical Pause (run before spawning hostile foes)
    await dismissNoticesAndDialogs(p1, { label: 'ext-pre-f1' });
    await p1.evaluate(() => {
      if (document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
    });
    await waitFrames(p1, 2);
    await p1.keyboard.press('F1');
    await p1.waitForTimeout(200);
    const pauseDiag = await p1.evaluate(async () => {
      const { isTacticalPaused } = await import('/src/player/tacticalPause.js');
      const { overlayOpen } = await import('/src/ui/enhanced/enhancedOverlays.js');
      return {
        paused: isTacticalPaused(),
        overlayOpen: overlayOpen(),
        activeTag: document.activeElement?.tagName ?? null,
        noticeText: document.querySelector('#enhanced-notice')?.textContent?.trim()?.slice(0, 120) ?? '',
        dlgText: document.querySelector('.dlg-shell')?.textContent?.trim()?.slice(0, 120) ?? '',
      };
    });
    const pausedBeforeLoad = pauseDiag.paused;
    await p1.keyboard.press('F9');
    await p1
      .waitForFunction(
        async () => {
          const { isTacticalPaused } = await import('/src/player/tacticalPause.js');
          return !isTacticalPaused();
        },
        null,
        { timeout: 5000 },
      )
      .catch(() => {});
    const pausedAfterLoad = await p1.evaluate(async () => {
      const { isTacticalPaused } = await import('/src/player/tacticalPause.js');
      return isTacticalPaused();
    });
    check(
      '#13 QuickLoad clears Tactical Pause',
      pausedBeforeLoad === true && pausedAfterLoad === false,
      `before=${pausedBeforeLoad} after=${pausedAfterLoad} overlayOpen=${pauseDiag.overlayOpen} activeTag=${pauseDiag.activeTag} notice="${pauseDiag.noticeText}" dlg="${pauseDiag.dlgText}"`,
    );

    // #5 spawnfoe 300 (Clannfear) has 0-indexed Silver minMetalToHit === 2
    await runDebugConsoleCommand(p1, 'spawnfoe 300');
    await waitFrames(p1, 4);
    const clannfearMetal = await p1.evaluate(async () => {
      const { MW_BESTIARY_ENTRIES } = await import('/src/systems/mwBestiary/mwBestiaryData.js');
      return MW_BESTIARY_ENTRIES.find((c) => c.key === 'clannfear')?.basics?.minMetalToHit ?? null;
    });
    check('#5 Clannfear minMetalToHit === 2 (Silver)', clannfearMetal === 2, `minMetalToHit=${clannfearMetal}`);
    await ctx1.close();

    // 2. Privateer's Hold dungeon checks: #2 (F1 keeps HUD visible), #3 (F6 opens dungeon Bestiary pause)
    const { context: ctx2, page: p2 } = await session.openPage({ viewport: { width: 1280, height: 800 } });
    await bootWorldPage(p2, `${session.baseUrl}${HOLD_QUERY}`, { label: 'hold-boot' });
    await waitFrames(p2, 4);

    await p2.keyboard.press('F1');
    await waitFrames(p2, 4);
    const hudDuringF1 = await p2.evaluate(async () => {
      const { isTacticalPaused } = await import('/src/player/tacticalPause.js');
      const el = document.querySelector('.hud');
      return {
        tacticalPaused: isTacticalPaused(),
        hudFound: el !== null,
        hudHidden: el ? el.hidden : true,
        hudDisplay: el ? getComputedStyle(el).display : 'missing',
      };
    });
    check(
      '#2 Dungeon F1 keeps Enhanced HUD visible',
      hudDuringF1.tacticalPaused === true && hudDuringF1.hudFound && !hudDuringF1.hudHidden && hudDuringF1.hudDisplay !== 'none',
      JSON.stringify(hudDuringF1),
    );

    await p2.keyboard.press('F1');
    await waitFrames(p2, 2);
    // Look down slightly or press F6 against wall -> opens dungeon Pause at Bestiary
    await p2.keyboard.press('F6');
    await p2.waitForTimeout(300);
    const bestiaryOpen = await p2.evaluate(() => {
      const pause = document.querySelector('#enhanced-pause');
      return !!pause && getComputedStyle(pause).display !== 'none';
    });
    check('#3 Dungeon F6 opens Bestiary pause menu', bestiaryOpen, `pauseVisible=${bestiaryOpen}`);
    await ctx2.close();

    const res = summary('Release Regression Probe');
    if (res.failed > 0) process.exitCode = 1;
    return res;
  } finally {
    await session.close();
  }
}

if (isMain(import.meta.url)) {
  runReleaseRegressionProbe().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
