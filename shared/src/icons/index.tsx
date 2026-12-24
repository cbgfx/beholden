import { Icon, type SvgIconProps } from "./Icon";

import adventureSvg from "./svg/adventure.svg?raw";
import aiSvg from "./svg/artificial-intelligence.svg?raw";
import attackSvg from "./svg/attack.svg?raw";
import bastionsSvg from "./svg/bastions.svg?raw";
import blindedSvg from "./svg/blinded.svg?raw";
import buildSvg from "./svg/build.svg?raw";
import charmedSvg from "./svg/charmed.svg?raw";
import chestSvg from "./svg/chest.svg?raw";
import compendiumAltSvg from "./svg/compendium-alt.svg?raw";
import compendiumSvg from "./svg/compendium.svg?raw";
import concentrationSvg from "./svg/concentration.svg?raw";
import conditionsSvg from "./svg/conditions.svg?raw";
import deadSvg from "./svg/dead.svg?raw";
import deafenedSvg from "./svg/deafened.svg?raw";
import diceSvg from "./svg/dice.svg?raw";
import disadvantageSvg from "./svg/disadvantage.svg?raw";
import encounterRosterSvg from "./svg/encounter-roster.svg?raw";
import encounterSvg from "./svg/encounter.svg?raw";
import exhaustionSvg from "./svg/exhaustion.svg?raw";
import frightenedSvg from "./svg/frightened.svg?raw";
import grappledSvg from "./svg/grappled.svg?raw";
import healSvg from "./svg/heal.svg?raw";
import heartSvg from "./svg/heart.svg?raw";
import hexedSvg from "./svg/hexed.svg?raw";
import incapacitatedSvg from "./svg/incapacitated.svg?raw";
import initiativeSvg from "./svg/initiative.svg?raw";
import inpcSvg from "./svg/inpc.svg?raw";
import invisibleSvg from "./svg/invisible.svg?raw";
import markedSvg from "./svg/marked.svg?raw";
import monsterSvg from "./svg/monster.svg?raw";
import notesSvg from "./svg/notes.svg?raw";
import paralyzedSvg from "./svg/paralyzed.svg?raw";
import pencilSvg from "./svg/pencil.svg?raw";
import personSvg from "./svg/person.svg?raw";
import petrifiedSvg from "./svg/petrified.svg?raw";
import playSvg from "./svg/play.svg?raw";
import playersSvg from "./svg/players.svg?raw";
import poisonedSvg from "./svg/poisoned.svg?raw";
import proneSvg from "./svg/prone.svg?raw";
import restSvg from "./svg/rest.svg?raw";
import restrainedSvg from "./svg/restrained.svg?raw";
import shieldSvg from "./svg/shield.svg?raw";
import speedSvg from "./svg/speed.svg?raw";
import spellsSvg from "./svg/spells.svg?raw";
import stunnedSvg from "./svg/stunned.svg?raw";
import targetedSvg from "./svg/targeted.svg?raw";
import trashSvg from "./svg/trash.svg?raw";
import unconsciousSvg from "./svg/unconscious.svg?raw";
import weightSvg from "./svg/weight.svg?raw";
import werewolfSvg from "./svg/werewolf.svg?raw";
import worldActionSvg from "./svg/world-action.svg?raw";

export { Icon };
export type { SvgIconProps };

type IconProps = Omit<SvgIconProps, "svg">;

