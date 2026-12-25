/**
 * Interface sprites (cache index 8) and inventory item icons the UI draws,
 * written as PNGs with clear names plus public/game/sprites/manifest.json:
 *
 *   { "<name>": { file, w, h, offsetX, offsetY, canvasW, canvasH, id, frame } }
 *
 * w/h are the PNG size. offsetX/offsetY place the PNG inside the sprite's
 * canvas (canvasW x canvasH), exactly like the client's sprite offsets; most
 * interface pieces have zero offsets. Item icons are 36x32 with the client's
 * outline and inventory shadow baked in (id = item id, frame = quantity).
 * IDs come from RuneLite's gameval SpriteID table.
 *
 * The site loads none of those files. It loads pack.bin, the PNGs it draws laid
 * end to end, and src/lib/spritePack.generated.ts says where each one lies.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { PNG } from "pngjs";

import { ENGINE_SPRITES } from "../../../src/game/overlay/engineSprites";
import { SPRITES as KIT_SPRITES } from "../../../src/ui/kit/spriteIds";
import type { BakeCache } from "../lib/cache";
import { readInterface } from "../lib/interfaces";
import { ICON_HEIGHT, ICON_WIDTH, iconToArgb, renderItemIcon, renderModelSprite, renderNotedIcon } from "../lib/item-icons";
import { REPO_DIR, SPRITES_DIR, rel, writeIfChanged, writeJson } from "../lib/paths";
import { encodePng, fromArgb } from "../lib/png";
import { decodeSpriteGroup, framePng } from "../lib/sprite-decode";

/** [name, sprite group id, frame]. */
type Entry = readonly [string, number, number?];

const range = (prefix: string, names: string[], first: number): Entry[] => names.map((n, i) => [`${prefix}${n}`, first + i] as const);

