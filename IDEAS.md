# Ideas Backlog (AI Parking Lot)

> **Rules:** Suggestions parked by AI during audits and development. **Never implement anything here without explicit approval from "13".** Keep entries to one concise line; delete items once implemented or declined.
>
> Format: `- [Area] Short idea — why it matters (where noticed)`

## Open Ideas
- [Offline Market / Phase 2] Courier interception & emergent recovery quests — roll interception risk from regional tension/crisis along `delivery.routeRegions`, populate `delivery.interceptData` with bandit/LT-`CUTTHROAT` culprits, tavern rumors/clues, and a dungeon/camp showdown to recover stolen purchases.
- [Offline Market / Phase 2] Player selling (`My listings`) via `patronLaw.js` & Masterwork auctions — let players list gear/crafts/materials for gold bought over in-game time by LT adventurers and townsfolk, plus competitive bidding on rare Masterworks/Legendaries.
- [Firmament / CSF] Optional Firmament constellation nodes for CSF skills (Conjuration, Chronomancy, Armor Skills, Alchemy, Parley) — extends Renown progression to modern DFF builds.
- [Companions / Balance] Optional global active-follower cap setting across all allied pools (Crew, Revenants, Parley, Conjuration, Undead, Champions, LT Adventurers) — prevents 20+ ally corridor clutter while preserving player choice.
- [Camera / 2D TP] 3P Orbit Camera support for 2D Eye of the Beholder mode — brings parity with Morrowind 3D third-person camera controls.
- [Open World / Pacing] Shared Exterior Encounter Director cooldown/budget across LT, Mini-Dungeons, WoD camps, Risk Hotspot Colossi, Starfall, and Camp Encounters — prevents stacked simultaneous spawns on one pixel.
- [Architecture / world.js] Post-Co-op v0.1 Strangler-Fig refactor of `world.js` — defer until `app/lib/privateHost.mjs` local co-op (2+ clients) is live so both offline and online paths are verified together; extract a shared `WorldContext`, unified QuickLoad/session reset registry, and 6–8 phase controllers (`boot`, `input/pause`, `frameLoop`, `transitions`, `saveLoad`, `combat`, `netBridge`, `dffLifecycleHooks`) in upstream-compatible `HOST-SPLIT` style (`src/scenes/world.js`)