export function IconTrash(p: IconProps) { return <Icon svg={trashSvg} {...p} />; }
export function IconPencil(p: IconProps) { return <Icon svg={pencilSvg} {...p} />; }
export function IconShield(p: IconProps) { return <Icon svg={shieldSvg} {...p} />; }
export function IconGender(p: IconProps) {
  return <Icon svg={'<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="5"/><path d="m14 6 5-5M15 1h4v4M10 15v7M7 19h6"/></svg>'} {...p} />;
}
export function IconEncounter(p: IconProps) { return <Icon svg={encounterSvg} {...p} />; }
export function IconWorldAction(p: IconProps) { return <Icon svg={worldActionSvg} {...p} />; }
export function IconNotes(p: IconProps) { return <Icon svg={notesSvg} {...p} />; }
export function IconAdventure(p: IconProps) { return <Icon svg={adventureSvg} {...p} />; }
export const IconCampaign = IconAdventure;
export function IconBinder(p: IconProps) { return <Icon svg={compendiumSvg} {...p} />; }
export function IconPlayers(p: IconProps) { return <Icon svg={playersSvg} {...p} />; }
export function IconChest(p: IconProps) { return <Icon svg={chestSvg} {...p} />; }
export function IconMonster(p: IconProps) { return <Icon svg={monsterSvg} {...p} />; }
export function IconWerewolf(p: IconProps) { return <Icon svg={werewolfSvg} {...p} />; }
export function IconSkull(p: IconProps) { return <Icon svg={deadSvg} {...p} />; }
export function IconHeart(p: IconProps) { return <Icon svg={heartSvg} {...p} />; }
export function IconAttack(p: IconProps) { return <Icon svg={attackSvg} {...p} />; }
export function IconConditions(p: IconProps) { return <Icon svg={conditionsSvg} {...p} />; }
export function IconPlayer(p: IconProps) { return <Icon svg={personSvg} {...p} />; }
export function IconTargeted(p: IconProps) { return <Icon svg={targetedSvg} {...p} />; }

function IconBlinded(p: IconProps) { return <Icon svg={blindedSvg} {...p} />; }
function IconCharmed(p: IconProps) { return <Icon svg={charmedSvg} {...p} />; }
function IconDeafened(p: IconProps) { return <Icon svg={deafenedSvg} {...p} />; }
function IconFrightened(p: IconProps) { return <Icon svg={frightenedSvg} {...p} />; }
function IconGrappled(p: IconProps) { return <Icon svg={grappledSvg} {...p} />; }
function IconIncapacitated(p: IconProps) { return <Icon svg={incapacitatedSvg} {...p} />; }
function IconInvisible(p: IconProps) { return <Icon svg={invisibleSvg} {...p} />; }
function IconMarked(p: IconProps) { return <Icon svg={markedSvg} {...p} />; }
function IconParalyzed(p: IconProps) { return <Icon svg={paralyzedSvg} {...p} />; }
function IconPetrified(p: IconProps) { return <Icon svg={petrifiedSvg} {...p} />; }
function IconPoisoned(p: IconProps) { return <Icon svg={poisonedSvg} {...p} />; }
function IconProne(p: IconProps) { return <Icon svg={proneSvg} {...p} />; }
function IconRestrained(p: IconProps) { return <Icon svg={restrainedSvg} {...p} />; }
function IconSlow(p: IconProps) { return <Icon svg={speedSvg} {...p} />; }
function IconStunned(p: IconProps) { return <Icon svg={stunnedSvg} {...p} />; }
function IconUnconscious(p: IconProps) { return <Icon svg={unconsciousSvg} {...p} />; }
function IconConcentration(p: IconProps) { return <Icon svg={concentrationSvg} {...p} />; }
function IconDisadvantage(p: IconProps) { return <Icon svg={disadvantageSvg} {...p} />; }
function IconHex(p: IconProps) { return <Icon svg={hexedSvg} {...p} />; }
function IconExhaustion(p: IconProps) { return <Icon svg={exhaustionSvg} {...p} />; }

export function IconSpeed(p: IconProps) { return <Icon svg={speedSvg} {...p} />; }
export const IconAC = IconShield;
export const IconHP = IconHeart;

export function IconRest(p: IconProps) { return <Icon svg={restSvg} {...p} />; }
export function IconSpells(p: IconProps) { return <Icon svg={spellsSvg} {...p} />; }
export function IconCompendiumAlt(p: IconProps) { return <Icon svg={compendiumAltSvg} {...p} />; }
export function IconEncounterRoster(p: IconProps) { return <Icon svg={encounterRosterSvg} {...p} />; }
export function IconInitiative(p: IconProps) { return <Icon svg={initiativeSvg} {...p} />; }
export function IconINPC(p: IconProps) { return <Icon svg={inpcSvg} {...p} />; }
export function IconPlay(p: IconProps) { return <Icon svg={playSvg} {...p} />; }
export function IconBuild(p: IconProps) { return <Icon svg={buildSvg} {...p} />; }
export function IconBastions(p: IconProps) { return <Icon svg={bastionsSvg} {...p} />; }
export function IconHeal(p: IconProps) { return <Icon svg={healSvg} {...p} />; }
export function IconDice(p: IconProps) { return <Icon svg={diceSvg} {...p} />; }
export function IconAI(p: IconProps) { return <Icon svg={aiSvg} {...p} />; }
export function IconWeight(p: IconProps) { return <Icon svg={weightSvg} {...p} />; }

