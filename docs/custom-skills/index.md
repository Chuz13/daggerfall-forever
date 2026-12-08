# Custom Skills Framework & New Schools

Daggerfall Forever introduces the **Custom Skills Framework (CSF)** — an extensible dual-key skill and magic-school architecture that lets both built-in DFF systems and external JS/JSON mods add brand-new skills, armor masteries, Spellmaker effects, vendor spells, and alternative casting rules without touching vanilla skill indices (`0..34`) or breaking existing saves.

---

## 1. How the Custom Skills Framework Works

### Dual-Key Architecture & Save Safety
* **Vanilla Skills (`0..34`):** Remain untouched in `entity.skills[]` and `entity.skillUses[]` for 100% compatibility with classic saves and formulas.
* **Custom Skills (`"modId:slug"`):** Stored separately in `entity.customSkills[id] = { value, uses, recentlyRaised }`. Built-in DFF skills use the `dff:` namespace (e.g., `dff:light_armor`, `dff:chronomancy`), while mods use their own `modId` (e.g., `blood-magic:hemomancy`).
* **Full Engine Integration:** Registered custom skills automatically participate in:
  * **Character Creation:** Selectable in Primary, Major, Minor, and Miscellaneous skill pools (when `chargen: true`).
  * **Advancement & Master Skills:** Classic and Oblivion-style leveling, `levelUpSkillSum`, guild training (`trainSkill`), and Master Skills (`100 → 200`).
  * **Guilds, Enchanting & Loot:** Guild trainers (`trainers`), Guild rank progression (`guildRankSkills`), `EnhancesSkill` enchanting (`enchantable: true`), and procedural loot affixes (`lootPool: true`).
* **Save-Integrity Guarantees (Disabling Mid-Playthrough):**
  * **Dormant Progress Retention:** Disabling a custom skill or unloading a mod preserves your character's `entity.customSkills` values/uses, `career` slot references, and known spells. Re-enabling the system or mod restores everything seamlessly.
  * **Clean UI & 0-Gold Skill Swap:** Inactive custom skills display cleanly (e.g. `Hemomancy (Inactive)` in the Pause skills list) instead of raw IDs, and Guild Trainers offer a **0-gold Skill Swap** for orphaned career skill slots.
  * **Strict Active-Effect Cleanup:** On save load (and live toggle/unload), active HUD buffs/debuffs belonging to unloaded mods or disabled Chronomancy are cleanly stripped so no broken chips remain.
  * **Safe Cast Refusal:** Attempting to ready a spell whose custom/mod effects are all unloaded refuses cleanly (`This spell requires an inactive mod.`) without spending Magicka or Health.

---

## 2. Settings, Toggles & Mod Status

| System | Where It Lives | Default | How to Toggle |
| :--- | :--- | :---: | :--- |
| **Armor Skills** (`Light`, `Medium`, `Heavy`) | Built-in CSF (`dffArmorSkills`) | **Off** | **Settings → DFF → Custom Skills** *(live-toggleable)* |
| **Chronomancy** (`dff:chronomancy`) | Built-in CSF (`dffChronomancy`) | **Off** | **Settings → DFF → Custom Skills** *(live-toggleable)* |
| **Blood Magic / Hemomancy** (`blood-magic:hemomancy`) | **Bundled External Mod** (`mods/examples/blood-magic/`) | **Disabled** | **Main Menu → Mods** (`Blood Magic` + **⚙ Settings**) |

> [!NOTE]
> **Blood Magic is a pure external mod**, not a hardcoded engine toggle. It is built 100% with DFF's [Mod API v2](/modding/getting-started) (`api.skills`, `api.spells.registerEffect`, `api.modifiers.castPayment`, `api.effects`, `api.entities.classify`) and automatically seeded into `<userData>/Mods/blood-magic/`. See the [Blood Magic Mod Walkthrough](/modding/examples#14-blood-magic-custom-skill-magic-school-showcase-disabled-by-default) for how it is structured under the hood.

---

## 3. Built-In Armor Skills (3 Skills)

When **Armor Skills** (`dffArmorSkills`) is enabled under **Settings → DFF → Custom Skills**, three armor proficiency skills become active across Chargen, Character Sheet, Guild Trainers, Enchanting, and Loot:

| Skill | ID | Armor Material | Governing Stat | Trainers | Guild Rank Skill |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Light Armor** | `dff:light_armor` | Leather | Agility | Thieves Guild, Dark Brotherhood | Thieves Guild |
| **Medium Armor** | `dff:medium_armor` | Chain | Endurance | Fighters Guild, Temple of Kynareth | Fighters Guild |
| **Heavy Armor** | `dff:heavy_armor` | Plate | Strength | Fighters Guild, Temple of Stendarr | Fighters Guild |

