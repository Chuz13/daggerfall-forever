# Project Status

> **Rules:** Keep this file short (<100 lines). Update only on completed tasks/commits. Delete items that are no longer true. `Recent` holds **at most 10 entries (FIFO)** — drop the oldest when adding a new one.

## Waiting on 13
- None.

## Open Threads / Unpushed
- None (`main` synced with `origin/main`).

## Recent (max 10, FIFO)
- **2026-12-02** — Updated documentation (`docs/` & `README.md`) for `v0.7.4` (complete Apotheosis Phases 4.2–4.4: Champion Hunts & Judgment, Travel Map `G` overlay, 36/56/71 Endgame 4X, 3-Trial Avatar Gauntlet, Pax Amaranth, Sovereign Weapon, and `apo hunt`/`judge`/`crisis` commands).
- **2026-12-02** — Release prep `0.7.4`: bumped version (`package.json`, `app/package.json`, diagnostics) after completing Apotheosis (Phase 4.4 Endgame 4X, Avatar Trials, Pax Amaranth, Sovereign Weapon, 26-locale sync).
- **2026-12-01** — Merged `fix/ci-gate-apotheosis-types`: fixed all 8 `tsc` errors blocking CI `gate` (`apotheosisStage2.js`, `apotheosisChampionFate.js`, and `apotheosisMapOverlay.js` `provinceRings()` fallback).
- **2026-12-01** — Release prep `0.7.3`: bumped version (`package.json`, `app/package.json`, diagnostics) for Dynamic Snow shader hotfix.
- **2026-12-01** — Merged `fix/snowfall-shader-sddist-wetv`: declared `camVec`/`sdDist`/`wetV` in `snowTerrainFs` (`src/render/snowfallGlsl.js`), added static slice-contract test in `snowfall1_runtime.test.js`, and added real WebGL2 `tools/shaderCompileProbe.mjs` (38/38 shaders linked).
- **2026-12-01** — Updated documentation (`docs/` & `README.md`) for `v0.7.2` (Visual Overhaul Stages 1–4, offline fast-boot & perf pass, Apotheosis 4.1 Living Religion, Bandit Holdup 360°, console commands).
- **2026-12-01** — Release prep `0.7.2`: bumped version (`package.json`, `app/package.json`, diagnostics), fixed `timer?.unref?.()` TS errors in `apotheosisCultHost.js`, and aligned CSA save boat/cabin checks in `deepWatersRectsCache.js` & `offlineLoadFast.js`.
- **2026-12-01** — Merged `chore/gates-engineering-cleanup`: fixed stale `CA1` quote in `playerEntity.js`, marked `BAY-OWN:` key in `deepWatersRectsCache.js`, and moved upstream style checks to `npm run gates:style` (`npm run gates` green).
- **2026-12-01** (`333b4ebd`) — Merged `chore/workflow-status-ideas-rules`: added workflow/reporting contract (Rules 18–23, Owner Wins) to `.agentrules` and initialized `STATUS.md` & `IDEAS.md`.
- **2026-12-01** (`3fc1d09c`) — Merged `feat/apotheosis-4-1-living-religion`: fixed `townTalk` preach crash, instant Moonseed Shadows aura + venom damage, Aurbis UI feedback & QA console helpers.
