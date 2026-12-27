# Combat Balance & Modular Difficulty

**Daggerfall Forever (DFF)** rebalances single-player combat around lethal, tactical encounters rather than bloated damage sponges. Every pillar of the combat curve is modular and live-configurable under **Settings → Combat → Enemies** (with immediate effect on newly spawned enemies and encounters).

---

## 1. Difficulty Presets (`difficultyPresets.js`)

Four one-click presets configure all 9 combat balance controls together (switching any individual row automatically shows **Custom**):

| Setting | `Classic DFU` | `Balanced DFF` *(Default)* | `Veteran` | `Hardcore` |
| :--- | :---: | :---: | :---: | :---: |
| **Enhanced AI** (`enhanced-ai`) | `Off` | `On` | `On` | `On` |
| **Combat Lethality** (`combat-lethality`) | `Classic (1.0x)` | `Classic (1.0x)` | `Sharp (1.25x dmg)` | `Lethal (1.45x dmg)` |
| **Regional Risk Zones** (`regional-risk-zones`) | `Off (Uniform)` | `Standard` | `Standard` | `Harsh` |
| **Hero Threat Scaling** (`hero-threat-scaling`) | `Classic (Lv.10+)` | `Early (Lv.5+)` | `Early (Lv.5+)` | `Early (Lv.5+)` |
| **Tactical Stagger & Tells** (`tactical-stagger`) | `Classic (Lv.10+, Soft)` | `Tactical (Lv.5+, Hard)` | `Tactical (Lv.5+, Hard)` | `Tactical (Lv.5+, Hard)` |
| **Tactical Enemy Packs** (`tactical-packs`) | `Off` | `On` | `On` | `On` |
| **Wilderness Mob Traits** (`living-mob-traits`) | `Off (0)` | `Mid (2)` | `Mid (2)` | `High (3)` |
| **Dungeon Mob Traits** (`living-dungeon-mob-traits`) | `Off (0)` | `Mid (2)` | `Mid (2)` | `High (3)` |
| **Fatigue & Stamina** (`fatigue-mode`) | `Classic DFU` | `Combat Stamina` | `Combat Stamina` | `Combat Stamina` |

> Legacy `v0.9.1` saves using the `Classic DFU` Difficulty Preset automatically migrate to `fatigue-mode: Classic DFU` so classic exertion rules are preserved.

---

## 2. Combat Lethality (`combatLethality.js`)

Raises enemy damage while keeping enemy health multipliers modest so high-tier combat stays dangerous without turning fights into attritional sponges:

| Preset | Enemy Damage | Enemy Health |
| :--- | :---: | :---: |
| **`Easy`** | `0.50x` | `0.50x` |
| **`Classic`** *(Default)* | `1.00x` | `1.00x` |
| **`Sharp`** | `1.25x` | `1.05x` |
| **`Lethal`** | `1.45x` | `1.10x` |
| **`Brutal`** | `1.75x` | `1.20x` |

* **Direnni Tower Hard-Mode Attenuation:** Direnni Tower's extra `1.3x` damage multiplier automatically attenuates by `baseMult / sqrt(damageMult)` whenever Combat Lethality is above `Classic`, preventing unfair one-shots on `Lethal` or `Brutal`.

---

## 3. Hero Threat Scaling (`heroThreat.js`)

Vanilla Daggerfall monsters stop scaling past their bestiary row, creating a steep mid-game difficulty drop as player stats, skills, and gear compound. **Hero Threat Scaling** scales foes in dungeons and the wilderness to answer player progression (two-thirds damage, one-third health):

| Mode | Level Band | Level Scaling *(per level, compounding)* | Renown Band | Renown Scaling *(per Renown, compounding)* |
| :--- | :---: | :---: | :---: | :---: |
| **`Off (Vanilla)`** | — | `1.00x` | — | `1.00x` |
| **`Classic (Lv.10+)`** | `10–30` | `+7.0%` dmg / `+4.0%` HP | `15–50` | `+1.0%` dmg / `+0.5%` HP |
| **`Early (Lv.5+)`** *(Default)* | `5–30` | `+5.6%` dmg / `+3.2%` HP | `8–50` | `+0.85%` dmg / `+0.42%` HP |

