import { GameEngine, type Engine, type EngineOptions } from "./engine";
import type { CharacterFactory } from "./osrs/types";

export interface CreateEngineOptions extends EngineOptions {
  characters: CharacterFactory;
}

/** The world engine. */
export function createEngine(options: CreateEngineOptions): Engine {
  return new GameEngine(options.characters, options);
}

export type { Engine, EngineOptions } from "./engine";
export type * from "./types";
