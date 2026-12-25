import { useStore } from "zustand";
import { bootStore } from "./boot";
import { BootLoading } from "./BootLoading";
import { Game } from "./Game";

/**
 * The loading screen until the title can show, then the game. A download that
 * fails after that puts the loading screen's error and its Try again over the
 * title, which keeps whatever the player had started.
 */
export function App() {
  const title = useStore(bootStore, (s) => s.title || s.runtime !== null);
  const failed = useStore(bootStore, (s) => s.error !== null);
  return (
    <>
      {title && <Game inert={failed} />}
      {(!title || failed) && <BootLoading />}
    </>
  );
}
