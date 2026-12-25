/**
 * The cache sprites the engine draws on its own canvases, by their bake names.
 * The bake packs them with the interface's. Pure data: safe in Node.
 */
import type { PackedSpriteName } from "../../lib/spritePack.generated";

export const ENGINE_SPRITES = {
  /** The click cross: four yellow frames (walk), then four red (interact). */
  cross: [
    "cross_yellow_1",
    "cross_yellow_2",
    "cross_yellow_3",
    "cross_yellow_4",
    "cross_red_1",
    "cross_red_2",
    "cross_red_3",
    "cross_red_4",
  ],
  compass: "compass",
  npcDot: "mapdot_npc",
  playerDot: "mapdot_player",
  /** The red flag on the walk destination. */
  marker: "map_marker",
} as const satisfies Record<string, PackedSpriteName | readonly PackedSpriteName[]>;
