/**
 * In-game frame: HUD layout, chatbox, minimap, side panel, menus. Props and
 * callbacks only; the integrator wires the engine, network and wallet.
 */
import "@/ui/kit";
import "./frame.css";

export { appendLines, chatLine, fromWorldEvent, gameMessage, type ChatLine } from "./chat";
export { ContextMenu } from "./ContextMenu";
export { GameFrame } from "./GameFrame";
export type { MenuEntry } from "./menu";
export { COMPASS_CANVAS_SIZE, MINIMAP_SIZE } from "./MinimapPanel";
export { AccountPanel } from "./panels/AccountPanel";
export { EmotesPanel } from "./panels/EmotesPanel";
export { InventoryPanel } from "./panels/InventoryPanel";
export { LogoutPanel } from "./panels/LogoutPanel";
export { SettingsPanel, type GameSettings } from "./panels/SettingsPanel";
export type { SideTabId } from "./SidePanel";
