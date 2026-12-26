// @ts-check
// ═══════════════════════════════════════════════════════════════════
// OFFLINE NOTICE BOARD MARKET TAB (Daggerfall Forever — Phase 1)
//
// Buy-only regional market tab reusing Enhanced Plus `.market-*` styling:
//   - Goods (LT adventurer dungeon trophies & wayfarer finds)
//   - Crafted (local artisans + minor Cook dishes & Mason stonework)
//   - Materials (Wave 6B regional & climate harvester lots)
//   - History (7-day material medians & recent purchases)
// Plus an `On the road` panel tracking in-game courier deliveries.
// ═══════════════════════════════════════════════════════════════════

import {
  CRAFTED_FAMILIES,
  GOODS_FAMILIES,
  MARKET_FAMILIES,
  goodFamily,
  marketCatalogue,
  wearOf,
  wearText,
  goldText,
  medianText,
} from '../net/marketLaw.js';
import { QUALITY_NAMES, MASTERWORK, recipeById } from '../net/recipeLaw.js';
import { isMasterWork } from '../net/masterLaw.js';
import { RARITIES, rarityOf, rarityRank } from '../systems/loot/lootRarity.js';
import { itemLongName, itemQualityText } from '../systems/item/itemInfo.js';
import { itemLookRows } from '../systems/item/itemLook.js';
import { isCraftedFurniture } from '../systems/smithItems.js';
import { t } from '../systems/textManager.js';
import { pictureNode, frameWake } from './menu/menuGlyphs.js';
import { packCardNode, packTierWord } from './packPicker.js';
import { medianLineNode } from './marketTab.js';
import { typedField } from './workSift.js';
import {
  readOfflineMarket,
  buyOfflineListing,
  pollOfflineMarketDeliveries,
  hasInTransitOfflineDeliveries,
} from '../systems/offlineMarket/offlineMarketStore.js';
import { offlineMarketReachMode } from '../systems/offlineMarket/offlineMarketConfig.js';
import { offlineMarketEffectivePrice } from '../systems/offlineMarket/offlineMarketPricing.js';
import { isOfflineProfessionsActive } from '../systems/offlineProfessions.js';

/** @param {string} tag @param {string|null} [cls] @param {string|null} [text] */
const el = (tag, cls = null, text = null) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const button = (cls, text, onPress) => {
  const b = /** @type {HTMLButtonElement} */ (el('button', `act ${cls}`, text));
  b.setAttribute('type', 'button');
  b.onclick = (e) => {
    e?.stopPropagation?.();
    return onPress();
  };
  return b;
};

const select = (options, value, onChange, label = null) => {
  const s = /** @type {HTMLSelectElement} */ (el('select', 'notice-select market-select'));
  if (label) s.setAttribute('aria-label', label);
  for (const [v, lbl] of options) {
    const o = /** @type {HTMLOptionElement} */ (el('option', null, lbl));
    o.value = v;
    if (v === value) o.selected = true;
    s.append(o);
  }
  s.onchange = () => {
    s.setAttribute('data-chosen', '1');
    onChange(s.value);
  };
  return s;
};

const intOf = (s, lo, hi) => {
  const n = Math.floor(Number(s));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
};

const LISTED_MAT_FAMILIES = Object.freeze(
  MARKET_FAMILIES.filter(([f]) => marketCatalogue().some((c) => c.family === f)),
);

/** Picks a DFICON glyph key for furniture items that have no ARENA2 sprite (`archive: 0`). */
function furnitureGlyphOf(item) {
  const n = String(item?.name ?? '');
  if (/bed|pillow|cot|hammock/i.test(n)) return 'bed';
  if (/chest|trunk|cabinet|wardrobe|cupboard|dresser|crate|barrel/i.test(n)) return 'storage';
  if (/bookcase|shelf|shelves|rack|stand/i.test(n)) return 'shelf';
  if (/lamp|candle|brazier|sconce|lantern|torch/i.test(n)) return 'light';
  return 'furniture';
}