* `Early (Lv.5+)` closes the mid-game dip smoothly starting at Level 5 instead of waiting for Level 10.
* Offline saves do not use online Firmament Renown, so scaling is driven by character level (or mentored level when mentoring).

---

## 4. Regional Risk Zones (`regionRisk.js`)

All **71 regions** (62 Iliac Bay regions + 9 outer Tamriel provinces) are assigned to one of 4 threat tiers. **Travel Map** tooltips and **Bounty Board** headers display each region's live threat tier and multipliers whenever Regional Risk Zones is active (`Standard` by default, or `Harsh` / `Off`).

| Tier | Regions | `Standard` *(Default)* | `Harsh` |
| :--- | :--- | :--- | :--- |
| **Tier I — Heartland** | Core kingdoms (e.g., Daggerfall, Wayrest, Sentinel, Anticlere, Betony) | `1.00x` dmg, `1.00x` HP, `+0%` elite, minLv `1` | `1.05x` dmg, `1.00x` HP, `+0%` elite, minLv `1` |
| **Tier II — Frontier** | Borderlands, coasts, forests, High Rock, Hammerfell, Sumurset Isle, Cyrodiil | `1.12x` dmg, `1.08x` HP, `+3%` elite, minLv `5` | `1.22x` dmg, `1.15x` HP, `+5%` elite, minLv `6` |
| **Tier III — Wilds** | Alik'r Desert, Dragontail & Wrothgarian Mountains, Orsinium Area, Skyrim, Valenwood, Elsweyr | `1.24x` dmg, `1.18x` HP, `+6%` elite, minLv `10` | `1.38x` dmg, `1.30x` HP, `+10%` elite, minLv `12` |
| **Tier IV — Perilous** | Devilrock, Cybiades, Morrowind, Black Marsh | `1.36x` dmg, `1.28x` HP, `+10%` elite, minLv `14` | `1.55x` dmg, `1.45x` HP, `+15%` elite, minLv `16` |

### 4b. Regional Risk Hotspots (`riskHotspots.js`, `hotspotHallsHost.js`)
Layers **30 permanent lore hotspots** (15 Iliac Bay + 15 Outer Tamriel) and lazily generated local-sector **dynamic hotspots** (`3×3` `~40×40` map-pixel sectors clipped to your active region) on top of the 4-tier Regional Risk Zones:
* **Settings (`Combat › Enemies`):** **Risk Hotspots** (`Off` / `Immersive` *(default)* / `Always Shown`), **Hotspot Strength** (`Mild` / `Standard` / `Brutal`), **Hotspot Density** (`Sparse` / `Balanced` / `Dense`), and **Hotspot Rotation** (`3 / 7 / 14 / 30 / 90` in-game days).
* **Discovery & Held Map Layer:** Reveal hotspots through physical entry, tavern `"Dangerous Lands"` rumors, Notice Board Scout Warnings, or Road Intel. Toggle rendered overlays across both Iliac Bay and Outer Tamriel with **`R`** on the Held Map.
* **Biome Colossi & Offline Elite Halls:** Hotspots spawn high-tier **Biome Colossi** (reusing Morrowind Bestiary 3D rigs with vanilla fallbacks) and offline **Elite Halls** (with mid-dungeon eviction locks and Offline Chapters `Merit` hooks).

---

## 5. Tactical Stagger, Level 5+ Tells & Live Reflexes (`blowEffects.js`, `tells.js`)

Under **`Tactical (Lv.5+, Hard)`** *(Default)*, Enhanced AI telegraphed combat engages earlier and punishes mistimed trades on both sides:

