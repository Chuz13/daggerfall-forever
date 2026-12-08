// @ts-check
// SHIPMATES (2026-09-29, Mac: "Ally crew member's should have green health bars above their head, and not be able to
// engage in friendly fire") - WHO THE PLAYER'S OWN HARM PASSES BY, one law for every door it goes through: the swing
// (scenes/exteriorFoes.js resolvePlayerHit - the one pool a shipmate stands in: its candidates are never him), the shaft
// and the gun (combat/arrowFlight.js), the spell (scenes/hostMagic.js), the torch, the charge and the trample
// (scenes/world.js). The swing asks `isShipmate` alone: a town's defender keeps MeleeAttackFriendlyProtection's law in
// the watch's own pass (DISC19 W5 - protection off, the swing reaches him).
//
// It was each door's own. A town's DEFENDER (cityGuards.js) was spared by the shaft and the spell; an ally only by the
// swing - and by the swing only while something else stood in reach (the vanilla SphereCast strikes a protected one
// that stands alone) - and by neither the torch nor the charge. So a boarding's hands took the player's arrows, spells,
// torch and charge, and a blow turned them on the player (enemyTargets.js resetAllyTeamOnPlayerAttack).
//
// A SHIPMATE is an ally standing on a deck (`deckBoat`, the world's deck registry) or marked `shipmate`
// (owner foes frame names its crew in `scenes/exteriorFoes.js`, RAID2 stands named watchmen): every door
// passes them by, and their own blasts/shafts pass by player and allies (`hostMagic.js`). Summoned daedra
// and quest companions keep DFU friendly fire.

import { isSparProtected } from '../systems/living/sparSurrender.js';
import { getPref } from '../systems/uiPrefs.js';

export const AOE_SELF_FF_PREF = 'aoeSelfFriendlyFire';
export const AOE_ALLY_FF_PREF = 'aoeAllyFriendlyFire';

/** Whether the player's own AreaAtRange spells can damage the player. */
export const aoeSelfFriendlyFireEnabled = () => getPref(AOE_SELF_FF_PREF) !== false;

/** Whether the player's harmful AoE spells can damage allies (without aggro). */
export const aoeAllyFriendlyFireEnabled = () => getPref(AOE_ALLY_FF_PREF) === true;

/** Whether `t` is a living player ally subject to the AoE ally friendly-fire setting.
 *  @param {any} t */
export const isAoeAlly = (t) =>
  !!t &&
  !t.dead &&
  (t.entity?.team === 'PlayerAlly' ||
    t.entity?.mobileTeam === 'PlayerAlly' ||
    t.defender === true ||
    t.companion != null ||
    t.shipmate === true ||
    t.refugee === true ||
    t.allied === true ||
    t.livingRole === 'undead_minion' ||
    t.livingRole === 'apotheosis_champion' ||
    t.livingRole === 'conjuration_summon' ||
    t.livingRole === 'cult_siege_defender');

/** Whether `t` (a pool's foe) is a shipmate or spared ally. */
export const isShipmate = (t) =>
  !!t &&
  (t.deckBoat != null ||
    t.shipmate === true ||
    t.livingRole === 'cult_siege_defender' ||
    (t.allied === true && (t.livingSiteKind != null || t.livingRole != null))) &&
  !t.dead &&
  t.entity?.team === 'PlayerAlly';

/** AUDIT WORLD-EVENTS L4-5: whether `t` is one of a raid's refugees (RAID5's Exodus, scenes/raidSitesHost.js) - the
 *  player's ally, alive, walking to the square: spared as a shipmate is (one blow turned one on the player, and one
 *  fireball at the raiders on it counted it lost). */
export const isRefugee = (t) => !!t && t.refugee === true && !t.dead && t.entity?.team === 'PlayerAlly';

/** Whether the player's own SWING passes `t` by: a shipmate, a refugee, or a recently surrendered spar opponent. */
export const sparedBySwing = (t) => isShipmate(t) || isRefugee(t) || isSparProtected(t);

/** Whether the player's own harm passes `t` by: a town's defender, a shipmate, or a refugee. */
export const sparedByPlayer = (t) => !!t && (t.defender === true || sparedBySwing(t));

/** ARENA-TEAMS (FIELD BUGS 2026-10-04e, Discord: "The multiple npc arena fights will target each other despite being
 *  on the same team"): two fighters of ONE bout on ONE side (characters/enemy/enemyTargets.js boutGate's `entity.bout`) - the
 *  two-against-one bouts' pair. The gate already kept each other out of their TARGETS; a Mage's or a Healer's area
 *  spell (hostMagic.js explodeAt) still burst on the partner beside it, which read as the two fighting. Its blast
 *  passes a teammate by. A Grand Melee is every fighter a side of its own, so nobody there is anybody's teammate. */
export function boutTeammates(a, b) {
  const x = a?.entity?.bout ?? null,
    y = b?.entity?.bout ?? null;
  return !!x && !!y && a !== b && String(x.id) === String(y.id) && (x.side | 0) === (y.side | 0);
}