const conditionIconSvgByKey: Record<string, string> = {
  blinded: blindedSvg,
  charmed: charmedSvg,
  deafened: deafenedSvg,
  frightened: frightenedSvg,
  grappled: grappledSvg,
  incapacitated: incapacitatedSvg,
  invisible: invisibleSvg,
  paralyzed: paralyzedSvg,
  petrified: petrifiedSvg,
  poisoned: poisonedSvg,
  hexed: hexedSvg,
  marked: markedSvg,
  prone: proneSvg,
  restrained: restrainedSvg,
  slow: speedSvg,
  stunned: stunnedSvg,
  unconscious: unconsciousSvg,
  concentration: concentrationSvg,
  disadvantage: disadvantageSvg,
  exhaustion: exhaustionSvg,
  rage: attackSvg,
  hex: hexedSvg,
};

export const conditionIconByKey = {
  blinded: IconBlinded,
  charmed: IconCharmed,
  deafened: IconDeafened,
  frightened: IconFrightened,
  grappled: IconGrappled,
  incapacitated: IconIncapacitated,
  invisible: IconInvisible,
  paralyzed: IconParalyzed,
  petrified: IconPetrified,
  poisoned: IconPoisoned,
  prone: IconProne,
  restrained: IconRestrained,
  slow: IconSlow,
  stunned: IconStunned,
  unconscious: IconUnconscious,
  concentration: IconConcentration,
  disadvantage: IconDisadvantage,
  hexed: IconHex,
  marked: IconMarked,
  exhaustion: IconExhaustion,
  rage: IconAttack,
  hex: IconHex,
} as const;

export function IconConditionByKey({ condKey, ...p }: IconProps & { condKey: string }) {
  const svg = conditionIconSvgByKey[condKey];
  return svg ? <Icon svg={svg} {...p} /> : null;
}

const DOWNLOAD_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
const IMPORT_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
const INSPIRATION_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="currentColor" d="M255.9 19.77C241.5 109.6 229.4 163 196.2 196.2c-33.2 33.2-86.6 45.3-176.43 59.7C109.6 270.3 163 282.4 196.2 315.7c33.2 33.2 45.3 86.6 59.7 176.5 14.4-89.9 26.5-143.3 59.7-176.6 33.3-33.2 86.7-45.3 176.6-59.7-89.9-14.4-143.3-26.5-176.5-59.7-33.3-33.2-45.4-86.6-59.8-176.43zM423 89c-45.8 33.1-81 56.9-112.4 70.2 5.1 9.4 11 17.4 17.8 24.2 6.8 6.8 14.8 12.7 24.3 17.9 13.4-31.4 37.2-66.6 70.3-112.3zm-333.94.06C122.2 134.8 145.9 169.9 159.2 201.2c9.4-5.1 17.4-11 24.2-17.8 6.8-6.8 12.7-14.8 17.8-24.2-31.3-13.3-66.4-37-112.14-70.14zM352.7 310.5c-9.5 5.2-17.5 11.1-24.3 17.9-6.8 6.8-12.7 14.8-17.9 24.3C342 366 377.2 389.8 423 423c-33.2-45.8-57-81-70.3-112.5zm-193.5.1C145.9 342 122.1 377.2 89 423c45.7-33.1 80.9-56.9 112.3-70.3-5.2-9.5-11.1-17.5-17.9-24.3-6.8-6.8-14.8-12.7-24.2-17.8z"/></svg>';
const PLUS_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M11 5a1 1 0 0 1 2 0v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5z"/></svg>';

export function IconPlus(p: IconProps) { return <Icon svg={PLUS_SVG} {...p} />; }
export function IconDownload(p: IconProps) { return <Icon svg={DOWNLOAD_SVG} {...p} />; }
export function IconImport(p: IconProps) { return <Icon svg={IMPORT_SVG} {...p} />; }
export function IconInspiration(p: IconProps) { return <Icon svg={INSPIRATION_SVG} {...p} />; }
