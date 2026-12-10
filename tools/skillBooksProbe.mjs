// Live Playwright E2E verification probe for Skill Books ("Scholarly Study").
// Usage: ARENA2_PATH=D:\Games\DFO\DaggerfallGameFiles\arena2 SHOTS=... node tools/skillBooksProbe.mjs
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

const PORT = 5237;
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
if (!browser) throw new Error('Could not launch Chromium, Chrome, or Edge for skillBooksProbe.');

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

const frames = (n = 3) =>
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

  // 1. Grant skill books via real console commands & verify item cards
  const granted = await page.evaluate(async () => {
    const { getConsoleCommand } = await import('/src/systems/consoleCommands.js');
    const { setPref } = await import('/src/systems/uiPrefs.js');
    const { skillBookCardLines, SKILL_BOOKS_PREF, SKILL_BOOK_HINTS_PREF } = await import('/src/systems/skillBooks.js');
    const { bookTitle } = await import('/src/systems/books.js');
    setPref(SKILL_BOOKS_PREF, 'balanced');
    setPref(SKILL_BOOK_HINTS_PREF, 'show');
    const cmd = getConsoleCommand('skillbooks');
    const r1 = cmd?.callback(['give', 'long']) ?? '';
    const r2 = cmd?.callback(['give', 'orcish']) ?? '';
    const r3 = cmd?.callback(['give', 'conjuration']) ?? '';
    const e = window.__playerEntity;
    const b4 = e.items.find((it) => it.group === 'Books' && it.message === 4);
    const b430 = e.items.find((it) => it.group === 'Books' && it.message === 430);
    return {
      r1,
      r2,
      r3,
      title4: bookTitle(4),
      title430: bookTitle(430),
      card4: b4 ? skillBookCardLines(b4, e) : [],
      card430: b430 ? skillBookCardLines(b430, e) : [],
    };
  });
  check(
    'console skillbooks give mints classic & custom books with valid titles & card lines',
    Boolean(granted.b4 !== null && granted.title4 && granted.title430 && granted.card4.length >= 2 && granted.card430.length >= 2),
    granted,
  );

  // 2. Open classic book #4 via real makeOpenBookHook and study via real DOM click
  const beforeClassic = await page.evaluate(() => {
    const e = window.__playerEntity;
    e.fatigue = e.maxFatigue || 6400;
    return {
      fatigue: e.fatigue,
      uses29: e.skillUses?.[29] ?? 0,
      studied: (e.booksStudied ?? []).length,
    };
  });

  await page.evaluate(async () => {
    const { makeOpenBookHook } = await import('/src/ui/bookDoor.js');
    const { fetchBytes } = await import('/src/scenes/shared.js');
    let overlay = null;
    const hook = makeOpenBookHook({
      fetchBytes,
      showReader: (w) => {
        overlay = w;
        window.__closeActiveBook = () => overlay?.input?.('Escape');
        const pump = () => {
          if (!overlay || overlay.done) return;
          overlay.draw?.(null, document.querySelector('canvas'));
          requestAnimationFrame(pump);
        };
        requestAnimationFrame(pump);
      },
    });
    const b4 = window.__playerEntity.items.find((it) => it.group === 'Books' && it.message === 4);
    await hook(b4);
  });

  await page.waitForSelector('#enhanced-book', { timeout: 15000 });
  await page.waitForSelector('#enhanced-book-study-bar button:not([disabled])', { timeout: 15000 });
  await frames(25);
  await shot('skillbooks-classic-open');

  const btnTextBefore = await page.textContent('#enhanced-book-study-bar button');
  check('classic book #4 opens Enhanced Book with enabled Study button', /Study \(1h\)/i.test(btnTextBefore ?? ''), { btnTextBefore });

  await page.click('#enhanced-book-study-bar button');
  await page.waitForSelector('#enhanced-book-study-bar button[disabled]', { timeout: 15000 });
  await frames(5);
  await shot('skillbooks-classic-studied');

  const afterClassic = await page.evaluate(async () => {
    const { bookSkillRateBonus } = await import('/src/systems/skillBooks.js');
    const { getGameLogEntries } = await import('/src/systems/gameLog.js');
    const e = window.__playerEntity;
    return {
      fatigue: e.fatigue,
      uses29: e.skillUses?.[29] ?? 0,
      studied: e.booksStudied ?? [],
      read: e.booksRead ?? [],
      rate29: bookSkillRateBonus(e, 29, false),
      logFound: getGameLogEntries().some((x) => x.kind === 'skillBook' && x.data?.bookId === 4),
    };
  });
  check(
    'clicking Study updates booksStudied, skillUses[29], fatigue, rateBonus=1.05, and gameLog',
    afterClassic.studied.includes(4) &&
      afterClassic.read.includes(4) &&
      afterClassic.uses29 > beforeClassic.uses29 &&
      afterClassic.fatigue < beforeClassic.fatigue &&
      afterClassic.rate29 === 1.05 &&
      afterClassic.logFound,
    afterClassic,
  );

  // Close via clicking outside the book (real user exit gesture) and verify both canvas & study bar are removed
  await page.mouse.click(20, 20);
  await page.waitForFunction(() => !document.getElementById('enhanced-book') && !document.getElementById('enhanced-book-study-bar'), null, {
    timeout: 15000,
  });
  check('Click outside cleanly removes #enhanced-book and #enhanced-book-study-bar', true);

  // 3. Open custom UTF-8 manual #430 (Tier III): verify no raw markup & INT/Skill gate
  const lowCheck = await page.evaluate(async () => {
    const { openSkillManualBook } = await import('/src/systems/skillBooksData.js');
    const { BookReaderWindow } = await import('/src/ui/bookReader.js');
    const { makeOpenBookHook } = await import('/src/ui/bookDoor.js');
    const { fetchBytes } = await import('/src/scenes/shared.js');
    const e = window.__playerEntity;
    e.stats.intelligence = 30;
    e.skills[29] = 20;
    document.exitPointerLock?.();
    const manual = openSkillManualBook(430);
    const model = new BookReaderWindow(manual);
    const hasRawMarkup = model.lines.some((l) => /\[\/(font|center|left|color|scale)/.test(l.text));

    let overlay = null;
    const hook = makeOpenBookHook({
      fetchBytes,
      showReader: (w) => {
        overlay = w;
        window.__closeActiveBook = () => overlay?.input?.('Escape');
        const pump = () => {
          if (!overlay || overlay.done) return;
          overlay.draw?.(null, document.querySelector('canvas'));
          requestAnimationFrame(pump);
        };
        requestAnimationFrame(pump);
      },
    });
    const b430 = e.items.find((it) => it.group === 'Books' && it.message === 430);
    await hook(b430);
    return { hasRawMarkup, lineCount: model.lines.length };
  });

  await page.waitForSelector('#enhanced-book-study-bar button[disabled]', { timeout: 15000 });
  const gateText = await page.textContent('#enhanced-book-study-bar button');
  check(
    'custom UTF-8 #430 renders clean lines (no raw markup) and enforces INT/Skill gate when too low',
    !lowCheck.hasRawMarkup && lowCheck.lineCount >= 4 && /Requires INT 60/i.test(gateText ?? ''),
    { ...lowCheck, gateText },
  );

  await page.waitForTimeout(600);
  await page.evaluate(() => window.__closeActiveBook?.());
  await page.waitForFunction(() => !document.getElementById('enhanced-book'), null, { timeout: 15000 });

  // Raise LongBlade to 60 (keep INT=30) -> should unlock Tier III
  await page.evaluate(async () => {
    const { makeOpenBookHook } = await import('/src/ui/bookDoor.js');
    const { fetchBytes } = await import('/src/scenes/shared.js');
    const e = window.__playerEntity;
    e.skills[29] = 60;
    document.exitPointerLock?.();
    let overlay = null;
    const hook = makeOpenBookHook({
      fetchBytes,
      showReader: (w) => {
        overlay = w;
        window.__closeActiveBook = () => overlay?.input?.('Escape');
        const pump = () => {
          if (!overlay || overlay.done) return;
          overlay.draw?.(null, document.querySelector('canvas'));
          requestAnimationFrame(pump);
        };
        requestAnimationFrame(pump);
      },
    });
    const b430 = e.items.find((it) => it.group === 'Books' && it.message === 430);
    await hook(b430);
  });

  await page.waitForSelector('#enhanced-book-study-bar button:not([disabled])', { timeout: 15000 });
  await frames(25);
  await shot('skillbooks-custom-t3');
  check('raising LongBlade to 60 unlocks Tier III #430 even with INT 30', true);
  await page.evaluate(() => window.__closeActiveBook?.());
  await page.waitForFunction(() => !document.getElementById('enhanced-book'), null, { timeout: 15000 });

  // 4. Language book (#8 Orcish) + CSF Conjuration (#491) + Settings + Save roundtrip
  const sysChecks = await page.evaluate(async () => {
    const { performBookStudy, bookSkillRateBonus, skillBookCardLines, SKILL_BOOKS_PREF, SKILL_BOOK_HINTS_PREF } = await import('/src/systems/skillBooks.js');
    const { snapshotPlayer, restorePlayer } = await import('/src/systems/save/save.js');
    const { setPref } = await import('/src/systems/uiPrefs.js');
    const e = window.__playerEntity;
    e.fatigue = e.maxFatigue || 6400;

    const orcBefore = e.skills[4];
    const orcRes = performBookStudy(e, 8);
    const orcAfter = e.skills[4];

    const conjRes = performBookStudy(e, 491);
    const conjUses = e.customSkills?.['dff:conjuration']?.uses ?? 0;

    // Test hints hide on unopened book #472
    setPref(SKILL_BOOK_HINTS_PREF, 'hide');
    const b472 = e.items.find((it) => it.group === 'Books' && it.message === 472);
    const hiddenCard = b472 ? skillBookCardLines(b472, e) : [];
    setPref(SKILL_BOOK_HINTS_PREF, 'show');

    // Test off mode
    setPref(SKILL_BOOKS_PREF, 'off');
    const offCard = b472 ? skillBookCardLines(b472, e) : [];
    setPref(SKILL_BOOKS_PREF, 'balanced');

    // Save snapshot & restore roundtrip
    const snap = JSON.parse(JSON.stringify(snapshotPlayer(e)));
    const clone = { skills: [], skillUses: [], items: [], customSkills: {}, booksStudied: [], pendingBookInsight: {} };
    restorePlayer(clone, snap);

    return {
      orcOk: orcRes.ok,
      orcGain: orcAfter - orcBefore,
      orcRate: bookSkillRateBonus(e, 4, false),
      conjOk: conjRes.ok,
      conjUses,
      conjRate: bookSkillRateBonus(e, 'dff:conjuration', false),
      hiddenCard,
      offCard,
      saveRestoredCount: clone.booksStudied.length,
      liveStudiedCount: e.booksStudied.length,
    };
  });

  check(
    'Language (+2 Orcish, +15%), CSF Conjuration (+uses, +5%), Hints/Off settings, and Save roundtrip all pass',
    sysChecks.orcOk &&
      sysChecks.orcGain === 2 &&
      sysChecks.orcRate === 1.15 &&
      sysChecks.conjOk &&
      sysChecks.conjUses > 0 &&
      sysChecks.conjRate === 1.05 &&
      sysChecks.hiddenCard.length === 1 &&
      sysChecks.offCard.length === 0 &&
      sysChecks.saveRestoredCount === sysChecks.liveStudiedCount,
    sysChecks,
  );

  check('zero runtime pageerrors or unexpected console.errors', out.errors.length === 0, { errors: out.errors });
} finally {
  await browser?.close();
  await server.close();
}

if (out.failures.length) {
  console.error('Probe failed:', out.failures);
  process.exit(1);
}
console.log('ALL PLAYWRIGHT E2E CHECKS PASSED');
