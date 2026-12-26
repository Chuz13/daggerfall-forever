---
name: dff-cohesion-and-toggles
description: Cross-system cohesion, dual-core combat/magic parity (formulas vs PCAAO, RRI, CSF, isRealEffect), toggle-safety, companion/encounter contracts, asset/audio precedence, pre-co-op world.js thin-wiring discipline, and wave-based non-regression verification protocol for Daggerfall Forever.
---

# Cross-System Cohesion, Toggle-Safety & Non-Regression Protocol

Follow every rule below whenever modifying shared combat/magic pipelines, live toggles, bundled/native mods, companion pools, world-event pacing, asset/audio precedence, or cross-system docs.

---

## 1. Dual-Core & Extension Parity Matrix
- **Combat (`formulas.js` vs `pcaao.js`)**: `pcaao` (`src/combat/pcaao.js`) is ON by default. Any combat perk (`perkRegistry.js`), material-immunity bypass (`Planar Volley`, `apotheosisGodWeapon`), skeletal check (`isSkeletalTarget`), riposte/parry/stagger hook, or durability modifier (`getQualityConditionLossMultiplier`) MUST be wired in BOTH `src/combat/formulas.js` and `src/combat/pcaao.js`.
- **Armor & Quality (`RRI` + `items-quality`)**: Always resolve armor material via `rriNativeMaterialValue(item)` + `familyOfNative(mat)` (never raw `item.material`). Apply `_qualityArmorModifierResolver` to custom/RRI armor branches too, and avoid double-dipping `item.quality` between `items-quality` and DFO Crafting/Tempering.
- **Magic & CSF (`isRealEffect` + `skillRegistry.js`)**: Never filter spells with `e.type >= 0` or `e.type > -1` — string-keyed spells (`dff:*`, `mod:*`) have `type: -1`; always use `isRealEffect(e)`. Never assume skill IDs `0..34` cover all skills — query `skillRegistry.js` metadata in `skillSoftcap.js` (Master Skills `100-200`), `oblivionLeveling.js`, `apotheosisCore.js` Fate Weight, `apotheosisLive.js` Shadow Resist, and `skillBooksData.js`.

---

## 2. Toggle-Safety & Mid-Playthrough Switch Contract
- **No Boot-Time Caching of Live Toggles**: Never cache live-toggleable `getPref(...)` results or doors (`activeHomes`, `profBook`, `firmBook`) once in `bootWorld()`. Resolve lazily or synchronize via `addPrefListener`.
- **Single Canonical Gate**: Every toggleable system MUST use one canonical gate helper (e.g., `isNecroActive()`) across all entry points (spells, rituals, UI tabs, city law, ambushes, world ticks) — never mix `FORK_FLAGS` checks with `getPref` checks.
- **No Silent Shutdown Cascades**: Toggling one system OFF must not invisibly disable unrelated systems (`lootRarity` must not silently kill `heroThreat` or `esRelics`; `offlineProfessions` must not silently kill `offlineChapters` or `offlineMarket`).
- **Dormant Save State Preservation**: `modSaveData.js` must stash unknown/unregistered mod keys across saves so disabling a mod and saving never erases `api.storage`. `offlineHousing` must never orphan chest contents; follow `dffParley`'s `handleParleyOffRescue` pattern.
- **Locale-Safe `All Off` / `Restore` / `Reset everything`**: Keep stable canonical values separate from translated `shown` labels; declare `classic` on any tiered row whose off-state label is not verbatim `'Off'`; include `port:*` prefs in global reset (`resetEverything()`).
- **Offline UI Hygiene (`org2_options.test.js` Bijection)**: Hide disabled `FORK_FLAGS` items (`ENABLE_SHOP`, `ENABLE_ONLINE_PLAY`, `ENABLE_ARMORY`, `ENABLE_DFO_RAIDING_PARTIES`, `ENABLE_MODS`) in `itemNodes`, `itemMatches`, `modsIndexRows`, and changed counters — NEVER delete them from `settingsMap.js` or `portPool()`.

---

## 3. Modifier Units & Supernatural Stacking Contract
- **Percentage Units**: `entity._mods.fatigueLess` and `entity._mods.fallLess` are integer percentages (`0..100`, divided by `100` at consumers) — NEVER pass `0..1` decimals.
- **Fatigue Scale**: Internal `entity.fatigue` is `64x` display FP (`FATIGUE_MULTIPLIER = 64`) — never mix raw and display FP in drain or restore hooks.
- **By-Design Supernatural Stacking**: `Vampire / Werewolf / Lich` are mutually exclusive via `entity.racialOverride`, while **Ascended God (`entity.apotheosis`) intentionally stacks** with all three. Keep the death-rebirth priority chain clean (free saves such as Stendarr before paid `150 Faith` God Rebirth; preserve incubating Vampirism/Lycanthropy diseases; avoid unintended fallthrough into `+30d` Lich reconstitution or forced trial ejection).

