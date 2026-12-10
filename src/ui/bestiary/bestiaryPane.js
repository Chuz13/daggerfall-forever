// @ts-check
// BESTIARY-PANE: Encyclopedia tab inside the Pause Menu (`PAUSE_TABS` -> 'bestiary').

import { bestiarySpeciesList } from '../../systems/bestiary/bestiaryCatalog.js';
import { bestiaryTier, isBestiaryFullData } from '../../systems/bestiary/bestiaryStore.js';
import { renderBestiaryCard } from './bestiaryCard.js';
import { t } from '../../systems/textManager.js';

let _focusSpeciesId = null;
let _searchText = '';
let _groupFilter = 'all';
let _sourceFilter = 'all';
let _progressFilter = 'all';
let _defaultFetchBytes = null;

export function setBestiaryFetchBytes(fn) {
  _defaultFetchBytes = typeof fn === 'function' ? fn : null;
}

export function setBestiaryFocusSpecies(mobileType) {
  _focusSpeciesId = Number.isInteger(mobileType) ? mobileType : null;
}

export function releaseBestiaryPane() {
  // Keep filter state lightweight across tab switches; nothing global to tear down
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
};

export function drawBestiaryPane(body, { entity = null, fetchBytes = null } = {}) {
  const fb = fetchBytes ?? _defaultFetchBytes;
  body.replaceChildren();
  const wrap = el('div', 'bst-pane');
  const allSpecies = bestiarySpeciesList(entity);

  let discoveredCount = 0;
  let masteredCount = 0;
  for (const sp of allSpecies) {
    const tier = bestiaryTier(entity, sp.id);
    if (tier >= 0) discoveredCount++;
    if (tier >= 4) masteredCount++;
  }

  // ── Left Rail: Filters & List ──
  const rail = el('div', 'bst-rail');
  const summary = el(
    'div',
    'bst-summary',
    t('bestiary.summary', 'Discovered {found}/{total} · Mastered {master}/{total}', {
      found: discoveredCount,
      master: masteredCount,
      total: allSpecies.length,
    }),
  );

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'bst-search';
  search.placeholder = t('bestiary.searchPlaceholder', 'Search creatures...');
  search.value = _searchText;

  const filters = el('div', 'bst-filters');
  const makeSelect = (options, val, onChange) => {
    const sel = document.createElement('select');
    sel.className = 'bst-select';
    for (const [v, label] of options) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      if (v === val) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    return sel;
  };

  const grpSel = makeSelect(
    [
      ['all', t('bestiary.filter.allGroups', 'All Groups')],
      ['animal', t('bestiary.group.animal', 'Animal')],
      ['humanoid', t('bestiary.group.humanoid', 'Humanoid')],
      ['undead', t('bestiary.group.undead', 'Undead')],
      ['daedra', t('bestiary.group.daedra', 'Daedra')],
      ['construct', t('bestiary.group.construct', 'Construct')],
      ['class', t('bestiary.group.class', 'Class / Mortal')],
    ],
    _groupFilter,
    (v) => { _groupFilter = v; paintList(); },
  );

  const srcSel = makeSelect(
    [
      ['all', t('bestiary.filter.allSources', 'All Sources')],
      ['classic', 'Classic'],
      ['dex', 'Enemy Expansion'],
      ['mw', 'Morrowind'],
    ],
    _sourceFilter,
    (v) => { _sourceFilter = v; paintList(); },
  );

  const progSel = makeSelect(
    [
      ['all', t('bestiary.filter.allProgress', 'All Status')],
      ['discovered', t('bestiary.filter.discovered', 'Discovered')],
      ['mastered', t('bestiary.filter.mastered', 'Mastered')],
      ['unknown', t('bestiary.filter.unknown', 'Unknown')],
    ],
    _progressFilter,
    (v) => { _progressFilter = v; paintList(); },
  );

  filters.append(grpSel, srcSel, progSel);

  const list = el('div', 'bst-list');
  const detail = el('div', 'bst-detail');

  const fullData = isBestiaryFullData();

  function paintDetail(id) {
    _focusSpeciesId = id;
    if (id == null) {
      detail.replaceChildren(el('div', 'bst-empty', t('bestiary.selectCreature', 'Select a creature to view its dossier.')));
      return;
    }
    const tier = bestiaryTier(entity, id);
    if (tier < 0 && !fullData) {
      const sp = allSpecies.find((s) => s.id === id);
      detail.replaceChildren(
        el('div', 'bst-unknown-card',
          t('bestiary.unknownEntry', '{name} has not been encountered yet. Encounter, inspect, slay, or pacify it in Tamriel to begin its dossier.', {
            name: sp?.name ?? `#${id}`,
          }),
        ),
      );
      return;
    }
    renderBestiaryCard(detail, {
      mobileType: id,
      playerEntity: entity,
      fetchBytes: fb,
    });
  }

  function paintList() {
    const q = _searchText.trim().toLowerCase();
    const filtered = allSpecies.filter((sp) => {
      if (q && !sp.name.toLowerCase().includes(q)) return false;
      if (_groupFilter !== 'all' && sp.group !== _groupFilter) return false;
      if (_sourceFilter !== 'all' && sp.source !== _sourceFilter) return false;
      const tier = bestiaryTier(entity, sp.id);
      if (_progressFilter === 'discovered' && tier < 0) return false;
      if (_progressFilter === 'mastered' && tier < 4) return false;
      if (_progressFilter === 'unknown' && tier >= 0) return false;
      return true;
    });

    if (_focusSpeciesId == null || !filtered.some((s) => s.id === _focusSpeciesId)) {
      _focusSpeciesId = filtered[0]?.id ?? null;
    }

    list.replaceChildren();
    if (!filtered.length) {
      list.append(el('div', 'bst-empty', t('bestiary.noMatches', 'No creatures match these filters.')));
      paintDetail(null);
      return;
    }

    for (const sp of filtered) {
      const tier = bestiaryTier(entity, sp.id);
      const row = el('button', `bst-row${sp.id === _focusSpeciesId ? ' on' : ''}${tier < 0 && !fullData ? ' unseen' : ''}`);
      row.type = 'button';
      const nameSpan = el('span', 'bst-row-name', tier < 0 && !fullData ? '???' : sp.name);
      const badge = el('span', 'bst-row-tier', tier >= 4 ? '★' : tier >= 0 ? `T${tier}` : '—');
      row.append(nameSpan, badge);
      row.addEventListener('click', () => {
        for (const c of list.children) c.classList.remove('on');
        row.classList.add('on');
        paintDetail(sp.id);
      });
      list.append(row);
    }
    paintDetail(_focusSpeciesId);
  }

  search.addEventListener('input', () => {
    _searchText = search.value;
    paintList();
  });

  rail.append(summary, search, filters, list);
  wrap.append(rail, detail);
  body.append(wrap);
  paintList();
}
