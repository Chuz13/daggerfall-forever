// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerVirtualMod,
  discoverMods,
  setModEnabled,
  getModSetting,
  _resetModRegistry,
} from '../../src/systems/mods/modRegistry.js';
import { _resetModDataSync } from '../../src/systems/mods/modDataSync.js';
import {
  registerVirtualPluginHandler,
  reloadActiveModPlugins,
  getPluginError,
  _resetModPluginLoader,
} from '../../src/systems/mods/modPluginLoader.js';
import {
  setModApiContext,
  _resetModPluginApi,
} from '../../src/systems/mods/modPluginApi.js';
import { drawModsPane } from '../../src/ui/enhanced/enhancedModsPane.js';
import { SYSTEM_PANES } from '../../src/ui/enhanced/enhancedMenu.js';
import { t } from '../../src/systems/textManager.js';

// Setup minimal mock DOM environment for Node.js
class MockElement {
  constructor(tag, cls = '', text = '') {
    this.tagName = tag.toUpperCase();
    this.className = cls || '';
    this.textContent = text || '';
    this.children = [];
    this.style = {};
    this.disabled = false;
    this.checked = false;
    this.type = '';
    this.value = '';
    this.title = '';
    this.classList = {
      add: (c) => {
        this.className += (this.className ? ' ' : '') + c;
      },
    };
  }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.children.push(new MockElement('span', '', n));
      } else if (n) {
        this.children.push(n);
      }
    }
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector) {
    const cls = selector.startsWith('.') ? selector.slice(1) : selector;
    const out = [];
    const walk = (node) => {
      for (const child of node.children || []) {
        const tokens = String(child.className || '').split(/\s+/);
        if (tokens.includes(cls) || child.tagName.toLowerCase() === selector.toLowerCase()) {
          out.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

if (typeof document === 'undefined') {
  // @ts-ignore
  globalThis.document = {
    createElement: (tag) => new MockElement(tag),
    createTextNode: (txt) => new MockElement('text', '', txt),
  };
}

function resetModTestEnv() {
  _resetModPluginLoader();
  _resetModPluginApi();
  _resetModDataSync();
  _resetModRegistry();
}

test('EnhancedModsPane: renders mod manager cards, toggles and load order buttons', () => {
  _resetModRegistry();

  registerVirtualMod({
    id: 'test-mod-one',
    name: 'First Test Mod',
    version: '1.0.0',
    author: 'Author A',
    description: 'A data mod',
    enabled: true,
    data: { combat: 'combat.json' },
  });

  registerVirtualMod({
    id: 'test-mod-two',
    name: 'Second Test Mod',
    version: '2.0.0',
    author: 'Author B',
    description: 'A scripted mod',
    enabled: false,
    entry: 'plugin.js',
  });

  const body = document.createElement('div');
  let rerenderCalled = false;

  drawModsPane(/** @type {any} */ (body), () => {
    rerenderCalled = true;
  });

  assert.ok(body.className.includes('wide'));
  assert.ok(body.children.length >= 2, 'Should have header card and mods list container');

  // Verify mod entries
  const list = body.children[1];
  assert.equal(list.children.length, 2, 'Should render two mod cards');

  // Verify first mod header
  const card1 = list.children[0];
  assert.ok(card1.className.includes('mod-card'));

  _resetModRegistry();
});

test('EnhancedModsPane: auto-loads active perk mods on first open without toggling checkboxes', async () => {
  resetModTestEnv();

  registerVirtualMod({
    id: 'auto-perk-mod',
    name: 'Auto Perk Mod',
    enabled: true,
    entry: 'plugin.js',
  });
  registerVirtualPluginHandler('auto-perk-mod', (api) => {
    api.perks.register({
      id: 'auto_perk_1',
      name: 'Auto Perk One',
      desc: 'Registered automatically on open.',
    });
  });

  const body = new MockElement('div');
  let renders = 0;
  const rerender = () => {
    renders++;
    body.children = [];
    drawModsPane(/** @type {any} */ (body), rerender);
  };

  drawModsPane(/** @type {any} */ (body), rerender);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(renders, 1, 'Should trigger exactly one rerender after auto-loading active plugins');
  const perkItems = body.querySelectorAll('.mod-perk-summary');
  assert.equal(perkItems.length, 1, 'All Perks Added by Mods should display the registered perk');
  assert.equal(perkItems[0].querySelector('.mod-perk-name')?.textContent, 'Auto Perk One');

  resetModTestEnv();
});

test('EnhancedModsPane: no infinite rerender loop on broken plugin or missing entry file', async () => {
  resetModTestEnv();

  registerVirtualMod({
    id: 'throwing-mod',
    name: 'Throwing Mod',
    enabled: true,
    entry: 'plugin.js',
  });
  registerVirtualPluginHandler('throwing-mod', () => {
    throw new Error('Boom on init');
  });

  registerVirtualMod(
    {
      id: 'missing-entry-mod',
      name: 'Missing Entry Mod',
      enabled: true,
      entry: 'missing.js',
    },
    {}
  );

  const body = new MockElement('div');
  let renders = 0;
  const rerender = () => {
    renders++;
    if (renders > 5) return;
    body.children = [];
    drawModsPane(/** @type {any} */ (body), rerender);
  };

  drawModsPane(/** @type {any} */ (body), rerender);
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(renders, 1, 'Failed/missing plugins must not cause repeated rerender loops');
  assert.ok(getPluginError('throwing-mod')?.includes('Boom on init'));
  assert.ok(getPluginError('missing-entry-mod')?.includes('missing.js'));

  resetModTestEnv();
});

test('EnhancedModsPane: pause mode locks enable/load-order controls while keeping Mini-MCM live', async () => {
  resetModTestEnv();

  let observed = 1;
  registerVirtualMod({
    id: 'pause-mcm-mod',
    name: 'Pause MCM Mod',
    enabled: true,
    entry: 'plugin.js',
    settings: [{ key: 'rate', type: 'number', label: 'Rate', min: 1, max: 5, step: 1, default: 1 }],
  });
  registerVirtualPluginHandler('pause-mcm-mod', (api) => {
    api.settings.onChange('rate', (v) => {
      observed = v;
    });
  });
  registerVirtualMod({
    id: 'pause-second-mod',
    name: 'Second Mod',
    enabled: false,
  });

  discoverMods();
  await reloadActiveModPlugins();

  const body = new MockElement('div');
  const rerender = () => {
    body.children = [];
    drawModsPane(/** @type {any} */ (body), rerender, { pause: true });
  };

  drawModsPane(/** @type {any} */ (body), rerender, { pause: true });

  assert.ok(body.querySelector('.mod-pause-notice'), 'Pause notice should be shown');
  const checkboxes = body.querySelectorAll('.mod-enable-checkbox');
  assert.equal(checkboxes.length, 2);
  assert.ok(checkboxes.every((c) => c.disabled === true), 'Mod enable checkboxes must be disabled in pause mode');

  const moveBtns = body.querySelectorAll('button').filter(
    (b) => b.textContent.includes('Move Up') || b.textContent.includes('Move Down')
  );
  assert.equal(moveBtns.length, 0, 'Load order buttons must be hidden in pause mode');

  const settingsBtn = body.querySelector('.mod-settings-btn');
  assert.ok(settingsBtn);
  settingsBtn.onclick();

  const range = body.querySelector('.mod-setting-range');
  assert.ok(range);
  assert.equal(range.disabled, false);
  range.value = '4';
  range.oninput();
  assert.equal(observed, 4);
  assert.equal(getModSetting('pause-mcm-mod', 'rate'), 4);

  const resetBtn = body.querySelector('.mod-settings-reset');
  assert.ok(resetBtn);
  resetBtn.onclick();
  assert.equal(observed, 1);

  resetModTestEnv();
});

test('reloadActiveModPlugins preserves active effects of still-enabled mods and prunes disabled ones', async () => {
  resetModTestEnv();

  const player = {
    activeEffects: [],
    stats: {},
    skills: {},
    items: [],
    equip: { slots: {} },
  };
  setModApiContext({ player });

  registerVirtualMod({ id: 'keep-fx-mod', name: 'Keep FX', enabled: true, entry: 'plugin.js' });
  registerVirtualPluginHandler('keep-fx-mod', (api) => {
    api.spells.registerEffect({ id: 'shield', school: 0, beneficial: true, onApply: () => {} });
  });

  registerVirtualMod({ id: 'drop-fx-mod', name: 'Drop FX', enabled: true, entry: 'plugin.js' });
  registerVirtualPluginHandler('drop-fx-mod', (api) => {
    api.spells.registerEffect({ id: 'aura', school: 0, beneficial: true, onApply: () => {} });
  });

  discoverMods();
  await reloadActiveModPlugins();

  player.activeEffects = [
    { kind: 'keep-fx-mod:shield', customEffectKey: 'keep-fx-mod:shield', roundsRemaining: 5 },
    { kind: 'drop-fx-mod:aura', customEffectKey: 'drop-fx-mod:aura', roundsRemaining: 5 },
  ];

  setModEnabled('drop-fx-mod', false);
  await reloadActiveModPlugins();

  assert.equal(player.activeEffects.length, 1);
  assert.equal(player.activeEffects[0].kind, 'keep-fx-mod:shield');

  resetModTestEnv();
});

test('SYSTEM_PANES includes Mods right after Settings', () => {
  const idxSettings = SYSTEM_PANES.findIndex(([id]) => id === 'settings');
  const idxMods = SYSTEM_PANES.findIndex(([id]) => id === 'mods');
  assert.ok(idxSettings >= 0);
  assert.equal(idxMods, idxSettings + 1);
  assert.deepEqual(SYSTEM_PANES[idxMods], ['mods', 'Mods']);
});