### Scaling Formula & Mechanics
* **Per-Piece Armor Rating Bonus:** Each equipped non-shield armor piece matching the skill's material class gains:
  $$\text{bonus} = \max\Big(\lfloor \text{effSkill} / 25 \rfloor,\; \text{round}(\text{baseAR} \times \text{effSkill} \times 0.005)\Big)$$
  * Grants **+0.5% AR per effective skill point** (`+50%` at `100`, up to `+70%` at `200` / effective `140`), with a minimum floor of **+1 AR per 25 skill points**.
  * Shields are excluded and never gain Armor Skill bonuses.
* **Hit-Based Training:** Taking a damaging hit tallies the Armor Skill matching the piece protecting the struck body part (or all worn weight classes when a hit has no body-part tag).
* **Item Card Readout:** Inspecting armor pieces displays a live **Skill Bonus** line (`+X (+Y%) · active | on equip | class restricted | broken`).

---

## 4. Chronomancy (`dff:chronomancy`)

**Chronomancy** is a built-in opt-in magic school (`dffChronomancy`, OFF by default under **Settings → DFF → Custom Skills**) focused on manipulating time, speed, and local temporal anchors.

* **Governing Attribute:** Willpower (`wil`)
* **Trainers:** Mages Guild, Temple of Akatosh *(Guild Rank Skill: Mages Guild)*
* **Spell Sources:** Spellmaker (`Chronomancy` group), Mages Guild & Temple spell vendors, and console command `give_chrono_spells [force]`
* **Chain Spell Form (`rangeType: 5`):** Chronomancy introduces **Chain** spells that arc across nearby foes, scaling magnitude and duration down per hop.

### Chronomancy Spellmaker Effects (`6`)

| Effect Key | Name | Target | Supports | Mechanics |
| :--- | :--- | :--- | :--- | :--- |
| `57,255` | **Temporal Haste** | All | Duration, Magnitude | Accelerates target: up to `+35` Speed, `+25` Agility, `+35%` run speed, and `+45%` cast speed. Endable via right-click HUD chip. |
| `58,255` | **Temporal Dilation** | Other | Duration, Chance | Slows foes to `0.45x` AI time scale, `-25` Speed, `-20` Agility, and `-30%` cast rate. |
| `59,255` | **Temporal Stasis** | Other | Duration, Chance | Freezes the target outside time (paralyzed for blows, movement, and casting). Respects `Free Action` immunity. |
| `60,255` | **Rewind Flesh** | Self | — | Restores Health and Fatigue to their recorded state **5 seconds ago** (never lowers HP/FP, never restores Magicka) and purges fresh poison, paralysis, and `chronoStasis`. |
| `61,255` | **Echo Step** | Self | — | 1st cast plants a 25-second 3D temporal anchor; 2nd cast warps you back to the anchor and heals **50%** of HP lost since placement. |
| `62,255` | **Shift the Hour** | Self | — | Advances local world time forward by **6 hours** offline. |

### Ready-Made Chronomancy Spells (`8`)

| Index | Spell Name | Range | Effects & Role |
| :---: | :--- | :--- | :--- |
| `-2201` | **Haste of Akatosh** | Self | Temporal Haste (`25–40` magnitude) — movement, agility, and cast-rate buff. |
| `-2202` | **Temporal Dilation** | Chain | Temporal Dilation (`45%+` chance) — arcs slow across grouped enemies. |
| `-2203` | **Temporal Stasis** | Target at Range | Temporal Stasis (`40%+` chance) — hard single-target time freeze. |
| `-2204` | **Rewind Flesh** | Self | Rewind Flesh — emergency 5-second HP/Fatigue rewind + poison/paralysis purge. |
| `-2205` | **Entropy** | Chain | Hybrid finisher: `Damage Health` + `Continuous Damage Health` + `Drain Endurance`, arcing between foes. |
| `-2206` | **Echo Step** | Self | Echo Step — place anchor on 1st cast, snap back & recover 50% lost HP on 2nd cast. |
| `-2207` | **Shift the Hour** | Self | Shift the Hour — advances the clock by 6 hours offline. |
| `-2208` | **Chrono Ward** | Self | Defensive combo: `Shield` (`25–45`+ pool) + `Spell Reflection` (`35%+` chance). |

---

## 5. Blood Magic / Hemomancy (`blood-magic:hemomancy`)

**Blood Magic** is an opt-in **external mod** (`mods/examples/blood-magic/`, disabled by default in **Main Menu → Mods**) that adds the **Hemomancy** school — trading vitality for arcane power, punishing wounded or bleeding foes, and hardening blood into living armor.

* **Governing Attribute:** Endurance (`end`)
* **Trainers & Guild Rank Skills:** Mages Guild, Dark Brotherhood
* **Spell Sources:** Spellmaker (`Blood Magic` group), Mages Guild & Dark Brotherhood / Temple vendors, optional starter spell (`grantStarterSpell`), and console commands `bloodspells` / `bloodstatus`

