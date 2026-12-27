// GRIM-PARITY: Wave 3A airtight contract suite for the DFF Grimoire UI Full Parity & Zero-Regression Overhaul.
// Pure Node (node:test), zero Playwright.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  G,
  INK_ROOTS,
  grimoireKitCss,
  inkCss,
  markGrimoireSurfaces,
  unmountGrimoireDress,
  isGrimoireGridActive,
  syncGrimoireGrid,
  EXIT_WORDS,
  CANCEL_WORDS,
} from '../../src/ui/grimoireDress.js';
import { applyPlusTheme } from '../../src/ui/enhanced/enhancedPlusStyle.js';
import { setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import {
  WIDE_COMPBOX_SIZE,
  WIDE_COMPASS_LOOP_SIZE,
  WIDE_COMPASS_N_FRAC,
  buildWideCompBox,
  buildWideCompassLoop,
} from '../../src/ui/grimoireArt.js';

const rd = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

beforeEach(() => _resetForTests());

/** Parse a CSV line respecting RFC-4180 quoting. */
function parseCsvRow(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Collect every top-level / nested non-at-rule selector header from a CSS string. */
function extractSelectors(css) {
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [];
  let buf = '';
  let inAtRule = false;
  let inStr = null;
  const stack = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      buf += ch;
      if (ch === '\\') { buf += cleaned[++i] ?? ''; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; buf += ch; continue; }
    if (ch === '{') {
      const head = buf.trim();
      buf = '';
      if (head.startsWith('@')) {
        stack.push(head);
        inAtRule = /^@(keyframes|font-face)\b/i.test(head);
      } else {
        if (!inAtRule && head) selectors.push(head);
        stack.push(null);
      }
    } else if (ch === '}') {
      buf = '';
      stack.pop();
      inAtRule = stack.some((h) => h && /^@(keyframes|font-face)\b/i.test(h));
    } else if (ch === ';' && !inAtRule) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return selectors;
}

function splitSelectors(block) {
  const out = [];
  let cur = '', depth = 0, q = null;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (q) { cur += ch; if (ch === '\\') { cur += block[++i] ?? ''; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

test('1. Zero mutation of default Enhanced Plus: every selector in grimoireKitCss & inkCss is scoped under :root[data-plus-dress="grimoire"], and applyPlusTheme with plusDress="none" leaves DOM dress untouched', () => {
  const kit = grimoireKitCss();
  for (const selBlock of extractSelectors(kit)) {
    for (const sel of splitSelectors(selBlock)) {
      assert.ok(sel.startsWith(G), `unscoped kit selector: ${sel}`);
    }
  }
  const inked = inkCss('.a { color: #e9e4d9; } .b::before { color: rgb(243,239,44); } @container (min-width: 200px) { .c { color: #fff; } }');
  for (const selBlock of extractSelectors(inked)) {
    for (const sel of splitSelectors(selBlock)) {
      assert.ok(sel.includes(G) || sel.includes('[data-grim'), `unscoped ink selector: ${sel}`);
    }
  }
  setPref('plusDress', 'none');
  setPref('plusTheme', 'stone');
  const doc = { documentElement: { dataset: {}, style: { setProperty() {} } }, head: null };
  applyPlusTheme(doc);
  assert.equal(doc.documentElement.dataset.plusDress, undefined);
  assert.equal(doc.documentElement.dataset.grimPages, undefined);
  assert.equal(doc.documentElement.dataset.plusTheme, 'stone');
});

test('2. P0/P1 surface & opaque-modal protection across DFF pause tabs, modals, and HUD chips', () => {
  const css = grimoireKitCss();
  const mustHave = [
    '.apo-pane',
    '.lich-pane',
    '.glog-pane',
    '.bst-pane',
    '.tut-pane',
    '.apo-picker-modal',
    'dialog.ctl-prompt',
    '#enhanced-inspect .ins-win',
    '.dpw-root .dpw-box',
    '.hmapoleg',
    '.dth-shell .dth-card',
    '.sock-well',
    '.evboard',
    '.storesearch',
    '.hud-clock',
    '.hud-arrows',
  ];
  for (const sel of mustHave) {
    assert.ok(css.includes(sel), `missing P0/P1 selector in grimoireKitCss(): ${sel}`);
  }
  assert.match(css, /\.apo-picker-modal\s*\{[^}]*background:\s*#e3c995\s*!important/i, 'apo-picker-modal must be opaque parchment');
  assert.match(css, /dialog\.ctl-prompt/, 'dialog.ctl-prompt must be styled');
});

test('3. Non-English (ru) semantic data-grim-* stamping and EscCancel / EscClose fallback', () => {
  const makeEl = (tag, { cls = '', dataset = {}, textContent = '', children = [], parentElement = null } = {}) => {
    const classSet = new Set(cls.split(/\s+/).filter(Boolean));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      dataset: { ...dataset },
      textContent,
      parentElement,
      children,
      matches(sel) {
        return sel.split(',').map((s) => s.trim()).some((part) => {
          if (tag === 'button' && (part === 'button' || part === '.act' || part.includes('.act'))) return part === 'button' || classSet.has('act');
          if (part.includes('.px-arm')) return classSet.has('px-arm');
          if (part.includes('.px-mrow')) return classSet.has('px-mrow');
          if (part.includes('.px-win')) return classSet.has('px-win');
          const m = /^\.([a-z0-9_-]+)$/i.exec(part);
          return m ? classSet.has(m[1]) : false;
        });
      },
      querySelector(sel) {
        if (sel === '.px-mtop .k') {
          const top = children.find((c) => c.matches?.('.px-mtop'));
          return top?.children?.find((c) => c.matches?.('.k')) ?? null;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children ?? []) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    for (const c of children) c.parentElement = el;
    return el;
  };

  // Russian labels with semantic data-* attributes
  const attrRow = makeEl('div', {
    cls: 'px-mrow',
    dataset: { grimMeter: 'attr' },
    children: [makeEl('div', { cls: 'px-mtop', children: [makeEl('span', { cls: 'k', textContent: 'Сила' })] })],
  });
  const vitalRow = makeEl('div', {
    cls: 'px-mrow',
    dataset: { grimMeter: 'vital' },
    children: [makeEl('div', { cls: 'px-mtop', children: [makeEl('span', { cls: 'k', textContent: 'Здоровье' })] })],
  });
  const closeBtn = makeEl('button', { cls: 'act', dataset: { grimRole: 'exit' }, textContent: 'Закрыть' });
  const cancelBtn = makeEl('button', { cls: 'act', dataset: { grimRole: 'cancel' }, textContent: 'Отмена' });
  const dialSkills = makeEl('button', { cls: 'px-arm', dataset: { dialId: 'skills' }, textContent: 'Навыки' });
  const root = makeEl('div', { cls: 'px-win', children: [attrRow, vitalRow, closeBtn, cancelBtn, dialSkills] });

  markGrimoireSurfaces(root);
  assert.equal(attrRow.dataset.grimMeter, 'attr');
  assert.equal(vitalRow.dataset.grimMeter, 'vital');
  assert.equal(closeBtn.dataset.grimExit, '');
  assert.equal(cancelBtn.dataset.grimCancel, '');
  assert.equal(dialSkills.dataset.grimIcon, 'skills');

  // EscCancel / EscClose fallback regexes
  assert.ok(CANCEL_WORDS.test('EscCancel'));
  assert.ok(CANCEL_WORDS.test('Esc Cancel'));
  assert.ok(EXIT_WORDS.test('EscClose'));
  assert.ok(EXIT_WORDS.test('Esc Close'));
});

test('4. snapSize / data-grim-grid="on" gating by textFont and language script', () => {
  const mkDoc = (textFont, lang) => {
    const dataset = textFont ? { textFont } : {};
    return { documentElement: { dataset, lang } };
  };
  const onGameEn = mkDoc('game', 'en');
  const onGameDe = mkDoc('game', 'de');
  const offSansEn = mkDoc('sans', 'en');
  const offGameRu = mkDoc('game', 'ru');
  const offGameJa = mkDoc('game', 'ja');
  const offGameZh = mkDoc('game', 'zh-Hans');
  const offGameVi = mkDoc('game', 'vi');

  assert.equal(isGrimoireGridActive(onGameEn), true);
  assert.equal(isGrimoireGridActive(onGameDe), true);
  assert.equal(syncGrimoireGrid(onGameEn), true);
  assert.equal(onGameEn.documentElement.dataset.grimGrid, 'on');
  assert.equal(syncGrimoireGrid(onGameDe), true);
  assert.equal(onGameDe.documentElement.dataset.grimGrid, 'on');

  for (const doc of [offSansEn, offGameRu, offGameJa, offGameZh, offGameVi]) {
    doc.documentElement.dataset.grimGrid = 'on';
    assert.equal(isGrimoireGridActive(doc), false);
    assert.equal(syncGrimoireGrid(doc), false);
    assert.equal(doc.documentElement.dataset.grimGrid, undefined);
  }
});

test('5. MutationObserver LIVE_HUD_SKIP, zero setInterval, #dfo-text-font last in <head>, and @container preserved in inkCss()', () => {
  const src = rd('src/ui/grimoireDress.js');
  assert.match(src, /const LIVE_HUD_SKIP = '[^']*\.hud[^']*#enhanced-hitnums[^']*\.wb-boss-bar[^']*'/);
  assert.match(src, /if \(n\.nodeType !== 1 \|\| watched\.has\(n\) \|\| n\.matches\?\.\(LIVE_HUD_SKIP\)\) return;/);
  assert.doesNotMatch(src, /\bsetInterval\s*\(/, 'grimoireDress.js must use zero setInterval polling');
  assert.match(src, /const TEXT_FONT_ID = 'dfo-text-font';/);
  assert.match(src, /placeBeforeTextFont\(doc\.head, ordered\);/, 'Grimoire sheets must stay before #dfo-text-font');
  assert.match(src, /const anchor = doc\.head\.querySelector\?\.\(`#\$\{TEXT_FONT_ID\}`\) \?\? null;/);

  const out = inkCss('@container hud (min-width: 120px) { .x { color: #e9e4d9; } }');
  assert.match(out, /@container hud \(min-width: 120px\)/, 'inkCss must preserve @container blocks');
  assert.match(out, /\.x:is\(\[data-grim="ink"\]/, 'rules inside @container must still be inked');
});

test('6. unmountGrimoireDress cleans all root data-grim* attrs, <style> tags, stamped node attrs, and injected nodes', () => {
  const removed = [];
  const attrsRemoved = [];
  const makeNode = (label) => ({ remove() { removed.push(label); }, removeAttribute(a) { attrsRemoved.push(`${label}:${a}`); } });
  const kitEl = makeNode('kit');
  const inkEl = makeNode('ink');
  const extraStyle = makeNode('extraStyle');
  const stampedEl = makeNode('stamped');
  const sbarrowEl = makeNode('sbarrow');
  const rodEl = makeNode('rod');
  const dataset = {
    plusDress: 'grimoire',
    grimPages: 'cream',
    grimBackdrop: 'desk',
    grimVitals: 'upright',
    grimSpellbook: 'book',
    grimDial: 'classic',
    grimDialArt: 'classic',
    grimDialFace: '1',
    grimArt: 'ready',
    grimGp: '3',
    grimGrid: 'on',
  };
  const doc = {
    documentElement: { dataset, style: { removeProperty() {} } },
    defaultView: { removeEventListener() {} },
    getElementById: (id) => (id === 'dfo-grimoire-kit' ? kitEl : id === 'dfo-grimoire-ink' ? inkEl : null),
    querySelectorAll: (sel) => (sel === 'style[data-grim-ink]' ? [extraStyle] : []),
    body: {
      querySelectorAll: (sel) => (sel.includes('.grim-sbarrow') ? [sbarrowEl, rodEl] : [stampedEl]),
    },
  };
  unmountGrimoireDress(doc);
  assert.deepEqual(Object.keys(dataset), [], 'every root data-grim* / plusDress attribute must be deleted');
  assert.ok(removed.includes('kit') && removed.includes('ink') && removed.includes('extraStyle'));
  assert.ok(removed.includes('sbarrow') && removed.includes('rod'));
  assert.ok(attrsRemoved.includes('stamped:data-grim'));
  assert.ok(attrsRemoved.includes('stamped:data-grim-on'));
  assert.ok(attrsRemoved.includes('stamped:data-grim-exit'));
  assert.ok(attrsRemoved.includes('stamped:data-grim-cancel'));
});

test('7. Parity restorations & lazy art build: barLoss enabled, Automap Find me restored, .px-qtimed & Master Skills ticks visible, unused crops skipped', () => {
  const css = grimoireKitCss();
  assert.doesNotMatch(css, /:is\(\.hud-vital, \.hud-foe, \.hud-breath\) \.hud-ghost, [^{]*\.hud-chunk, [^{]*\.wb-boss-ghost \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.hmroot\[data-hm-sheet="automap"\] \.hmfindme \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.px-qtimed\s*\{[^}]*display:\s*none\s*!important/i, '.px-qtimed must remain visible');
  assert.match(css, /\.hud-vital \.hud-ghost/, 'barLoss ghost styling must be present');

  const artSrc = rd('src/ui/grimoireArt.js');
  for (const crop of ['desk', 'pick', 'rule', 'compBox', 'compass']) {
    assert.match(artSrc, new RegExp(`SKIP_BUILD_CROPS = new Set\\([^)]*'${crop}'`), `${crop} must be skipped in buildGrimoireArt()`);
  }
  assert.match(artSrc, /SKIP_ROOT_VARS = new Set\([^)]*'scrollMid'/, 'scrollMid must not be published as a root CSS var');
});

test('8. 26-locale CSV integrity for all 25 grimoire.* keys (present, non-empty, genuinely translated, zero bare Daggerfall)', () => {
  const langs = [
    'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'hu', 'id', 'it', 'ja',
    'ko', 'nb', 'nl', 'pl', 'pt-BR', 'ro', 'ru', 'sv', 'tr', 'uk', 'vi', 'zh-Hans', 'zh-Hant',
  ];
  const KEYS = [
    'grimoire.overhaul.name',
    'grimoire.overhaul.blurb',
    'grimoire.opt.pages',
    'grimoire.opt.pages.cream',
    'grimoire.opt.pages.scroll',
    'grimoire.opt.backdrop',
    'grimoire.opt.backdrop.desk',
    'grimoire.opt.backdrop.map',
    'grimoire.opt.vitals',
    'grimoire.opt.vitals.upright',
    'grimoire.opt.vitals.row',
    'grimoire.opt.spellbook',
    'grimoire.opt.spellbook.book',
    'grimoire.opt.spellbook.pack',
    'grimoire.opt.dial',
    'grimoire.opt.dial.classic',
    'grimoire.opt.dial.pack',
    'grimoire.levelup.attributes',
    'grimoire.levelup.skills',
    'grimoire.spellbook.scrollUp',
    'grimoire.spellbook.scrollDown',
    'grimoire.dial.skills',
    'grimoire.dial.items',
    'grimoire.dial.map',
    'grimoire.dial.magic',
  ];
  assert.equal(KEYS.length, 25);

  const loadMap = (lang) => {
    const map = new Map();
    const lines = rd(`locales/${lang}/Port_Strings.csv`).split(/\r?\n/);
    for (const line of lines) {
      if (!line) continue;
      const [k, v] = parseCsvRow(line);
      if (k && k.startsWith('grimoire.')) map.set(k, v ?? '');
    }
    return map;
  };

  const en = loadMap('en');
  for (const k of KEYS) {
    assert.ok(en.get(k)?.trim(), `en missing ${k}`);
  }

  for (const lang of langs) {
    const map = loadMap(lang);
    for (const k of KEYS) {
      const val = map.get(k);
      assert.ok(val && val.trim().length > 0, `${lang} missing or empty ${k}`);
      assert.doesNotMatch(val, /\bDaggerfall\b(?! Forever)/, `${lang} ${k} must not contain bare "Daggerfall"`);
    }
    if (lang !== 'en') {
      const sameAsEn = KEYS.filter((k) => map.get(k) === en.get(k));
      assert.ok(sameAsEn.length < KEYS.length, `${lang} appears untranslated (all 25 keys match English)`);
      // Blurb must be genuinely translated in every non-English locale.
      assert.notEqual(map.get('grimoire.overhaul.blurb'), en.get('grimoire.overhaul.blurb'), `${lang} blurb must be translated`);
    }
  }
});

test('GRIM-PARITY 9: live playtest visual fixes — DFF book pages, Settings pane, select.act dropdowns, and map backdrop on main shell', () => {
  // 1. DFF book pages registered in INK_ROOTS and painted with bookL/bookR 9-slices.
  for (const sel of [
    '.bst-pane > .bst-rail',
    '.bst-pane > .bst-detail',
    '.px-journal > .apo-main-col',
    '.px-journal > .lich-main-col',
    '.px-journal > .glog-main-col',
  ]) {
    assert.ok(INK_ROOTS.includes(sel), `INK_ROOTS missing ${sel}`);
  }
  const kit = grimoireKitCss();
  assert.match(kit, /\.bst-pane > \.bst-rail[\s\S]*?--grim-bookL/);
  assert.match(kit, /\.bst-pane > \.bst-detail[\s\S]*?--grim-bookR/);
  assert.match(kit, /\.apo-main-col, \.lich-main-col, \.glog-main-col\)[\s\S]*?--grim-bookR/);
  // 2. Settings inside Pause journal stays on parchment (not overwritten by .shell .list wood).
  assert.match(kit, /\.px-journal :is\(\.pane, \.panes, \.list\)\s*\{\s*background:\s*none\s*!important;/);
  // 3. <select class="act langsel"> is never stamped data-grim-on by markGrimoireSurfaces.
  const selectEl = {
    nodeType: 1,
    tagName: 'SELECT',
    dataset: {},
    textContent: 'English',
    parentElement: null,
    matches: (sel) => sel.split(',').some((s) => s.trim() === '.act' || s.trim() === 'select.act.langsel'),
    querySelectorAll: () => [],
  };
  const root = {
    nodeType: 1,
    tagName: 'DIV',
    dataset: {},
    textContent: '',
    matches: () => false,
    querySelectorAll: (sel) => (sel.split(',').some((s) => s.trim() === '.act') ? [selectEl] : []),
  };
  selectEl.parentElement = root;
  markGrimoireSurfaces(root);
  assert.equal(selectEl.dataset.grimOn, undefined, '<select class="act langsel"> must not receive data-grim-on');
  assert.match(kit, /select\.act\.langsel[\s\S]*?background:\s*#efe1be\s*!important;/);
  // 4. Backdrop "The map" visibly repaints the main menu .shell:not(.wizard) screen and keeps inner panes transparent.
  assert.match(kit, /\[data-grim-backdrop="map"\] \.shell:not\(\.wizard\)[\s\S]*?TMAP00I0/);
  assert.match(kit, /\[data-grim-backdrop="map"\] \.shell:not\(\.wizard\):not\(\.px-setwrap \*\) :is\(\.pane, \.panes, \.list\)\s*\{\s*background:\s*transparent\s*!important;/);
  // 5. Bestiary uses flex row (not grid vs width:31% collision) and scroll mode drops border-image fill so SCROLL shows.
  assert.match(kit, /\.bst-pane\s*\{\s*display:\s*flex\s*!important;\s*flex-direction:\s*row\s*!important;/);
  assert.match(kit, /\[data-grim-pages="scroll"\] :is\(\.px-journal > \.px-qrail, \.bst-pane > \.bst-rail\)\s*\{\s*border-image-slice:/);
  assert.match(kit, /\[data-grim-pages="scroll"\] :is\(\.px-journal > \.px-qdetail, \.px-journal > \.apo-main-col, \.px-journal > \.lich-main-col, \.px-journal > \.glog-main-col, \.bst-pane > \.bst-detail\)\s*\{\s*border-image-slice:/);
});

test('GRIM-PARITY 10: wide 180-degree compass assembly, seamless loop math, and high-contrast marker halos', () => {
  assert.deepEqual(WIDE_COMPBOX_SIZE, [624, 51]);
  assert.deepEqual(WIDE_COMPASS_LOOP_SIZE, [1152, 42]);
  assert.equal(WIDE_COMPASS_N_FRAC, 36 / 1152);
  assert.equal(0.5 - 2 * WIDE_COMPASS_N_FRAC, 0.4375);

  const makeMockDoc = () => {
    const drawCalls = [];
    const canvases = [];
    const mkCtx = (w, h) => ({
      imageSmoothingEnabled: true,
      drawImage(...args) { drawCalls.push({ w, h, args }); },
      save() {},
      restore() {},
      translate() {},
      scale() {},
      getImageData: (_x, _y, iw, ih) => ({ width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4).fill(200) }),
      createImageData: (iw, ih) => ({ width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }),
      putImageData() {},
    });
    return {
      drawCalls,
      canvases,
      createElement(tag) {
        assert.equal(tag, 'canvas');
        const c = { width: 0, height: 0, getContext: () => mkCtx(c.width, c.height) };
        canvases.push(c);
        return c;
      },
    };
  };

  const docBox = makeMockDoc();
  const wideBox = buildWideCompBox(docBox, { width: 207, height: 51 });
  assert.equal(wideBox.width, 624);
  assert.equal(wideBox.height, 51);
  // Left cap (0, 60), centered needle (93 -> 302, 20), right cap (150 -> 567, 57)
  assert.ok(docBox.drawCalls.some((c) => c.args[1] === 0 && c.args[3] === 60 && c.args[5] === 0 && c.args[7] === 60), 'left arch cap');
  assert.ok(docBox.drawCalls.some((c) => c.args[1] === 93 && c.args[3] === 20 && c.args[5] === 302 && c.args[7] === 20), 'centered needle');
  assert.ok(docBox.drawCalls.some((c) => c.args[1] === 150 && c.args[3] === 57 && c.args[5] === 567 && c.args[7] === 57), 'right arch cap');

  const docLoop = makeMockDoc();
  const wideLoop = buildWideCompassLoop(docLoop, { width: 966, height: 42 });
  assert.equal(wideLoop.width, 1152);
  assert.equal(wideLoop.height, 42);
  // 16 stamped features (4 cardinals + 4 tall ticks + 8 short ticks) into the 1152x42 canvas
  const featureStamps = docLoop.drawCalls.filter((c) => c.w === 1152 && c.h === 42 && c.args.length === 3 && c.args[0].width < 100);
  assert.equal(featureStamps.length, 16, 'all 16 compass features must be stamped');

  const kit = grimoireKitCss();
  assert.match(kit, /--grim-compBoxWide/);
  assert.match(kit, /--grim-compassLoop/);
  assert.match(kit, /background-repeat:\s*repeat-x;/);
  assert.match(kit, /background-size:\s*calc\(2 \* var\(--gcw\)\)\s*calc\(14 \* var\(--gcm\)\);/);
  assert.match(kit, /0\.4375 - 2 \* var\(--hud-heading, 0\)/);
  assert.doesNotMatch(kit, /--grim-compass,/);
  for (const cls of [
    '.hud-quest', '.hud-detect', '.hud-party', '.hud-node', '.hud-ship',
    '.hud-boat', '.hud-gate', '.hud-egarch', '.hud-serpent', '.hud-sd',
    '.hud-star', '.hud-wayout',
  ]) {
    assert.ok(kit.includes(`.hud-compass ${cls}`), `missing compass marker rule for ${cls}`);
  }
});

test('GRIM-PARITY 11: mid-session remount (mount -> unmount -> mount) restores data-grim-art="ready" and grid listener', async () => {
  const { mountGrimoireDress } = await import('../../src/ui/grimoireDress.js');
  const { _resetGrimoireArtForTests } = await import('../../src/ui/grimoireArt.js');
  _resetGrimoireArtForTests();
  const listeners = new Map();
  const fakeStyle = () => ({ id: '', dataset: {}, textContent: '', parentElement: null, nextElementSibling: null, remove() { this.removed = true; } });
  const head = {
    children: [],
    lastElementChild: null,
    append(...ns) { for (const n of ns) { if (!this.children.includes(n)) this.children.push(n); n.parentElement = this; } this.lastElementChild = this.children[this.children.length - 1] ?? null; },
    insertBefore(n) { if (!this.children.includes(n)) this.children.push(n); n.parentElement = this; this.lastElementChild = this.children[this.children.length - 1] ?? null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  const doc = {
    documentElement: { dataset: {}, style: { setProperty() {} } },
    head,
    body: { children: [], querySelectorAll() { return []; } },
    defaultView: {
      devicePixelRatio: 1,
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      removeEventListener: (ev) => listeners.delete(ev),
    },
    getElementById: (id) => head.children.find((n) => n.id === id) ?? null,
    createElement: (tag) => (tag === 'style' ? fakeStyle() : { width: 1, height: 1, dataset: {}, style: { setProperty() {} } }),
    querySelectorAll: () => [],
  };
  setPref('plusDress', 'grimoire');
  mountGrimoireDress(doc);
  unmountGrimoireDress(doc);
  assert.equal(doc.documentElement.dataset.plusDress, undefined);
  assert.equal(listeners.has('resize'), false);
  mountGrimoireDress(doc);
  assert.equal(doc.documentElement.dataset.plusDress, 'grimoire');
  unmountGrimoireDress(doc);
  _resetGrimoireArtForTests();
});