export const SPRITES: readonly Entry[] = [
  // ---- chatbox ----
  ["chatbox_background", 1017],
  ["chatbox_buttons_background", 1018],
  ["chat_tab_button", 3051],
  ["chat_tab_button_hover", 3052],
  ["chat_tab_button_selected", 3053],
  ["chat_tab_button_selected_hover", 3054],

  // ---- side panel (fixed mode) ----
  ["side_background", 1031],
  ["side_background_bottom", 1032],
  ["side_background_left1", 1033],
  ["side_background_left2", 1034],
  ["side_background_right", 1035],
  ["side_background_top", 1036],
  ["tab_highlight_top_left", 1026],
  ["tab_highlight_top_right", 1027],
  ["tab_highlight_bottom_left", 1028],
  ["tab_highlight_bottom_right", 1029],
  ["tab_highlight_middle", 1030],
  // Fixed-mode side icons, as the fixed frame (interface 548) uses them.
  ["tab_icon_combat", 168],
  ["tab_icon_stats", 898],
  ["tab_icon_quests", 899],
  ["tab_icon_inventory", 900],
  ["tab_icon_equipment", 901],
  ["tab_icon_prayer", 902],
  ["tab_icon_magic", 903],
  ["tab_icon_clan_chat", 904],
  ["tab_icon_friends", 905],
  ["tab_icon_logout", 907],
  ["tab_icon_settings", 908],
  ["tab_icon_emotes", 909],
  ["tab_icon_music", 910],
  ["tab_icon_account", 1709],

  // ---- stone borders (V2 interfaces and side panel) ----
  ...range(
    "stone_",
    [
      "side_edge_top",
      "side_edge_left",
      "side_edge_bottom",
      "side_edge_right",
      "side_corner_top_left",
      "side_corner_top_right",
      "side_corner_bottom_left",
      "side_corner_bottom_right",
      "side_edge_horizontal",
      "side_intersection_left",
      "side_intersection_right",
    ],
    820,
  ),

  // ---- minimap ----
  ["minimap_background", 12],
  ["minimap_frame", 1182],
  ["minimap_mask", 1183],
  ["compass_mask", 1184],
  ["compass", 169],
  ["mapdot_npc", 300, 1],
  ["mapdot_player", 300, 2],
  ["map_marker", 422],

  // ---- orbs ----
  ["orb_frame", 1071],
  ["orb_frame_hover", 1072],
  ["orb_fill_empty", 1059],
  ["orb_fill_run", 1064],
  ["orb_fill_run_active", 1065],
  ["orb_fill_prayer_active", 1066],
  ["orb_icon_walk", 1069],
  ["orb_icon_run", 1070],

  // ---- click crosses (in-world) ----
  ["cross_yellow_1", 299, 0],
  ["cross_yellow_2", 299, 1],
  ["cross_yellow_3", 299, 2],
  ["cross_yellow_4", 299, 3],
  ["cross_red_1", 299, 4],
  ["cross_red_2", 299, 5],
  ["cross_red_3", 299, 6],
  ["cross_red_4", 299, 7],

  // ---- generic interface pieces ----
  ["interface_background", 297],
  ["steel_border_top_left", 310],
  ["steel_border_top_right", 311],
  ["steel_border_bottom_left", 312],
  ["steel_border_bottom_right", 313],
  ["steel_border_top", 314],
  ["steel_border_right", 315],
  ["close_button", 535],
  ["close_button_hover", 536],
  ["close_button_parchment", 537],
  ["close_button_parchment_hover", 538],
  ...range("button_tile_grey_", ["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"], 1141),
  ...range("button_tile_red_", ["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"], 1150),
  ["tab_slanted", 952],
  ["tab_slanted_hover", 953],
  ["arrow_left", 308],
  ["arrow_right", 309],
  ["arrow_left_hover", 2385],
  ["arrow_right_hover", 2389],
  ["checkbox_empty", 1215],
  ["checkbox_checked", 1217],
  ["checkbox_hover", 1218],
  ["checkbox_checked_hover", 1220],
  ...range("slider_", ["1_of_4", "2_of_4", "3_of_4", "4_of_4", "thumb_1_of_4", "thumb_2_of_4", "thumb_3_of_4", "thumb_4_of_4"], 679),
  ["option_icon_sound", 661],
  ["option_icon_sound_off", 667],
  ["tick", 1210],

  // ---- scrollbars ----
  ["scrollbar_up", 773],
  ["scrollbar_down", 788],
  ["scrollbar_thumb_top", 789],
  ["scrollbar_thumb_middle", 790],
  ["scrollbar_thumb_bottom", 791],
  ["scrollbar_track", 792],

  // ---- Grand Exchange ----
  ["ge_offer_sell", 1106],
  ["ge_offer_sell_hover", 1107],
  ["ge_offer_buy", 1108],
  ["ge_offer_buy_hover", 1109],
  ["ge_guide_price", 1112],
  ["ge_item_backdrop", 1120],
  ["ge_back", 1122],
  ["ge_text_left", 1123],
  ["ge_text_middle", 1124],
  ["ge_text_right", 1125],

  // ---- emotes tab ----
  ["emote_yes", 700],
  ["emote_no", 701],
  ["emote_think", 702],
  ["emote_bow", 703],
  ["emote_angry", 704],
  ["emote_cry", 705],
  ["emote_laugh", 706],
  ["emote_cheer", 707],
  ["emote_wave", 708],
  ["emote_beckon", 709],
  ["emote_dance", 710],
  ["emote_clap", 711],
  ["emote_jump", 716],
  ["emote_shrug", 720],

  // ---- title / login screen ----
  ["title_box", 499],
  ["title_button", 500],
];

/** Inventory icons: [name, item id, quantity] or a bank note of an item. */
type ItemEntry =
  | { name: string; id: number; quantity: number }
  | { name: string; noteOf: number; template: number };

/** Coin stack sizes at which the client switches coin models (ObjType 995 countco). */
export const COIN_STACKS = [1, 2, 3, 4, 5, 25, 100, 250, 1000, 10000] as const;
const NOTE_TEMPLATE = 799;