---

## 4. Companion, Law & Travel Pacing Contract
- **`companionSlots.js` Ownership**: `COMPANION_SLOTS` (`3`) is strictly reserved for Naval Crew and Sworn Revenants — never register independent summon/minion pools (`undead`, `conjuration`, `parley`, `champions`) there or `revenantAshoreTick()` will auto-evict Revenants.
- **Full Allied Wiring**: Wire every allied body pool into `companionBodies()` (ally heal/buff), `bodyCapsules()`, `isAoeAlly()`, and explicit persistence/town rules.
- **Travel Interrupt Pacing**: Fast-travel interrupts must honor mutual exclusion and cooldowns (skip `warmAshesPostTravel()` when an interrupt already fired; Witch-Hunters require cooldowns and the `<180m` gate; Wagon Upkeep charges actual `travelMinutes`).
- **Canonical Crime State**: Crime and bounty hooks must read/mutate canonical `legalRep` and `crimeCommitted` in `court.js`/`standingHost.js` — never invent shadow `regionalBounties`.

---

## 5. Asset & Audio Precedence Contract
- **2D Icon Precedence**: `hasPlayerReplacement()` (Replacements Pane) > Morrowind Item Icons > Loose/Mod Packs > Classic ARENA2.
- **Single Exterior Wind Bed**: Keep one active exterior wind bed (`windAudio` yields when `windfall` audio is active, mirroring `better-ambience` yielding to `immersive-footsteps`).
- **External Music Silence**: `SEA_SCORE_SILENCE` must call `fadeOut()` even when `music.current === null` so external `<audio>` delegates (`mwMusic`, Mod API music) fade cleanly.

---

## 6. Wave-Based Non-Regression Verification Protocol
- **Cumulative Ratchet**: Record every fixed cross-system contract as a permanent test in `test/systems/dff_cohesion_contracts.test.js` (registered in `tools/testDff.mjs` and `tools/testOffline.mjs`). Each wave adds `COH-W1..W7` and re-runs all earlier groups.
- **3-Tier Verification Pyramid**:
  - **Tier A (every wave, ~15–25s)**: wave unit tests + `dff_cohesion_contracts.test.js` + scoped legacy tests touching edited files + `npm run gates` + `npm run lint` + `npm run types` + `npm run build`.
  - **Tier B (every 2 waves & final, ~30s)**: `npm run test:dff` + `npm run test:offline` + `node --test test/render/boot2.test.js`.
  - **Tier C (manual, 3–5 min/wave)**: targeted copy-paste console QA scripts verified against `src/systems/consoleCommands.js` (no full-game replay between waves; Playwright only on explicit approval from "13").

---

## 7. Pre-Co-op `world.js` Discipline & Refactoring Gate
- **Thin Wiring Only (Soft-Freeze `world.js` Growth)**: Implement new DFF features in dedicated modules (`src/systems/...` or `src/scenes/*Host.js`) and wire them into `src/scenes/world.js` with minimal call sites (target 3–10 lines). Avoid adding new local `let` closure sprawl inside `bootWorld()` or eager `HOST-SPLIT` boot getters (TDZ hazard).
- **Legacy Standalone Hosts Frozen**: Real gameplay and future co-op execute exclusively inside `world.js` (+ `worldModes.js`, `interiorContext.js`, `dungeonContext.js`). Do not port new DFF gameplay features into legacy URL-param dev hosts (`exterior.js`, `interior.js`, `dungeon.js`); only touch them for shared render, camera, or probe fixes.
- **Co-op Readiness Classification**: For every new DFF feature added prior to local co-op (`app/lib/privateHost.mjs`), explicitly document its expected `online === true` behavior (`client-local`, `disabled in co-op`, or `requires relay sync`) and preserve dormant `online` branches (`~975` refs in `world.js`) so upstream DFO improvements remain portable.
- **Deferred `world.js` Refactoring Gate (`Post-Co-op v0.1`)**: Do **not** launch a broad structural refactor of `world.js` before `app/lib/privateHost.mjs` Co-op v0.1 runs locally with 2+ clients (refactoring blind while `ENABLE_ONLINE_PLAY: false` risks silent netcode/TDZ breakage and wrong host/client authority splits). Once Co-op v0.1 is live, refactor incrementally (Strangler Fig) in upstream-compatible `HOST-SPLIT` style: explicit `WorldContext` + unified `onSessionReset` QuickLoad registry + 6–8 phase controllers (`boot`, `input/pause`, `frameLoop`, `transitions`, `saveLoad`, `combat`, `netBridge`, `dffLifecycleHooks`), verifying both offline and co-op on each step.
