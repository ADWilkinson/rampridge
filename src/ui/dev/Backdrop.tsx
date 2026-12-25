import { useEffect, useRef } from "react";
import "./harness.css";

/** The bank scene behind the bank and send harnesses; the plain backdrop colours show without `scene`. */
export function Backdrop({ scene }: { scene: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !scene) return;
    let dispose: (() => void) | null = null;
    let cancelled = false;
    import("./sceneBackdrop")
      .then((m) => {
        if (!cancelled) dispose = m.mountBankBackdrop(el);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [scene]);
  return <div ref={ref} className="bh-backdrop" />;
}