export const ITEMS: readonly ItemEntry[] = [
  ...COIN_STACKS.map((q) => ({ name: `item_coins_${q}`, id: 995, quantity: q })),
  { name: "item_bank_note", noteOf: 995, template: NOTE_TEMPLATE },
  { name: "item_note_blank", id: NOTE_TEMPLATE, quantity: 1 },
  { name: "item_clue_scroll", id: 2677, quantity: 1 },
];

export interface SpriteManifestEntry {
  file: string;
  w: number;
  h: number;
  offsetX: number;
  offsetY: number;
  canvasW: number;
  canvasH: number;
  id: number;
  frame: number;
  /** Text area inside the PNG, for artwork that frames content (the parchment scroll). */
  content?: { x: number; y: number; w: number; h: number };
}

const PACK_FILE = "pack.bin";
const PACK_INDEX = path.join(REPO_DIR, "src/lib/spritePack.generated.ts");

/** Writes the pack of the sprites the site draws, in name order, and its index. Returns how many it holds. */
function packSprites(manifest: Record<string, SpriteManifestEntry>, pngs: ReadonlyMap<string, Buffer>, cacheName: string): number {
  const names = new Set<string>([...Object.values(KIT_SPRITES).map((s) => s.bake), ...Object.values(ENGINE_SPRITES).flat()]);
  const parts: Buffer[] = [];
  const index: string[] = [];
  let start = 0;
  for (const name of [...names].sort()) {
    const png = pngs.get(name);
    if (!png) throw new Error(`the site draws ${name}, which this step does not export: add it to SPRITES or ITEMS`);
    const e = manifest[name]!;
    index.push(`  ${name}: [${[start, png.length, e.w, e.h, e.offsetX, e.offsetY, e.canvasW, e.canvasH].join(", ")}],`);
    parts.push(png);
    start += png.length;
  }
  const pack = Buffer.concat(parts);
  writeIfChanged(path.join(SPRITES_DIR, PACK_FILE), pack);
  writeIfChanged(
    PACK_INDEX,
    `// Generated by scripts/bake/steps/sprites.ts from ${cacheName}. Do not edit.

/** Content hash of public/game/sprites/pack.bin, used to bust caches. */
export const SPRITE_PACK_HASH = "${createHash("sha256").update(pack).digest("hex").slice(0, 12)}";
export const SPRITE_PACK_BYTES = ${pack.length};

/** Where each PNG lies in the pack and in its sprite's canvas: [start, bytes, w, h, offsetX, offsetY, canvasW, canvasH]. */
export const SPRITE_PACK = {
${index.join("\n")}
} as const;

export type PackedSpriteName = keyof typeof SPRITE_PACK;
`,
  );
  return parts.length;
}

/** Clue scroll interface: component 0 is the parchment model, component 2 the text box. */
const SCROLL_INTERFACE = 203;
/** Fixed-mode viewport the interface is laid out in. */
const VIEWPORT = { width: 512, height: 334 };

