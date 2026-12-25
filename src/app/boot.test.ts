import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Progress = { fraction: number; label: string };

/** A promise the test settles. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** What each attempt loads, settled by the tests: an engine and a set of fonts per attempt, and the sprites they share. */
const loads = vi.hoisted(() => ({
  engines: [] as { load: { resolve: () => void; reject: (err: Error) => void }; progress: (p: Progress) => void; destroyed: boolean }[],
  fonts: [] as { resolve: () => void }[],
  sprites: Promise.resolve(),
  picture: Promise.resolve(),
}));

vi.mock("@/game", () => ({
  createEngine: () => {
    const load = deferred();
    let listener: ((p: Progress) => void) | null = null;
    const engine = { load, progress: (p: Progress) => listener?.(p), destroyed: false };
    loads.engines.push(engine);
    return {
      on: (_event: string, fn: (p: Progress) => void) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
      load: () => load.promise,
      destroy: () => {
        engine.destroyed = true;
      },
      setTitleMode: () => undefined,
    };
  },
}));
vi.mock("@/game/osrs", () => ({ createCharacterFactory: () => ({}), renderCharacterPreview: () => undefined }));
vi.mock("@/ui/kit/sprites", () => ({
  ensureSprites: () => loads.sprites,
}));
vi.mock("./mobile", () => ({ installMobileGuards: () => undefined }));

const FAILED = "The bank could not be loaded. Check your connection and try again.";

/** Lets every settled promise and dynamic import run, without moving the clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("startBoot", () => {
  let sprites = deferred();
  let picture = deferred();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    sprites = deferred();
    loads.engines.length = 0;
    loads.fonts.length = 0;
    loads.sprites = sprites.promise;
    picture = deferred();
    loads.picture = picture.promise;
    const load = () => {
      const font = deferred();
      loads.fonts.push(font);
      return font.promise;
    };
    vi.stubGlobal("document", { fonts: { load }, createElement: () => ({ style: {} }) });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("Image", class {
      decode = () => loads.picture;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Starts an attempt and waits until its engine is loading. */
  async function attempt(startBoot: () => Promise<unknown>) {
    const running = startBoot();
    running.catch(() => undefined);
    const count = loads.engines.length;
    await vi.waitFor(() => expect(loads.engines.length).toBe(count + 1));
    return { running, engine: loads.engines[count]! };
  }

  const settleFonts = (fonts: { resolve: () => void }[]) => {
    for (const font of fonts) font.resolve();
  };

  it("keeps the error up while the sprites and fonts of the failed attempt go on loading", async () => {
    const { bootStore, startBoot } = await import("./boot");
    const { engine } = await attempt(startBoot);
    engine.progress({ fraction: 0.5, label: "Loading characters" });
    engine.load.reject(new Error("offline"));
    await flush();
    const failed = bootStore.getState();
    expect(failed).toMatchObject({ error: FAILED, runtime: null });

    await vi.advanceTimersByTimeAsync(500);
    expect(bootStore.getState()).toEqual(failed);
    settleFonts(loads.fonts);
    await flush();
    expect(bootStore.getState()).toEqual(failed);
    sprites.resolve();
    await flush();
    expect(bootStore.getState()).toEqual(failed);
  });

  it("loads on Try again, whatever the failed attempt still had to settle", async () => {
    const { bootStore, startBoot } = await import("./boot");
    const first = await attempt(startBoot);
    first.engine.progress({ fraction: 0.9, label: "Loading characters" });
    first.engine.load.reject(new Error("offline"));
    await flush();
    const firstFonts = loads.fonts.slice();

    const second = await attempt(startBoot);
    expect(first.engine.destroyed).toBe(true);
    expect(bootStore.getState().error).toBeNull();
    second.engine.progress({ fraction: 0.1, label: "Loading world data" });
    const retrying = bootStore.getState();
    expect(retrying).toMatchObject({ label: "Loading world data", error: null });

    // The first attempt's fonts arrive now: the bar stays where the second attempt has got to.
    settleFonts(firstFonts);
    await flush();
    expect(bootStore.getState()).toEqual(retrying);

    second.engine.load.resolve();
    settleFonts(loads.fonts);
    sprites.resolve();
    await flush();
    await expect(second.running).resolves.toBe(bootStore.getState().runtime);
    expect(bootStore.getState()).toMatchObject({ fraction: 1, label: "Ready", error: null });
  });

  it("shows the title as soon as its picture, sprites and fonts are in, while the world downloads", async () => {
    const { bootStore, startBoot } = await import("./boot");
    await attempt(startBoot);
    settleFonts(loads.fonts);
    sprites.resolve();
    await flush();
    expect(bootStore.getState().title).toBe(false);
    picture.resolve();
    await flush();
    expect(bootStore.getState()).toMatchObject({ title: true, runtime: null, error: null });
  });

  it("keeps the loading bar until the world is in when the picture can't be loaded", async () => {
    const { bootStore, startBoot } = await import("./boot");
    const { running, engine } = await attempt(startBoot);
    picture.reject(new Error("404"));
    settleFonts(loads.fonts);
    sprites.resolve();
    await flush();
    expect(bootStore.getState()).toMatchObject({ title: false, runtime: null, error: null });
    engine.load.resolve();
    await running;
    expect(bootStore.getState()).toMatchObject({ title: false, label: "Ready" });
  });

  it("keeps the title through a failed download, and gives a waiting player the game from the retry", async () => {
    const { bootStore, startBoot, whenLoaded } = await import("./boot");
    const first = await attempt(startBoot);
    settleFonts(loads.fonts);
    sprites.resolve();
    picture.resolve();
    await flush();
    let game: unknown = null;
    void whenLoaded().then((runtime) => (game = runtime));
    first.engine.load.reject(new Error("offline"));
    await flush();
    expect(bootStore.getState()).toMatchObject({ title: true, error: FAILED });
    expect(game).toBeNull();

    const second = await attempt(startBoot);
    expect(bootStore.getState()).toMatchObject({ title: true, error: null });
    settleFonts(loads.fonts);
    second.engine.load.resolve();
    expect(await second.running).toBe(await whenLoaded());
    expect(game).toBe(bootStore.getState().runtime);
  });
});
