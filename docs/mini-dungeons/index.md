# Procedural Mini-Locations (Mini-Dungeons)

**Procedural Mini-Locations (Mini-Dungeons)** populate the wilderness and seas across **all 71 regions of Tamriel** with ephemeral, bite-sized encounters: watchtowers, bandit outposts, ruined chapels, caves, cellars, tombs, mage vaults, and sea islands.

---

## Core Mechanics & Lifecycle

* **Ephemeral Discovery:** As you explore or sail through wilderness and ocean pixels (excluding existing towns/dungeons), `miniDungeonDirector.js` rolls a climate-weighted site (`14%` base chance on land, `10.5%` at sea, scaled by **Mini-location frequency**) with a **24-hour (`1440m`) per-pixel cooldown**.
* **Tamriel-Wide & Climate-Aware:** Works across all 71 regions and 4 climates (`Temperate`, `Mountain`, `Desert`, `Swamp`), including slope-aligned hillside caves and watertight procedural **Sea Islands** (`deckY` above `seaY`).
* **Linger & Active-Only Save/Load:** Active sites stay loaded within a `280m` linger radius and persist across Save/Load while active (`miniDungeons` snapshot).
* **Travel Interrupt & Discovery:**
  * **First-Person Travel Interrupt (`250m`):** Travelling in First-Person mode interrupts at `250m` from a newly spotted mini-location with a localized compass direction.
  * **Spotting (`200m`):** Prints a HUD prompt with rounded distance and localized compass direction (`north`, `north-east`, etc.).
  * **Discovery (`50m`) & Markers:** Reveals the location name on the Overworld map (`?` beforehand) and adds a compass marker within `260m`.
* **Clear Condition:** A mini-location is marked **Cleared** once `foesAlive <= 0 && mainContainerOpened` (tracked both outdoors and inside subterranean interiors, including Save/Load).

---

## Natural vs. Man-Made Locations & Loot

* **Man-Made (`natural: false`):** Towers, forts, chapels, mines, crypts, and cellars use 3D `Strongbox` (`main`) and `Supply Crate` (`side`) containers. Main strongboxes roll locked by default (`55%` `lockChance`, `+0.2` `lootBias`) and can be opened with **Lockpicks** or the **Open** spell.
* **Natural (`natural: true`):** Beast caves, coven glades, megaliths, and drowned atolls use natural **Loot Piles** (`Loot Pile` / `Scattered Belongings`, never locked).
* **3-Tier Loot (`miniDungeonLoot.js`):** Generates Common (`~75%`), Uncommon (`~21%`), and Rare (`~4%`) rolls plus base gold in main containers, scaled by player level, `lootBias`, **Mini-location loot amount**, and **Mini-location loot quality**.

---

## Cohesive Faction Groups & Leader Minibosses

Instead of random monster soup, locations roll a thematic faction from `encounters.groups` (e.g. `bandits`, `orc_warband`, `undead_garrison`, `rogue_cult`, `swamp_coven`, `crypt_undead`, `vampire_lair`, `sea_pirates`, `drowned_dead`), filtered by player level and climate.

* **Leader Minibosses:** Groups with a `leader` spec have a level-gated chance to spawn a named leader miniboss (e.g. `OrcWarlord`, `VampireAncient`, `AncientLich`, `DaedraLord`), boosting the main container's `lootBias` by `+0.35`.

---

## Built-In Catalog (21 Locations)

### Overworld Sites (9)

| ID | Name | Type | Climates |
| :--- | :--- | :---: | :--- |
| `ruined_watchtower` | Ruined Watchtower | Man-made | Temperate, Mountain, Desert, Swamp |
| `bandit_camp` | Bandit Outpost | Man-made | Temperate, Mountain, Swamp |
| `ruined_shrine` | Ruined Chapel | Man-made | Temperate, Mountain, Swamp, Desert |
| `desert_caravan_ruin` | Abandoned Oasis Camp | Man-made | Desert |
| `swamp_witch_circle` | Swamp Coven Glade | Natural | Swamp |
| `standing_stones` | Ancient Megaliths | Natural | Temperate, Mountain |
| `orc_stronghold` | Orcish Watchcamp | Man-made | Mountain, Temperate |
| `sunken_barrow` | Overgrown Barrow | Man-made | Swamp, Temperate |
| `abandoned_watch_fort` | Crumbling Border Keep | Man-made | Temperate, Mountain, Desert |

