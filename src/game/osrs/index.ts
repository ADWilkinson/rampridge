/**
 * OSRS character runtime: identity-kit players and cache NPCs, merged,
 * recoloured, lit and animated in the browser the way the client does.
 * See ./types.ts for the CharacterFactory/CharacterHandle contract.
 */
export { createCharacterFactory, loadActors } from "./factory";
export type { OsrsCharacterFactory } from "./factory";
export { renderCharacterPreview } from "./preview";
export { BANKER_NPC_IDS, EMOTE_SEQUENCES, PLAYER_ANIMS } from "./sequences";
export type { CharacterHandle, Locomotion } from "./types";
