import { beforeEach, describe, expect, it, vi } from "vitest";

/** The SDK's side of the connection: online or not, and every change in order. */
const sdk = vi.hoisted(() => ({ online: false, log: [] as string[], broken: false }));

vi.mock("firebase/app", () => ({
  getApps: () => [],
  initializeApp: () => {
    if (sdk.broken) throw new Error("no realtime SDK here");
    return {};
  },
}));
vi.mock("firebase/database", () => {
  const db = {};
  const go = (online: boolean) => () => {
    if (sdk.online !== online) sdk.log.push(online ? "online" : "offline");
    sdk.online = online;
  };
  const listen = (ref: { path: string }) => {
    sdk.log.push(`watch ${ref.path}`);
    return () => undefined;
  };
  return {
    getDatabase: () => db,
    connectDatabaseEmulator: () => undefined,
    goOnline: go(true),
    goOffline: go(false),
    ref: (_db: unknown, path: string) => ({ path }),
    query: (ref: unknown) => ref,
    orderByChild: () => null,
    limitToLast: () => null,
    onValue: () => () => undefined,
    onChildAdded: listen,
    onChildChanged: () => () => undefined,
    onChildRemoved: () => () => undefined,
  };
});

const { createFirebaseTransport } = await import("./transport");
const { openRealtime, reopenRealtime } = await import("./world");

const CONFIG = { databaseURL: "https://example.firebaseio.com" };
const SINK = { child: () => undefined, status: () => undefined, offset: () => undefined };
const watching = (world: number) => [`watch worlds/${world}/players`, `watch worlds/${world}/chat`, `watch worlds/${world}/events`];

/** Lets a closing connection close: it goes one task after its last user. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(async () => {
  await settle();
  sdk.online = false;
  sdk.broken = false;
  sdk.log = [];
});

describe("the realtime connection", () => {
  it("opens before a world is known without watching anything, and the world's view takes it over", async () => {
    const release = openRealtime();
    expect(sdk.log).toEqual(["online"]);
    const view = createFirebaseTransport(CONFIG, 302);
    view.start(SINK);
    release();
    await settle();
    expect(sdk.log).toEqual(["online", ...watching(302)]);
    view.stop();
    await settle();
    expect(sdk.log.at(-1)).toBe("offline");
  });

  it("closes when it is let go and no view uses it", async () => {
    const release = openRealtime();
    release();
    await settle();
    expect(sdk.log).toEqual(["online", "offline"]);
  });

  it("opens again for the next try, straight after a failed one too", async () => {
    openRealtime()();
    const release = openRealtime();
    await settle();
    expect(sdk.online).toBe(true);
    release();
    await settle();
    expect(sdk.online).toBe(false);
  });

  it("counts each hold once, so letting go twice can't close another view's connection", async () => {
    const release = openRealtime();
    const view = createFirebaseTransport(CONFIG, 302);
    view.start(SINK);
    release();
    release();
    await settle();
    expect(sdk.online).toBe(true);
    view.stop();
    view.stop();
    await settle();
    expect(sdk.online).toBe(false);
  });

  it("stays open through a hop from one world's view to the next", async () => {
    const from = createFirebaseTransport(CONFIG, 302);
    from.start(SINK);
    from.stop();
    const to = createFirebaseTransport(CONFIG, 303);
    to.start(SINK);
    await settle();
    expect(sdk.log).toEqual(["online", ...watching(302), ...watching(303)]);
    to.stop();
  });

  it("can be replaced under a view, which still closes it when it stops", async () => {
    const view = createFirebaseTransport(CONFIG, 302);
    view.start(SINK);
    reopenRealtime();
    expect(sdk.log).toEqual(["online", ...watching(302), "offline", "online"]);
    view.stop();
    await settle();
    expect(sdk.online).toBe(false);
  });

  it("leaves a browser the SDK can't run in to the event stream", () => {
    sdk.broken = true;
    expect(() => openRealtime()()).not.toThrow();
    expect(() => reopenRealtime()).not.toThrow();
    expect(sdk.log).toEqual([]);
  });
});