* **Level 5+ Telegraphed Blows:** Ordinary foes begin telegraphing attacks at **Level 5+** (down from Level 10 in `Classic (Lv.10+, Soft)`).
* **Hard Player Stagger:** Landing telegraphed blows (`lunge`, `sweep`, `slam`, `ring`, `charge`, `leap`) inflict a hard interrupt on the player:
  * `0.45s` swing/cast lock
  * `0.55s` movement slow (`60%` walk speed unless mounted)
  * `+15%` damage taken for `1.0s`
  * `4.5s` anti-stunlock guard after the vulnerability window ends
  * **Iron Knockdowns:** Iron blows (`slam`, `ring`, `charge`, `lunge`, `sweep` from heavy/massive bodies or elites) knock the player down for `0.9s` with a `5s` knockdown guard.
* **Rebalanced Enemy Poise & Stagger:** Breaking an enemy's wind-up poise staggers them for `0.9s` (light), `0.8s` (medium), `0.65s` (heavy), or `0.5s` (massive), followed by a `6s` stagger immunity guard. Staggered foes take `1.1x` damage (`1.12x` while overreached after a missed blow).
* **Live Reflexes Scaling:** Adjusting **Reflexes** (`Very High` `0` to `Very Low` `4`) mid-playthrough under `Combat › Enemies` (or via `reflexes`) dynamically scales telegraphed blow wind-up (`0.88x`–`1.12x`) and cooldown (`0.84x`–`1.16x`).
* **Exhaustion Stagger & Staggered Countdown (`foeFatigue.js`):** Draining a living enemy's Fatigue to `0` under Enhanced AI breaks wind-ups/overreaches/charges and staggers them (duration scaled by `Tactical Spellcasting` mode, `4s` ordinary / `9s` `SECOND_WIND` cooldown on elites, champions, and bosses). The HUD `Staggered` bar counts down remaining duration for every stagger source.
* **Master Skill Foe-Strength Teaching (`foeStrength.js`, `skillSoftcap.js`):** Master Skills (`100–200`) scale teaching by foe strength (elites, champions, bosses, Greater Giants, and Regional Risk Zones III–IV) while keeping `Combat Lethality` decoupled so global difficulty presets do not inflate training.

---

## 6. Tactical Enemy Packs (`tacticalPacks.js`) & `BOSS_TRAITS` (`bossTraits.js`)

### Tactical Enemy Packs (`On` by Default)
Bandit Camps, Road Checkpoints, Nemesis squads, Urban/War Skirmishes, and Crisis/Bounty Forts compose mixed tactical roles instead of uniform mobs:
* **Humanoids:** Commanders (`Knight` / `Barbarian`), Frontline Tanks (`Warrior` / `Barbarian`), Archers/Crossbowmen (`Archer` / `Ranger`), and Casters (`Battlemage` / `Spellsword` / `Nightblade`).
* **Monster Families (Crisis Forts):** Stay faithful to their family while adding tactical variety — **Orcs** (`OrcWarlord`, `OrcSergeant`, `OrcShaman`, `Orc`), **Undead** (`SkeletalWarrior`, `Ghost`/`Wraith`, `Mummy`), and **Daedra** (`Daedroth`, `FireDaedra`, `FrostDaedra`, `DaedraSeducer`).

### `BOSS_TRAITS` Reference (11 Traits)
Elites, Nemesis hunters, and trait-rolled regular mobs can carry up to 1–2 traits (`bladeturning` and `stoneskin` are mutually exclusive):