### Blood-Casting Rules
* **Health-Funded Casting:** Blood Magic spells pay part (`50%–75%`) or all (`Bloodletting`) of their cost in **Health** instead of Magicka, bypassing shields.
* **Non-Lethal Guard:** Blood-casting never kills the caster directly — if paying the HP cost would drop you to `0 HP` or below, the cast is denied (`Your blood is too thin to pay that price.`).
* **Skill Discount:** Higher Blood Magic skill reduces the HP cost by up to **45%** (`max(0.55, 1 - skill * 0.004)`), further scaled by the `hpCostScale` MCM setting.
* **Living vs. Non-Living:** Hemomancy damage/bleed effects deal full damage to living creatures and reduced damage (`nonLivingMult`, default `0.5x`) to Undead and Constructs.

### Blood Magic Spellmaker Effects (`6`)

| Effect Key | Name | Target | Supports | Mechanics & Synergies |
| :--- | :--- | :--- | :--- | :--- |
| `blood-magic:hemorrhage` | **Hemorrhage** | Other | Duration, Magnitude | Bleeding DoT (`bleed`, `dot` tags). Deals **+40% execute damage** per round when the target is below `50%` HP. |
| `blood-magic:crimson_siphon` | **Crimson Siphon** | Other | Duration, Magnitude | Life-drain DoT (`siphon`, `dot` tags). Heals the caster for **50% of actual damage dealt** (overflow restores Fatigue). |
| `blood-magic:blood_boil` | **Blood Boil** | Other | Magnitude | Direct burst (`burst` tag). Deals **+60% finisher damage** if the target has any `bleed` or `siphon` effect or is below `35%` HP. |
| `blood-magic:sanguine_pact` | **Sanguine Pact** | Self | Duration, Magnitude | Endable buff: grants up to **+40% Spell Power** and **+20 Spell Pierce**, and automatically pays Magicka shortfalls for **any** spell using Health. |
| `blood-magic:coagulate` | **Coagulate** | Self | Duration, Magnitude | Endable shield pool: purges active `bleed` and `poison`, then creates a blood shield up to **1.5x stronger** at low HP. |
| `blood-magic:blood_ritual` | **Blood Ritual** | Self | Magnitude | Converts sacrificed Health into Magicka (`0.85–1.15x`, capped `<= 1.15` to prevent infinite loops) and Fatigue (`1.2x`). |

### Blood Magic Spells (`8`)

| Index | Spell Name | Range | Cost Split | Effects & Role |
| :---: | :--- | :--- | :--- | :--- |
| `9201` | **Bloodletting** | Self | `100%` HP (`0` SP) | `Blood Ritual` — emergency Health-to-Magicka/Fatigue conversion. |
| `9202` | **Crimson Lash** | Target at Range | `60%` HP / `40%` SP | `Hemorrhage` — primary bleed primer with `<50%` HP execute scaling. |
| `9203` | **Veinburst** | Target at Range | `60%` HP / `40%` SP | `Blood Boil` — fast burst finisher (`+60%` vs bleeding/siphoned/`<35%` HP foes). |
| `9204` | **Sanguine Chain** | Chain | `50%` HP / `50%` SP | `Crimson Siphon` — arcs across enemies, draining HP each round back to the caster. |
| `9205` | **Crimson Aegis** | Self | `50%` HP / `50%` SP | `Coagulate` — cures bleed & poison and raises a low-HP-scaled blood shield. |
| `9206` | **Pact of the Crimson Vein** | Self | `50%` HP / `50%` SP | `Sanguine Pact` — Spell Power/Pierce buff + Health fallback for empty Magicka. |
| `9207` | **Exsanguinate** | Area at Range | `50%` HP / `50%` SP | AoE debuff: `Hemorrhage` + vanilla `Drain Endurance` + vanilla `Drain Strength`. |
| `9208` | **Heartrend Nova** | Area Around Caster | `75%` HP / `25%` SP | Close-range nova: `Blood Boil` burst + `Crimson Siphon` DoT around the caster. |

### Blood Magic Mini-MCM Settings (`Main Menu → Mods → Blood Magic → ⚙ Settings`)

| Setting Key | Type | Range | Default | Effect |
| :--- | :--- | :---: | :---: | :--- |
| `hpCostScale` | Number | `0.5 – 2.0` (step `0.25`) | `1` | Multiplies all Blood Magic HP casting costs. |
| `nonLivingMult` | Number | `0 – 1.0` (step `0.25`) | `0.5` | Damage multiplier for Hemomancy effects against Undead and Constructs (`0` = immune). |
| `pactHpRatio` | Number | `0.5 – 2.0` (step `0.25`) | `1` | Health-per-missing-SP ratio while **Sanguine Pact** is active. |
| `grantStarterSpell` | Boolean | `true / false` | `false` | Automatically grants **Bloodletting** (`9201`) when initializing the mod. |