/** Formats an in-game minute duration as readable hours or days. */
export function formatGameEta(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m <= 0) return t('market.offline.here', 'here');
  if (m < 1440) {
    const h = Math.max(1, Math.round(m / 60));
    return t('market.offline.etaHours', '{hours, number}h', { hours: h });
  }
  const d = Math.max(1, Math.round(m / 1440));
  return t('market.offline.etaDays', '{days, number}d', { days: d });
}

function formatDaysLeft(expiresAtMin, worldMin) {
  const remMin = Math.max(0, Number(expiresAtMin) - Number(worldMin));
  const days = Math.max(0, Math.ceil(remMin / 1440));
  return {
    days,
    urgent: days <= 3,
    text:
      days <= 0
        ? t('market.offline.endingSoon', 'ending soon')
        : t('market.offline.daysLeft', '{days, number}d left', { days }),
  };
}

/**
 * Creates the offline notice board Market tab controller.
 * @param {{
 *   region: number,
 *   regionName: string,
 *   townName: string,
 *   townPixel: number[]|null,
 *   hubs: Record<string|number, number[]>|null,
 *   worldMinutes: () => number,
 *   playerEntity: any,
 *   wallet: (region: number) => { gold: () => number, pay: (n: number) => any },
 *   creditStore: (key: string, qty: number, origin?: string) => any,
 *   name: (key: string) => string,
 *   countName: (key: string, n: number) => string,
 *   regionNameOf: (r: number) => string,
 *   picture?: (key: string, wake: () => void) => any,
 *   itemPicture?: (item: any, wake: () => void) => any,
 *   maps?: any,
 *   saveSoon?: any,
 *   say?: (text: string) => void,
 * }} m
 * @param {{ busy: () => boolean, run: (fn: () => Promise<any>) => Promise<void>, rerender: () => void, hush?: () => void, alive: () => boolean }} ui
 */