| Trait | Effect |
| :--- | :--- |
| **`warded`** | `30%` max HP ward absorbs every blow first; begins regrowing `10s` after the last hit (refills over `4s`). |
| **`flameproof`** / **`frostproof`** / **`venomproof`** / **`stormproof`** / **`spellproof`** | Spells of the matching element (`Fire`, `Frost`, `Poison`, `Shock`, `Magic`) deal `25%` damage. |
| **`bladeturning`** | Blades and arrows deal `50%` damage; blunt weapons and fists deal full damage. |
| **`stoneskin`** | Blunt weapons and fists deal `50%` damage; blades and arrows deal full damage. |
| **`curbing`** | No single blow can deal more than `15%` max HP (`5%` for raid leaders). |
| **`wrathful`** | Deals `1.6x` damage once below `45%` HP or after `25s` of combat (resets after `30s` out of combat). |
| **`thorned`** | Reflects `20%` of landed melee and arrow damage back at the striker (capped at `5%` max HP/s rolling budget and non-lethal at `1` HP). |

* **Regular Mob Trait Odds:** Controlled by `Wilderness Mob Traits` and `Dungeon Mob Traits` (`Off` `0%`, `Light` `8% + 0.5%/lvl` cap `25%`, `Mid` `16% + 1%/lvl` cap `50%`, `High` `30% + 1.5%/lvl` cap `75%`; `High` at Lv `15+` has a `15%` chance for 2 traits).
* **Instant-Death Wards, Mixed Waves & Class Specials:** Elites, champions, bosses, Greater Giants, and DFF story bosses are warded against instant-death effects; Delve and searchable waves mix faction kin; and Class Specials / armor math include PCAAO armor points reduction, `95%` class immunity cap, `2×` elemental / `-30` status critical weakness, `50%` career Spell Absorption, `1%`/`2%` HP regen, and Vampire `±25%` stat modifiers.

---

## 7. Living Tamriel Scaling, 3-Tier Nemesis & Stat Overcap (>100)

* **Unified Living Tamriel Scaling:** Camps, checkpoints, skirmishes, and forts participate in Hero Threat, Regional Risk, Combat Lethality, Elite/Champion rolls, and Boss Traits.
* **3-Tier Nemesis Overhaul (`nemesisHost.js`):** Nemesis hunters spawn at `playerLevel + 2` (minimum Lv `3`) with real adventurer gear, elite promotion, and role-balanced hunter minions (`15%` elite chance):
  * **Tier 1 (Lv `3–7`):** `1.8x` HP, `1.35x` damage, `1` Boss Trait
  * **Tier 2 (Lv `8–15`):** `2.3x` HP, `1.55x` damage, `2` Boss Traits
  * **Tier 3 (Lv `16+`):** `2.8x` HP, `1.75x` damage, `2` Boss Traits
* **Gear, Set & Passive Stat Overcap (>100):** Equipment affixes, Aetheric/item sets, racial passives, and seat edicts can push effective attributes above the classic `100` cap across combat, magic, and derived calculations.

---

## 8. Real-Time Combat Consumables (`tacticalConsume.js`)

An independent optional anti-abuse toggle (**Settings → Combat → Rules & armour → Real-time combat consumables**, `Off` by default, not controlled by Difficulty Presets):

* **In-Combat Trigger:** Whenever hostile foes are nearby (`areEnemiesNearby`), a duel is active, or within `3s` of taking damage, using standard alchemy potions, food, waterskins, or Roleplay Realism bandages auto-closes the inventory and runs a `1.3s` live unpaused channel.
* **Hard Commitment & Locks:** First-person hands smoothly lower, on-foot movement slows to `0.55x` (horses unaffected), and attacks, active block/parry/shove, and spellcasting are locked until completion.
* **Pause & Interruption:** Opening the pause menu freezes the timer without advancing it. Re-opening the inventory, hard stagger, knockdown, paralysis, or death cancels the channel without consuming the item.
* **Exemptions:** Usage outside combat, `Elixir of Unlife`, Elder Scrolls Relics (`The White Phial`, `Bittercup`, `Everflow Ewer`, `Flask of Lillandril`), and quest items remain instant.

### Tactical Spellcasting

A player-only casting pace selector (**Settings → Combat → Rules & armour → Tactical spellcasting**, `Standard` by default, enemies unaffected):

