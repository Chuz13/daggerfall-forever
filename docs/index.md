---
layout: doc
aside: false
---

# Daggerfall Forever (DFF)

**Daggerfall Forever** is an open-source, single-player, offline-first fork of **upstream DFO** (itself built on the Daggerfall Unity foundation). Its goal is to deliver a self-contained, modular, and deeply customizable single-player Daggerfall experience - with zero monetization, no persistent MMO servers, and full player control over every system.

> *Your game, your rules. Open source, customizable, without monetization, and expanded with new gameplay systems.*

**Community:** Join the official [Daggerfall Forever Discord](https://discord.gg/HVGrJFmYa) to share feedback, mod ideas, and bug reports.

---

## Core Vision & What DFF Changes

* **Purely Offline Single-Player:** Removes monetization, the Aura Armory, online shop, cloud accounts, and live-service/MMO tails while keeping isolated save and `userData` folders so your upstream DFO saves remain untouched.
* **Offline Starfall & Morwen's Questline:** Play the Starfall progression and Morwen's questline completely offline on your own schedule.
* **Offline Firmament:** Allocate and progress through Firmament constellations locally without requiring an online server.
* **Offline Professions & Gathering:** Train gathering and crafting professions and use the materials bag offline.
* **Offline Player Housing & Shipyards:** Purchase, furnish, and manage player homes and shipyards offline.
* **Unified Empire Banking:** Access a unified bank account across all Empire regions.
* **24/7 City Infrastructure:** Toggleable 24/7 city services, shops, and guild halls so towns stay alive on your schedule.
* **Apotheosis: Path of CHIM:** Ascend from mortality to Godhood via the `_APOTHEO` main questline (13-Artifact Sacrifice or Mantella Usurpation), wield 4 Divine Portfolios, cast **Scroll of Aurbis** miracles, and wage 4X geopolitics against 16 deities across 71 regions with subterranean cult sanctuaries, roadside shrines, religious wars, Living Religion (townsfolk preaching, public miracle influence & Apostasy, unique portfolio Champion auras), Hostile Champion Hunts & Judgment, Travel Map `G` Divine Influence heatmap, 3-tier Endgame 4X escalation (`36/56/71`), 3-Trial Avatar Gauntlet, **Pax Amaranth** (all 4 Portfolios, 6 Global Words, Sovereign Godly Weapon), and full 26-language localization.
* **Elder Scrolls Relics (Artefactorium):** Adds **67 iconic Elder Scrolls Relics** (utility relics, 1H/2H weapons, bows, staves, shields, armor, cloaks, and jewellery) with custom pixel art, live HUD buff/cooldown cards, **The Codex (`X/67`)** in Reforge, **Coven Daedric Reliquary (`X/29`)** exchange, 26-language localization, and full **Ascension 13-Artifact Shattering** integration.
* **Visual & Performance Upgrades:** Adds 4-stage graphics upgrades (colored ambient occlusion, enhanced character lighting, sunlit atmospheric fog, water caustics, backlit foliage, dynamic player light shadows, surface micro-detail, winter snow sparkle, AgX filmic grading, Dual-Kawase bloom, plus optional FXAA, CAS sharpening, and sun contact shadows) alongside faster offline boot/save loading and broad FPS and stutter optimizations.
* **Combat Balance & Modular Difficulty:** Rebalances single-player combat around lethal, tactical fights without damage sponges — featuring 4 one-click Difficulty Presets (`Classic DFU`, `Balanced DFF`, `Veteran`, `Hardcore`), Combat Lethality tiers (including `Easy`), AoE Friendly Fire controls, Early Hero Threat Scaling (Lv.5+), 4-tier Regional Risk Zones across all 71 regions, Hard Player Stagger & Level 5+ telegraphed blows, Live Reflexes scaling, role-balanced Tactical Enemy Packs, revamped `BOSS_TRAITS`, a 3-Tier Nemesis overhaul, and gear/set/passive Stat Overcap (>100).
* **Vermintide-Inspired Combat Feel, Active Block & Parry:** Modernizes melee combat with weapon-weighted impact recoil/shake, steel/armor/wall sparks, white-gold crit flashes, Vermintide-style hitmarkers, layered impact audio, hitstop & rare finishing slow-mo, directional damage arcs, rear-attack whoosh warnings, directional camera blood, low-HP crimson pulse, killstreak callouts, Active Block / Timed Parry / Shove / Riposte (`Mouse2`) with 1P/3P 3D & 2D guard poses, optional Modern Mouse Combat, and a one-click **Combat feel preset** (`Classic DFU` | `Subtle` | `Vermintide`) over 12 granular settings.
* **Smooth 2D Weapon Animation:** Adds smooth 2D weapon animation, dynamic edge extension, motion blur (inspired by Seluje), and polished Weapon Widget `DoubleScaleTextures`/Inertia & Diverse Weapons rendering.
* **Living Tamriel (Beta):** Adds 41 crisis encounters routed to a full canonical reputation matrix, 10 ambient pleas, Bandit Holdup ambushes with Underworld/Thieves Guild kin & kingpin recognition, standalone Undead Horde Invasions, dynamic settlement prosperity & shop quality shifts, road checkpoints, urban skirmishes, naval incidents, multi-day companion contracts, roaming adventurer intel, and reputation consequences.
* **Procedural Mini-Locations (Mini-Dungeons):** Populates wilderness and oceans across all 71 regions with 21 built-in ephemeral sites (overworld ruins, underground caves/crypts/cellars, and procedural sea islands) featuring `250m` first-person travel interrupts, cohesive faction groups, Leader Minibosses, locked strongboxes, and Blueprint v1 JSON modding.
* **Lore-Accurate Tamriel Map:** Relocates 32 cities and 3 mountain spines to match classic Elder Scrolls geography, with a reshaped Auridon coast and smoothed island rings on the intro map.
* **Full 71-Region Offline Parity:** Delivers curved-road `Follow Paths`, real province dungeons, province-specific taverns, harbours, and live paperdoll backgrounds across all 71 regions of Tamriel.
* **Necromancy & Lichdom:** Progress from mortal necromancer to Lich and Ancient Lich with a dedicated Pause tab, minion AI stances, `Animate Dead` / `Mass Animate Dead`, and dark arts settings.
* **Racial Overhaul:** Optional live-toggleable overhaul across all 8 playable races with favored weapon scaling, resistances, Spellsword Resonance, Green Pact, Night Vision, and Hist Regen.
* **Custom Skills Framework, Armor Skills, Chronomancy, Conjuration & Blood Magic:** Dual-key custom skill system (`modId:slug`) powering 3 opt-in **Armor Skills** (`Light`, `Medium`, `Heavy`), the opt-in **Chronomancy** time-magic school (6 Spellmaker effects, 8 spells, **Chain** spell form), the built-in **Conjuration** school (`On` by default: 12 Bound Weapon forms, Bound Arrows, 8 Summons, Planar Mark, Void Swap, Sever the Pact, 12 vendor spells), and the bundled **Blood Magic (Hemomancy)** mod showcase (6 effects, 8 spells, HP-funded casting).
* **Expanded Survival (Climates & Calories):** Expanded survival tiers, drink buffs, and Character Sheet Penalties/Boon tooltips.
* **NWN-Style Combat & Event Log:** Dedicated Neverwinter Nights-inspired combat and event log panel.
* **Portable Alchemy:** Brew potions anywhere on the road with portable alchemy support.
* **Item Quality & Shop Rolls:** Craftsmanship quality tiers and expanded shop item generation.
* **Dynamic Perks:** Unlockable gameplay perks integrated into character progression.
* **Native JS/JSON Modding:** Lightweight, zero-compiler Mod API v2 with Mini-MCM settings, live HUD chips, 26-language mod locales, custom skills & Spellmaker effects (`api.skills`, `api.spells.registerEffect`, `api.modifiers.castPayment`), custom items/spells/legendaries, Safe-Save isolation, Hot-Rescan, and 14 bundled mods (auto-updated on client updates).
* **Texture & Music Replacement Packs:** Ships with *Vanilla Enhanced*, *Sands of the Alik'r*, and *Snowfall* enabled by default, and supports attaching loose DFU texture (`.png`) and music (`.ogg`/`.mp3`/`.flac`/`.wav`) packs, texture-only LZ4 `.dfmod` bundles (scripts/audio/meshes not supported), and limited ambient sound overrides (`AmbientCrickets.wav`, `AmbientDistantHowl.wav`).

---

## Documentation Sections

| Section | What You Will Find |
| :--- | :--- |
| **[Combat Balance & Difficulty](/balance/)** | Full 7-block balance breakdown: 4 Difficulty Presets, Combat Lethality, Hero Threat Scaling (Lv.5+), 4-tier Regional Risk Zones across 71 regions, Hard Player Stagger & Lv.5+ tells, Live Reflexes, Tactical Enemy Packs, 11 `BOSS_TRAITS`, 3-Tier Nemesis overhaul, and Stat Overcap (>100). |
| **[Apotheosis: Path of CHIM](/apotheosis/)** | Complete Mortal-to-Godhood progression (Stage 0 Fate Weight, Stage 1 Direnni Siege & Shadow Duel), 4 Divine Portfolios, Faith & Scroll of Aurbis miracles, 16-deity Pantheon 4X across 71 regions, Living Religion, Champion Hunts & Judgment, Travel Map `G` Divine Influence overlay, Endgame 4X Crisis, Avatar Trials, Pax Amaranth, Sovereign Weapon, and Settings. |
| **[Elder Scrolls Relics (67)](/artifacts/)** | Full guide to all 67 Elder Scrolls Relics (*Artefactorium*): effects, dungeon/sea & Coven Daedric Reliquary (`29`) obtain locations, Reforge Codex (`67`), HUD cards, and Ascension 13-Artifact Shattering. |
| **[Living Tamriel](/living-tamriel/)** | What to expect in the living world (41 crisis encounters with canonical reputation routing, 10 ambient pleas, Bandit Holdup encounters with Underworld/Thieves Guild kin & kingpin recognition, dynamic settlement prosperity & shop quality shifts, multi-day companion contracts, tactical packs, 3-tier Nemesis, wager sparring polish), lore-accurate 71-region Tamriel parity, RCF, and every LT setting *(Beta)*. |
| **[Mini-Dungeons](/mini-dungeons/)** | 21 built-in procedural mini-locations (overworld ruins, underground caves/cellars/crypts, and sea islands) across all 71 regions, `250m` travel interrupts, cohesive faction groups, Leader Minibosses, locked strongboxes, 5 live settings, and Blueprint v1 modding. |
| **[Necromancy & Lichdom](/necromancy/)** | Complete progression from Mortal to Necromancer, Lich, and Archlich, Pause `Lichdom` tab, all 11 spells, minion control & upkeep, Harvest crime & Disguise-break rules, Nexus hotkeys, and all Necromancy settings. |
| **[Racial Overhaul](/racial-overhaul/)** | Optional live-toggleable overhaul for all 8 playable races: DPS-homogenized favored weapon scaling, resistances, Spellsword Resonance, Green Pact, Night Vision, Hist Regen, 8-race quick start, and `raceaudit` diagnostics. |
| **[Custom Skills & Magic Schools](/custom-skills/)** | Custom Skills Framework overview, opt-in **Armor Skills** (Light/Medium/Heavy), opt-in **Chronomancy** (6 effects, 8 spells, Chain form), built-in **Conjuration** (12 Bound Weapons, Bound Arrows, 8 Summons, Void Swap, Sever the Pact, 12 spells), and the bundled **Blood Magic** mod (6 effects, 8 spells, HP casting & MCM settings). |
| **[Global Non-LT Changes](/features/global-changes)** | All global gameplay and technical changes outside Living Tamriel: Combat Balance overhaul, Stat Overcap (>100), lore-accurate Tamriel geography & offline parity, Offline Starfall, NWN-style Combat & Event Log, Climates & Calories tiers, drink buffs & Character Sheet Penalties, Rest selection clock, offline housing, firmament, banking, Morrowind visual splits, Paperdoll 3D mode, `Shift+FollowPaths` travel, campaign cinematics, portable alchemy, and test presets. |
| **[Settings Outside DFF Tab](/features/settings-reference)** | Exact menu locations, defaults, and effects for every DFF setting placed in standard tabs (`Graphics`, `Gameplay`, `Combat` including Difficulty Presets & Balance controls, `World`, `Interface`) and the Profile / Look card. |
| **[Modding](/modding/)** | Capabilities of the native JS/JSON mod system (plus `<userData>/Mods/` seeding and texture/sound replacement packs), how to start modding, and walkthroughs of all 14 bundled mods. |
| **[Console Commands](/reference/console-commands)** | Complete command reference (including `gfx`/`visuals`, `bootprofile`, `md_*`, `living holdup`, `difficulty`, `lethality`, `risk`, `reflexes`, `stagger`, `combat_preset`, `combat_feel`, `combat_block`, `combat_mouse`, `combat_test`, `testtrait`, `give_stat_gear`, `relic`, `esrelic`, `spawn_revenant`, `spawn_spar`, `spar_debug`, `sethp`, `setmp`, `foe_bodies`, `raceaudit`, `conjure_spells`, `conjure_status`, `starfall`, `survival`, `living`, `apotheosis`/`apo`, and Archlich aliases), syntax, chaining rules, and partial name matching guide. |