### Underground Sites (10)

| ID | Name | Type | Climates |
| :--- | :--- | :---: | :--- |
| `ruined_cellar` | Ruined Cellar | Man-made | Temperate, Mountain, Swamp |
| `hillside_beast_cave` | Hillside Beast Cave | Natural | Temperate, Mountain, Desert |
| `ancient_crypt` | Ancient Crypt | Man-made | Temperate, Mountain, Desert, Swamp |
| `abandoned_mine` | Abandoned Mine Shaft | Man-made | Mountain, Temperate, Desert |
| `smugglers_stash` | Smugglers' Hideout | Man-made | Temperate, Swamp, Desert |
| `hidden_sanctum` | Forgotten Shrine | Man-made | Temperate, Mountain, Desert, Swamp |
| `desert_tomb` | Sand-Buried Tomb | Man-made | Desert |
| `arcane_vault` | Ruined Mage Vault | Man-made | Temperate, Mountain, Desert, Swamp |
| `farmstead_cellar` | Abandoned Root Cellar | Man-made | Temperate, Swamp |
| `flooded_catacomb` | Damp Ossuary | Man-made | Swamp, Temperate |

### Sea Island Sites (2)

| ID | Name | Type | Climates |
| :--- | :--- | :---: | :--- |
| `smuggler_reef` | Smuggler's Reef | Man-made | Temperate, Mountain, Desert, Swamp |
| `sunken_atoll_shrine` | Drowned Obelisk Atoll | Natural | Temperate, Mountain, Desert, Swamp |

---

## Mini-Dungeons Settings

Located in **Settings → DFF → Mini-dungeons** (all take effect immediately):

| Setting | Key / Pref | Options | Default |
| :--- | :--- | :--- | :---: |
| **Procedural mini-locations** | `feat:mini-dungeons-enabled` (`miniDungeonsEnabled`) | `Off` \| `On` | `On` |
| **Mini-location frequency** | `feat:mini-dungeons-frequency` (`miniDungeonFrequency`) | `Rare (0.5x)` \| `Standard (1.0x)` \| `Frequent (1.5x)` \| `Abundant (2.5x)` | `Standard` |
| **Mini-location loot amount** | `feat:mini-dungeons-loot-amount` (`miniDungeonLootAmount`) | `Scarce (0.5x)` \| `Standard (1.0x)` \| `Plentiful (1.5x)` \| `Generous (2.0x)` | `Standard` |
| **Mini-location loot quality** | `feat:mini-dungeons-loot-quality` (`miniDungeonLootQuality`) | `Modest (0.5x)` \| `Standard (1.0x)` \| `High (1.5x)` \| `Exceptional (2.2x)` | `Standard` |
| **Mini-location enemy chance** | `feat:mini-dungeons-enemy-chance` (`miniDungeonEnemyChance`) | `Peaceful (0%)` \| `Low (35%)` \| `Standard (70%)` \| `Always (100%)` | `Standard (70%)` |

---

## Modding & Blueprint v1 Tools

* **Blueprint v1 Schema & Import/Export:** Custom locations can be validated via `validateMiniDungeonBlueprint(bp)` and registered at runtime with `registerExternalMiniLocation(bp)` or the console commands `md_export <typeId>` / `md_import <json>` (see [Console Commands](/reference/console-commands)).
* **Standalone 3D Viewer:** Preview and inspect Blueprint v1 layouts in `mini-dungeon-viewer.html`.
* **Technical Authoring Rules:** See [docs/mini-dungeons-pipeline.md](https://github.com/Chuz13/daggerfall-forever/blob/main/docs/mini-dungeons-pipeline.md) for `ARCH3D.BSA` sizing, `PROP_MODEL_TYPE = 3` rules, slope placement, and checklist requirements.