* **4 Pace Modes:** `Classic DFU` (`0.20s` release, `0.28s` hand drop, no recovery cooldown, ignores Speed/cast-speed mods), `Standard` (DFF default click-cast), `Tactical (Light)`, and `Tactical (Hard)`.
* **Hold-to-Cast & HUD Bar (Always Active in Tactical Modes):** Both in and out of combat, casting requires holding the cast button (`LMB`/`RMB`, hotbar slot, or `RecastSpell`) while a zero-art progress bar and procedural elemental pixel glyph fill beneath the crosshair. Releasing early cancels the cast without spending Magicka and keeps the spell readied.
* **Dynamic Cast Time Formula:** Scales with the spell's dominant magic school skill, that school's canonical governing attribute (`Willpower` for the 6 classic schools, `Intelligence` for Conjuration, `Endurance` for Blood Magic), base spell cost (`baseSp`), and `castSpeed` modifiers (loot affixes, racial/path/Firmament bonuses).
* **`CasterOnly` & `ByTouch` Rules:** Self-targeted (`CasterOnly`) spells from the Spellbook arm in hand rather than firing on selection (free/scripted traps and enchanted `CastWhenUsed` items remain instant). `ByTouch` spells can be charged before closing in and check target range at `100%` without wasting Magicka if no target is in reach.
* **Movement & Clean Interrupts:** Slows on-foot movement while channeling (`0.80x` Light / `0.60x` Hard) with free camera look and no pushback from ordinary damage. Stagger, knockdown, paralysis, silence, climbing, opening UI/pause, or pressing Active Block cleanly interrupts the cast without spending Magicka.

---

## 9. 4-Mode Combat Stamina & External Fatigue (`combatStamina.js`)

Under **Settings → Combat → Rules & armour → Fatigue & Stamina** (`fatigueMode`, default **`Combat Stamina`**), players can choose how exertion and regeneration work:

* **4 Modes:**
  * **`Classic DFU`:** Original classic exertion (`11` raw/swing, standing drain, no regen, dry-land collapse HP loss).
  * **`Classic+`:** Prior DFF baseline (`8` raw/swing `0.75x`, `0` standing drain, no regen).
  * **`Combat Stamina (Light)`:** Lighter real-time stamina (`0.6x` combat costs, `0 FP/s` out-of-combat sprint, `5%/s` combat / `8%/s` OOC regen, `1.0s`/`1.5s` delay, `50%` reserve cap floor, no armor regen penalty).
  * **`Combat Stamina` *(Default)*:** Full real-time tactical stamina with flat weapon/weight costs, active defense costs, fast regen, Winded exhaustion, and Skyrim-style reserve caps.
* **Action Costs & Discounts:**
  * **Melee Swings:** Flat display FP (`×64` raw) scaled by weapon class and weight (`14 kg` effective weight cap), Dual-Wield off-hand `0.75x`, piecewise weapon skill discount (`-10%` at `50`, `-25%` at `100`, `-35%` at `200`), **Redguard** `-30%` swing discount, **Imperial** `-25%` shield block/shove discount, and **Apotheosis War Portfolio** `-25%` Combat Stamina cost discount.
  * **Active Block, Shove & Techniques:** Raising a block costs `0 FP`; absorbing a hit, shoving, and Weapon Techniques spend flat FP, while a **Timed Parry** restores `+10%` FP and clears regen delay and Winded.
  * **Sprint & Encumbrance:** Sprinting drains `6 FP/s` in combat (`2 FP/s` out of combat, `0 FP/s` during accelerated travel/riding/tactical slow). Trying to sprint while Winded or over-encumbered plays a rising-edge denial cue with HUD shake/flash and a localized notice.
* **Regeneration & Winded Exhaustion:**
  * Regenerates **`4.2%/s` in combat** and **`8%/s` out of combat** after a short delay (`1.20s` after your own actions, `2.0s` after taking a hostile hit). Armor weight slows regen across all 7 armor slots (mitigated by CSF Armor Skills or Endurance).
  * Dropping to `0 FP` on dry land triggers a **`1.8s` Winded** state (blocking sprint, block, shove, and Weapon Techniques) rather than classic HP loss or forced sleep. You can still swing while Winded at **`0.75x` speed** and **`0.65x` damage** (covering both classic formulas and PCAAO).