export function createOfflineMarketTab(m, ui) {
  const st = {
    view: /** @type {'goods'|'crafted'|'materials'|'history'} */ ('goods'),
    family: '',
    rarity: '',
    quality: 0,
    tier: 0,
    search: '',
    sort: 'dear',
    picked: /** @type {string|null} */ (null),
    qty: 1,
    data: /** @type {any} */ (null),
  };

  const wake = frameWake(() => {
    if (ui.alive()) ui.rerender();
  });

  const goldNow = () => {
    try {
      return Math.max(0, Math.floor(Number(m.wallet(m.region)?.gold?.()) || 0));
    } catch {
      return 0;
    }
  };

  const itemNameOf = (row) => {
    if (!row) return '';
    if (row.kind === 'material') return m.name(row.material);
    try {
      const n = row.item ? itemLongName(row.item) : null;
      if (n) return n;
    } catch {
      /* fallback */
    }
    return row.item?.name || recipeById(row.recipeId)?.name || 'Item';
  };

  function load() {
    const wm = m.worldMinutes();
    if (hasInTransitOfflineDeliveries()) {
      pollOfflineMarketDeliveries(wm, {
        playerEntity: m.playerEntity,
        creditStore: m.creditStore,
        say: m.say,
        saveSoon: m.saveSoon,
      });
    }
    st.data = readOfflineMarket({
      currentRegion: m.region,
      currentTown: m.townName,
      currentPixel: m.townPixel,
      hubs: m.hubs,
      worldMin: wm,
      maps: m.maps,
    });
  }

  function open() {
    load();
    ui.rerender();
  }

  function go(view) {
    ui.hush?.();
    st.view = view;
    st.family = '';
    st.rarity = '';
    st.quality = 0;
    st.tier = 0;
    st.search = '';
    st.sort = view === 'materials' ? 'cheap' : 'dear';
    st.picked = null;
    st.qty = 1;
    ui.rerender();
  }

  function buy(row) {
    const wm = m.worldMinutes();
    const units = row.kind === 'material' ? intOf(st.qty, 1, row.units) : 1;
    const label = row.kind === 'material' ? `${units} ${m.countName(row.material, units)}` : itemNameOf(row);
    return ui.run(async () => {
      const res = buyOfflineListing({
        listingId: row.id,
        units,
        currentRegion: m.region,
        currentTown: m.townName,
        currentPixel: m.townPixel,
        hubs: m.hubs,
        worldMin: wm,
        playerEntity: m.playerEntity,
        wallet: m.wallet,
        creditStore: m.creditStore,
        say: m.say,
        saveSoon: m.saveSoon,
        label,
      });
      if (!res.ok) return { ok: false, text: res.error || 'Could not purchase.' };
      st.picked = null;
      load();
      if (res.instant) {
        return {
          ok: true,
          text: t('market.offline.boughtHere', 'Purchased {name} for {total}.', {
            name: label,
            total: goldText(res.total),
          }),
        };
      }
      return {
        ok: true,
        text: t('market.offline.boughtCourier', 'Purchased {name} for {total}. Courier arrives in {eta}.', {
          name: label,
          total: goldText(res.total),
          eta: formatGameEta(res.minutes),
        }),
      };
    });
  }

  function walletBar() {
    const reachMode = offlineMarketReachMode();
    const regCount = st.data?.regions?.length ?? 1;
    const reachText =
      reachMode === 'region' || regCount <= 1
        ? t('market.offline.reachHere', 'Current region')
        : t('market.offline.reachNeighbors', 'Region & {count, number} neighbors', { count: regCount - 1 });
    return el(
      'p',
      'market-wallet',
      `${t('market.offline.wallet', 'Your gold (purse & bank): {gold}', { gold: goldText(goldNow()) })} · ${reachText}`,
    );
  }

  function viewsNav() {
    const nav = el('nav', 'market-views');
    const items = [
      ['goods', t('market.offline.viewGoods', 'Goods'), 'own'],
      ['crafted', t('market.offline.viewCrafted', 'Crafted'), 'station'],
      ...(isOfflineProfessionsActive() ? [['materials', t('market.offline.viewMaterials', 'Materials'), 'ore']] : []),
      ['history', t('market.offline.viewHistory', 'History'), 'chart'],
    ];
    const g = el('div', 'market-viewgroup');
    for (const [id, lbl, icon] of items) {
      const b = el('button', `notice-tab market-view${st.view === id ? ' on' : ''}`, lbl);
      b.setAttribute('type', 'button');
      b.setAttribute('data-dficon', icon);
      if (st.view === id) b.setAttribute('aria-current', 'page');
      b.onclick = () => {
        if (st.view !== id) go(id);
      };
      g.append(b);
    }
    nav.append(g);
    return nav;
  }

  function roadPanel() {
    const deliveries = st.data?.deliveries ?? [];
    if (!deliveries.length) return null;
    const wm = m.worldMinutes();
    const box = el('div', 'market-road');
    box.append(el('h4', null, t('market.offline.onTheRoad', 'On the road')));
    for (const d of deliveries) {
      const rem = Math.max(0, Number(d.arrivesAtMin) - wm);
      const from = d.originTown || m.regionNameOf(d.originRegion);
      const eta =
        rem <= 0
          ? t('market.offline.arriving', 'arriving now')
          : t('market.offline.inTransitEta', '{eta} left', { eta: formatGameEta(rem) });
      box.append(el('p', 'market-roadline', `${d.label} — ${from} · ${eta}`));
    }
    return box;
  }

  function filterBar() {
    const row = el('div', 'market-filters');
    const search = /** @type {HTMLInputElement} */ (el('input', 'notice-input market-search'));
    search.placeholder = t('market.offline.search', 'Search');
    search.setAttribute('data-focus', `offmkt-search|${st.view}`);
    search.value = st.search;
    const typed = typedField(search, 250, () => ui.rerender());
    search.oninput = () => {
      st.search = search.value;
      typed();
    };
    row.append(search);

    if (st.view === 'goods') {
      row.append(
        select([['', 'All'], ...GOODS_FAMILIES], st.family, (v) => {
          st.family = v;
          st.picked = null;
          ui.rerender();
        }, 'Family'),
        select(
          [
            ['', 'Any rarity'],
            ['magic', 'Magic+'],
            ['rare', 'Rare+'],
            ['legendary', 'Legendary'],
          ],
          st.rarity,
          (v) => {
            st.rarity = v;
            st.picked = null;
            ui.rerender();
          },
          'Rarity',
        ),
      );
    } else if (st.view === 'crafted') {
      row.append(
        select([['', 'All'], ...CRAFTED_FAMILIES], st.family, (v) => {
          st.family = v;
          st.picked = null;
          ui.rerender();
        }, 'Family'),
        select(
          [
            ['0', 'Any quality'],
            ['2', 'Fine+'],
            ['3', 'Superior+'],
            [String(MASTERWORK), QUALITY_NAMES[MASTERWORK]],
          ],
          String(st.quality),
          (v) => {
            st.quality = Number(v) || 0;
            st.picked = null;
            ui.rerender();
          },
          'Quality',
        ),
      );
    } else if (st.view === 'materials') {
      row.append(
        select([['', 'All'], ...LISTED_MAT_FAMILIES], st.family, (v) => {
          st.family = v;
          st.picked = null;
          ui.rerender();
        }, 'Family'),
        select(
          [['0', 'Any tier'], ...[1, 2, 3, 4, 5, 6].map((n) => [String(n), `Tier ${n}`])],
          String(st.tier),
          (v) => {
            st.tier = Number(v) || 0;
            st.picked = null;
            ui.rerender();
          },
          'Tier',
        ),
      );
    }

    row.append(
      select(
        [
          ['dear', 'Dearest first'],
          ['cheap', 'Cheapest first'],
          ['ending', 'Ending soonest'],
          ['new', 'Newest first'],
        ],
        st.sort,
        (v) => {
          st.sort = v;
          ui.rerender();
        },
        'Order',
      ),
    );
    return row;
  }

  function applyFiltersAndSort(rows) {
    const q = st.search.trim().toLowerCase();
    let out = rows.filter((r) => {
      if (q) {
        const hay = `${itemNameOf(r)} ${r.sellerName ?? ''} ${r.provenanceText ?? ''} ${m.regionNameOf(r.region)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (st.view === 'goods') {
        if (st.family && goodFamily(r.item) !== st.family) return false;
        if (st.rarity) {
          const minRank = RARITIES[st.rarity]?.rank ?? 0;
          if (rarityRank(r.item) < minRank) return false;
        }
      } else if (st.view === 'crafted') {
        if (st.family && recipeById(r.recipeId)?.family !== st.family) return false;
        if (st.quality > 0 && Number(r.item?.quality ?? 0) < st.quality) return false;
      } else if (st.view === 'materials') {
        if (st.family) {
          const cat = marketCatalogue().find((c) => c.key === r.material);
          if (cat?.family !== st.family) return false;
        }
        if (st.tier > 0 && Number(r.tier) !== st.tier) return false;
      }
      return true;
    });

    if (st.sort === 'cheap') out.sort((a, b) => a.price - b.price);
    else if (st.sort === 'ending') out.sort((a, b) => a.expiresAtMin - b.expiresAtMin);
    else if (st.sort === 'new') out.sort((a, b) => b.createdAtMin - a.createdAtMin);
    else out.sort((a, b) => b.price - a.price);
    return out;
  }

  function whereText(row) {
    const origin = row.region === m.region ? row.originTown : `${row.originTown} (${m.regionNameOf(row.region)})`;
    if (row.courier?.instant) return t('market.offline.here', 'here');
    const hazard = row.courier?.crisisHazard ? ' (!)' : '';
    return `${origin} · +${goldText(row.courier?.fee ?? 0)} (${formatGameEta(row.courier?.minutes ?? 0)})${hazard}`;
  }

  function expandedCard(row, wm) {
    const wrap = el('div', 'market-expanded');
    if (row.kind !== 'material' && row.item) {
      const card = packCardNode(
        { item: row.item, name: itemNameOf(row), sub: packTierWord(row.item) },
        { picture: m.itemPicture ?? null, wake, look: itemLookRows, none: '' },
      );
      if (isCraftedFurniture(row.item)) {
        const nopic = card.querySelector('.packpick-nopic');
        if (nopic) {
          nopic.setAttribute('data-dficon', furnitureGlyphOf(row.item));
          nopic.className += ' market-bigglyph';
        }
        card.append(
          el(
            'p',
            'market-furn-note',
            t('prof.page.bench.furniture', 'Furniture goes to your things. Place it in a room of your own with Decorate.'),
          ),
        );
      }
      card.className += ' market-look';
      wrap.append(card);
    }

    const bar = el('div', 'market-bar');
    const ask = el('span', 'market-ask');
    const isMat = row.kind === 'material';
    const qtyNow = () => (isMat ? intOf(st.qty, 1, row.units) : 1);
    const buyBtn = button('primary market-buy', t('market.offline.buy', 'Buy'), () => buy(row));

    const refresh = () => {
      const n = qtyNow();
      const unitPrice = offlineMarketEffectivePrice(row, m.playerEntity ?? null);
      const itemCost = unitPrice * n;
      const fee = row.courier?.instant ? 0 : (row.courier?.fee ?? 0);
      const total = itemCost + fee;
      const left = formatDaysLeft(row.expiresAtMin, wm);
      ask.textContent = fee
        ? `${goldText(itemCost)} + ${goldText(fee)} courier (${formatGameEta(row.courier.minutes)}) = ${goldText(total)} · ${left.text}`
        : `${goldText(total)} · ${t('market.offline.here', 'here')} · ${left.text}`;
      buyBtn.disabled = ui.busy() || goldNow() < total;
    };

    if (isMat) {
      const inp = /** @type {HTMLInputElement} */ (el('input', 'notice-input market-num'));
      inp.type = 'number';
      inp.min = '1';
      inp.max = String(row.units);
      inp.value = String(qtyNow());
      inp.setAttribute('data-focus', `offmkt-qty|${row.id}`);
      inp.oninput = () => {
        st.qty = intOf(inp.value, 1, row.units);
        refresh();
      };
      bar.append(inp);
    }

    refresh();
    bar.append(ask, buyBtn);
    wrap.append(bar);
    return wrap;
  }

  function renderListingRow(row, wm) {
    const isPicked = st.picked === row.id;
    const b = el('button', `market-row${row.kind === 'material' ? '' : ' market-piece'}${isPicked ? ' on' : ''}`);
    b.setAttribute('type', 'button');
    b.setAttribute('aria-expanded', isPicked ? 'true' : 'false');
    b.onclick = () => {
      st.picked = isPicked ? null : row.id;
      st.qty = row.kind === 'material' ? Math.min(row.units, 10) : 1;
      ui.rerender();
    };

    const pic =
      row.kind === 'material'
        ? pictureNode(m.picture?.(row.material, wake) ?? null, el, 'market-pic')
        : pictureNode(m.itemPicture?.(row.item, wake) ?? null, el, 'market-pic');

    const titleText = row.kind === 'material' ? `${m.name(row.material)} ×${row.units}` : itemNameOf(row);
    const titleEl = el('b', null, titleText);
    if (pic) {
      titleEl.prepend(pic);
    } else if (row.kind !== 'material' && isCraftedFurniture(row.item)) {
      const glyph = el('span', 'market-pic market-pic-glyph');
      glyph.setAttribute('data-dficon', furnitureGlyphOf(row.item));
      glyph.setAttribute('aria-hidden', 'true');
      titleEl.prepend(glyph);
    }

    if (row.kind !== 'material' && row.item) {
      const tier = isMasterWork(row.item) ? 'legendary' : rarityOf(row.item);
      const col = RARITIES[tier]?.colour;
      if (col && tier !== 'common') {
        titleEl.style.color = col;
        titleEl.dataset.grimRarity = tier;
      }
    }

    const left = formatDaysLeft(row.expiresAtMin, wm);
    const subParts =
      row.kind === 'material'
        ? [row.sellerName, row.isHomeRegional ? t('market.offline.regional', 'local specialty') : null, left.text]
        : [
            row.sellerName,
            row.provenanceText ?? (row.kind === 'good' ? itemQualityText(row.item) : (row.item && Number.isInteger(row.item.quality) ? QUALITY_NAMES[row.item.quality] : null)),
            row.kind === 'good' ? wearText(wearOf(row.item)) : (isMasterWork(row.item) ? t('market.offline.mastersWork', "Master's Work") : null),
            left.text,
          ];

    const sub = el('span', 'market-quality', subParts.filter(Boolean).join(' · '));
    if (left.urgent) sub.style.color = '#d96b43';

    const unitPrice = offlineMarketEffectivePrice(row, m.playerEntity ?? null);
    const priceLabel = row.kind === 'material' ? `${goldText(unitPrice)} each` : goldText(unitPrice);
    b.append(titleEl, sub, el('span', 'market-price', priceLabel), el('span', 'market-where', whereText(row)));
    return b;
  }

  function renderHistory() {
    const box = el('div', 'market-history');
    const hist = st.data?.history ?? [];
    const ul = el('ul', 'market-list');
    for (const h of hist) {
      const li = el('li', 'market-histrow');
      li.append(
        el('b', null, m.name(h.material)),
        el('span', 'market-units', `${h.units} listed`),
        el('span', 'market-median', `median ${medianText(h.median)} g`),
      );
      const line = medianLineNode(h.line);
      if (line) li.append(line);
      ul.append(li);
    }
    if (!hist.length) ul.append(el('li', 'notice-empty', t('market.offline.noHistory', 'No market prices recorded yet.')));
    box.append(ul);

    const trades = st.data?.recentTrades ?? [];
    if (trades.length) {
      box.append(el('h4', null, t('market.offline.recentTrades', 'Your recent purchases')));
      const tl = el('ul', 'market-list');
      for (const tr of trades) {
        tl.append(
          el(
            'li',
            'market-trade',
            `${tr.label} — ${goldText(tr.total)}${tr.courierFee ? ` (+${goldText(tr.courierFee)} courier)` : ''}`,
          ),
        );
      }
      box.append(tl);
    }
    return box;
  }

  function body() {
    if (!st.data) load();
    const wm = m.worldMinutes();
    const box = el('div', 'notice-cork market-body');
    box.append(walletBar(), viewsNav());
    const road = roadPanel();
    if (road) box.append(road);

    if (st.view === 'history') {
      box.append(renderHistory());
      return box;
    }

    box.append(filterBar());
    const source =
      st.view === 'goods' ? (st.data?.goods ?? []) : st.view === 'crafted' ? (st.data?.crafted ?? []) : (st.data?.materials ?? []);
    const rows = applyFiltersAndSort(source);
    const list = el('div', 'market-rows');
    for (const r of rows) {
      list.append(renderListingRow(r, wm));
      if (st.picked === r.id) list.append(expandedCard(r, wm));
    }
    if (!rows.length) {
      list.append(el('p', 'notice-empty', t('market.offline.empty', 'No wares match your filters on this board.')));
    }
    box.append(list);
    return box;
  }

  return { body, open, load, state: st };
}