export async function bakeSprites(cache: BakeCache): Promise<Record<string, SpriteManifestEntry>> {
  const manifest: Record<string, SpriteManifestEntry> = {};
  const groups = new Map<number, ReturnType<typeof decodeSpriteGroup>>();
  const pngs = new Map<string, Buffer>();
  const put = (name: string, png: Buffer, entry: Omit<SpriteManifestEntry, "file">) => {
    if (manifest[name]) throw new Error(`duplicate sprite name ${name}`);
    const file = `${name}.png`;
    writeIfChanged(path.join(SPRITES_DIR, file), png);
    pngs.set(name, png);
    manifest[name] = { file, ...entry };
  };

  for (const [name, id, frameIndex = 0] of SPRITES) {
    let frames = groups.get(id);
    if (!frames) {
      frames = decodeSpriteGroup(cache, id);
      groups.set(id, frames);
    }
    const frame = frames[frameIndex];
    if (!frame) throw new Error(`sprite ${name}: group ${id} has no frame ${frameIndex}`);
    if (frame.width === 0 || frame.height === 0) throw new Error(`sprite ${name}: group ${id} frame ${frameIndex} is empty`);
    put(name, framePng(frame), {
      w: frame.width,
      h: frame.height,
      offsetX: frame.offsetX,
      offsetY: frame.offsetY,
      canvasW: frame.canvasWidth,
      canvasH: frame.canvasHeight,
      id,
      frame: frameIndex,
    });
  }

  for (const item of ITEMS) {
    const px = "noteOf" in item ? renderNotedIcon(cache, item.noteOf, item.template) : renderItemIcon(cache, item.id, item.quantity);
    put(item.name, encodePng(fromArgb(iconToArgb(px), ICON_WIDTH, ICON_HEIGHT)), {
      w: ICON_WIDTH,
      h: ICON_HEIGHT,
      offsetX: 0,
      offsetY: 0,
      canvasW: ICON_WIDTH,
      canvasH: ICON_HEIGHT,
      id: "noteOf" in item ? item.noteOf : item.id,
      frame: "noteOf" in item ? 0 : item.quantity,
    });
  }

  // Parchment: the clue scroll interface draws a 3D scroll model, so render it like the client.
  {
    const comps = readInterface(cache, SCROLL_INTERFACE);
    const modelComp = comps.find((c) => c.model);
    const text = comps.find((c) => c.type === 4);
    if (!modelComp?.model || !text) throw new Error(`interface ${SCROLL_INTERFACE} layout changed`);
    const m = modelComp.model;
    const data = cache.factory.getModelLoader().getModel(m.id);
    if (!data) throw new Error(`scroll model ${m.id} missing`);
    const model = data.light(cache.factory.getTextureLoader(), 64, 768, -50, -10, -50);
    const px = renderModelSprite(cache, model, {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      centerX: modelComp.x + (modelComp.width >> 1),
      centerY: modelComp.y + (modelComp.height >> 1),
      xan: m.xan,
      yan: m.yan,
      zan: m.zan,
      zoom: m.zoom,
      offsetX: m.offsetX,
      offsetY: m.offsetY,
    });
    let x0 = VIEWPORT.width, y0 = VIEWPORT.height, x1 = -1, y1 = -1;
    for (let y = 0; y < VIEWPORT.height; y++) {
      for (let x = 0; x < VIEWPORT.width; x++) {
        if (px[y * VIEWPORT.width + x] === 0) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const png = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = px[(y + y0) * VIEWPORT.width + x + x0]!;
        const o = (y * w + x) * 4;
        png.data[o] = (c >>> 16) & 0xff;
        png.data[o + 1] = (c >>> 8) & 0xff;
        png.data[o + 2] = c & 0xff;
        png.data[o + 3] = c === 0 ? 0 : 0xff;
      }
    }
    put("parchment_scroll", encodePng(png), {
      w,
      h,
      offsetX: x0,
      offsetY: y0,
      canvasW: VIEWPORT.width,
      canvasH: VIEWPORT.height,
      id: m.id,
      frame: 0,
      content: { x: text.x - x0, y: text.y - y0, w: text.width, h: text.height },
    });
  }

  // The directory is owned by this step: drop files from earlier bakes (incl. the research seed).
  const kept = new Set(["manifest.json", PACK_FILE, ...Object.values(manifest).map((e) => e.file)]);
  for (const f of fs.readdirSync(SPRITES_DIR)) {
    if (!kept.has(f)) fs.rmSync(path.join(SPRITES_DIR, f));
  }
  writeJson(path.join(SPRITES_DIR, "manifest.json"), manifest);
  const packed = packSprites(manifest, pngs, cache.info.name);
  console.log(`  sprites: ${SPRITES.length} interface + ${ITEMS.length} item icons -> ${rel(SPRITES_DIR)}, ${packed} of them in ${PACK_FILE}`);
  return manifest;
}