* **External Fatigue Reconciliation & HUD Cues:**
  * **Skyrim-Style Reserve Cap:** Severe Climates & Calories red needs and `FAT=1` diseases (`Plague`, `Cholera`, `Leprosy`, `Red Death`) reduce `effectiveMaxFatigue` down to a **`25%` floor** (`50%` in `Light`). Poisons, other diseases, and heavy encumbrance slow regen instead of locking you out.
  * **Swimming, Climbing & Potions:** Swimming pauses regen and keeps classic exhaustion drowning (`Argonian` immune); climbing and rowing pause regen without triggering Winded drops. **Stamina potions** restore at least **`25%` max Fatigue** and immediately clear regen delay and Winded.
  * **HUD Feedback:** Classic, Enhanced, and **DFF Grimoire** HUDs display hatched reserve-cap bars, low/winded/drained states, and empty red block pips when Winded.

---

## Balance Console Commands

| Command | Syntax | Purpose |
| :--- | :--- | :--- |
| `difficulty` | `difficulty [status\|classic\|balanced\|veteran\|hardcore]` | Inspect or apply a modular difficulty preset. |
| `stamina` | `stamina [status\|mode <classic\|classicPlus\|light\|combat>\|winded\|clear]` | Inspect, switch, or test 4-Mode Combat Stamina and Winded state. |
| `lethality` | `lethality [status\|easy\|classic\|sharp\|lethal\|brutal]` | Inspect or set Combat Lethality and view Hero Threat multipliers. |
| `risk` | `risk [status\|off\|standard\|harsh\|<regionIndex>]` | Inspect or set Regional Risk Zones, or check any region (`0..70`). |
| `hotspots` | `hotspots` | List active Regional Risk Hotspots in the current region/local sector. |
| `hotspot_reveal` | `hotspot_reveal [all]` | Reveal the nearest undiscovered Risk Hotspot (or all active in region). |
| `hotspot_tp` | `hotspot_tp <index\|slug>` | Teleport to an active Risk Hotspot by index or slug. |
| `hotspot_colossus` | `hotspot_colossus` | Spawn the nearest/current hotspot Biome Colossus ahead of the player. |
| `skill_debug` | `skill_debug <skillName>` | Inspect skill progress and last foe challenge tier for Master Skill training. |
| `reflexes` | `reflexes [status\|0..4\|veryhigh\|high\|average\|low\|verylow]` | Inspect or set player Reflexes live with wind-up/cooldown multipliers. |
| `stagger` | `stagger [status\|me\|clear]` | Inspect, trigger, or clear hard player stagger state. |
| `testtrait` | `testtrait <trait> [mob]` | Spawn an elite foe with a specific `BOSS_TRAITS` trait. |
| `give_stat_gear` | `give_stat_gear [kit \| <attribute> [1..15]]` | Grant a 10-piece Stat Overcap QA Kit or a single stat ring. |
| `tactical_drink` | `tactical_drink [on\|off\|status\|kit]` | Toggle or inspect Real-time combat consumables, or grant a full QA consumables kit. |
| `tactical_cast` | `tactical_cast [status\|mode <dfu\|standard\|light\|hard>\|set <k> <v>\|calc\|dump\|reset]` | Inspect, switch, dry-run spellbook cast times, or live-tune Tactical Spellcasting parameters. |
| `addpotion` | `addpotion <name\|list> [count]` | List or add any standard alchemy potion by recipe name. |
| `encounter` | `encounter [random\|wild\|camp\|merchant\|adv\|bandit\|plea\|nemesis\|checkpoint\|skirmish [EVT_ID]\|war\|naval]` | Trigger any Living Tamriel encounter in exterior world mode. |
