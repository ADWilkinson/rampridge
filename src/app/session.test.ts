import { DEFAULT_APPEARANCE } from "@shared/world";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "@/game";
import { ApiError } from "@/net/http";
import { setPresenceLock } from "@/net/presenceLock";
import { clearSession, ensureSession } from "@/net/session";
import { useWorldStore } from "@/net/store";
import { RejoinNotice, WorldSession, isJoinRefusal, loadWorldClient } from "./session";

/** The realtime client: what it was asked for, in order. A world's view brings the player's own record. */
const realtime = vi.hoisted(() => ({ log: [] as string[], watch: (_world: number): void => undefined }));
vi.mock("@/net/world", () => ({
  openRealtime: () => {
    realtime.log.push("open");
    return () => realtime.log.push("let go");
  },
  reopenRealtime: () => realtime.log.push("reopen"),
  connectWorldStore: (world: number) => {
    realtime.log.push(`watch ${world}`);
    realtime.watch(world);
    return () => realtime.log.push(`stop ${world}`);
  },
}));

const FULL = "The bank is full right now. Try again in a few minutes.";
const NETWORK = "Too many players from your network are in the bank. Try again later.";
const full = () => new ApiError(429, "rate_limited", FULL, 60_000);

describe("isJoinRefusal", () => {
  it("is a 429 with a long wait: the room or network cap, or a ban", () => {
    expect(isJoinRefusal(full())).toBe(true);
    expect(isJoinRefusal(new ApiError(429, "rate_limited", NETWORK, 60_000))).toBe(true);
  });

  it("is not a throttle, a server failure or anything else", () => {
    expect(isJoinRefusal(new ApiError(429, "rate_limited", "You're doing that too quickly.", 400))).toBe(false);
    expect(isJoinRefusal(new ApiError(429, "rate_limited", "You're doing that too quickly."))).toBe(false);
    expect(isJoinRefusal(new ApiError(503, "server", "The RampRidge server is having trouble."))).toBe(false);
    expect(isJoinRefusal(new ApiError(0, "network", "Can't reach the RampRidge server."))).toBe(false);
    expect(isJoinRefusal(new Error(FULL))).toBe(false);
  });
});

describe("RejoinNotice", () => {
  const make = () => {
    const posted: string[] = [];
    const notice = new RejoinNotice((text) => posted.push(text));
    return { notice, posted };
  };

  it("posts the server's refusal once while heartbeats keep retrying", () => {
    const { notice, posted } = make();
    notice.inWorld = true;
    for (let i = 0; i < 5; i++) notice.note(full());
    expect(posted).toEqual([FULL]);
  });

  it("posts a different refusal once too", () => {
    const { notice, posted } = make();
    notice.inWorld = true;
    notice.note(full());
    notice.note(new ApiError(429, "rate_limited", NETWORK, 60_000));
    notice.note(full());
    expect(posted).toEqual([FULL, NETWORK]);
  });

  it("speaks again after the player got back in", () => {
    const { notice, posted } = make();
    notice.inWorld = true;
    notice.note(full());
    notice.reset();
    notice.note(full());
    expect(posted).toEqual([FULL, FULL]);
  });

  it("leaves a refused first entry to the title screen", () => {
    const { notice, posted } = make();
    notice.note(full());
    expect(posted).toEqual([]);
  });

  it("stays quiet for heartbeat failures that aren't refusals", () => {
    const { notice, posted } = make();
    notice.inWorld = true;
    notice.note(new ApiError(0, "network", "Can't reach the RampRidge server."));
    notice.note(new ApiError(429, "rate_limited", "You're doing that too quickly.", 300));
    expect(posted).toEqual([]);
  });
});

describe("entering a world", () => {
  const PID = "abcdefghij012345";
  type Reply = { status: number; body: Record<string, unknown> };
  const joined = (world: number): Reply => ({ status: 200, body: { ok: true, now: Date.now(), world, token: `in-${world}` } });
  const refused = (status: number, code: string, error: string, retryAfterMs?: number): Reply => ({ status, body: { ok: false, now: Date.now(), code, error, retryAfterMs } });

  let answers: Array<(reply: Reply) => void>;
  let placed: string[];
  let session: WorldSession;

  /** Answers the oldest join still waiting for the server. */
  const answer = async (reply: Reply) => {
    await vi.waitFor(() => expect(answers).not.toHaveLength(0));
    answers.shift()!(reply);
  };

  const enter = async () => session.enter(await ensureSession(), DEFAULT_APPEARANCE);

  beforeEach(() => {
    clearSession();
    setPresenceLock(null);
    useWorldStore.getState().resetWorld();
    answers = [];
    placed = [];
    realtime.log = [];
    realtime.watch = () => {
      const record = { n: "Guest1234", a: DEFAULT_APPEARANCE, p: "3185,3436", t: 0, r: false, e: null, et: null, w: null, s: null, ls: Date.now(), j: Date.now() };
      useWorldStore.getState().upsertPlayer(PID, record);
    };
    const page = { addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal("window", page);
    vi.stubGlobal("document", { hidden: false, ...page });
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      const reply = ({ status, body }: Reply) => new Response(JSON.stringify(body), { status });
      if (path === "/api/session") return reply({ status: 200, body: { ok: true, token: "t1", pid: PID, name: "Guest1234", wallet: null, now: Date.now() } });
      if ((JSON.parse(String(init.body)) as { type: string }).type !== "join") return reply({ status: 200, body: { ok: true, now: Date.now() } });
      return reply(await new Promise<Reply>((resolve) => answers.push(resolve)));
    });
    const engine = { setLocalPlayer: () => placed.push("placed"), setTitleMode: () => undefined, syncPlayers: () => undefined, setStalls: () => undefined };
    session = new WorldSession(engine as unknown as Engine);
  });

  afterEach(() => {
    vi.useRealTimers();
    session.leave();
    vi.unstubAllGlobals();
  });

  it("connects while the join is on its way, and watches only the world the join names", async () => {
    const entered = enter();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await vi.waitFor(() => expect(realtime.log).toEqual(["open"]));
    await answer(joined(302));
    expect(await entered).toBe(302);
    expect(realtime.log).toEqual(["open", "watch 302", "let go"]);
    expect(placed).toHaveLength(1);
  });

  it("opens no connection until the player enters", async () => {
    await loadWorldClient();
    await ensureSession();
    expect(realtime.log).toEqual([]);
  });

  it.each([
    ["the bank is full", refused(429, "rate_limited", FULL, 60_000), FULL],
    ["the world is full", refused(409, "conflict", "World 302 is full."), "World 302 is full."],
    ["the server fails", refused(500, "server", "Something broke."), "Something broke."],
  ])("lets go of the connection and watches nothing when %s", async (_why, reply, message) => {
    const entered = enter();
    await answer(reply);
    await expect(entered).rejects.toThrow(message);
    await vi.waitFor(() => expect(realtime.log).toEqual(["open", "let go"]));
    expect(placed).toEqual([]);
  });

  it("holds one connection through a short throttle", async () => {
    const entered = enter();
    await answer(refused(429, "rate_limited", "You're doing that too quickly.", 20));
    await answer(joined(303));
    expect(await entered).toBe(303);
    expect(realtime.log).toEqual(["open", "watch 303", "let go"]);
  });

  it("opens a fresh connection for the next try", async () => {
    const first = enter();
    await answer(refused(429, "rate_limited", FULL, 60_000));
    await expect(first).rejects.toThrow(FULL);
    const second = enter();
    await answer(joined(302));
    await second;
    expect(realtime.log).toEqual(["open", "let go", "open", "watch 302", "let go"]);
  });

  it("watches nothing when the player leaves while the join is on its way", async () => {
    const entered = enter();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    session.leave();
    await answer(joined(302));
    await expect(entered).rejects.toThrow("You left the bank.");
    await vi.waitFor(() => expect(realtime.log).toEqual(["open", "let go"]));
    expect(placed).toEqual([]);
  });

  it.each([
    ["was open before the join was answered", "online"],
    ["is still opening", "connecting"],
  ] as const)("starts a fresh connection, once, when one that %s brings nothing", async (_what, status) => {
    const bringRecord = realtime.watch;
    realtime.watch = () => useWorldStore.getState().setStatus(status);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const entered = enter();
    await answer(joined(302));
    await vi.waitFor(() => expect(realtime.log).toEqual(["open", "watch 302", "let go"]));

    await vi.advanceTimersByTimeAsync(2_000);
    expect(realtime.log).not.toContain("reopen");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(realtime.log.filter((entry) => entry === "reopen")).toHaveLength(1);
    expect(placed).toEqual([]);
    bringRecord(302);
    expect(await entered).toBe(302);
    expect(placed).toHaveLength(1);
  });

  it("leaves a slow connection alone once it has opened, however long the record takes", async () => {
    const bringRecord = realtime.watch;
    realtime.watch = () => useWorldStore.getState().setStatus("connecting");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const entered = enter();
    await answer(joined(302));
    await vi.waitFor(() => expect(realtime.log).toEqual(["open", "watch 302", "let go"]));

    await vi.advanceTimersByTimeAsync(2_000);
    useWorldStore.getState().setStatus("online");
    await vi.advanceTimersByTimeAsync(3_500);
    expect(placed).toEqual([]);
    bringRecord(302);
    await entered;
    expect(realtime.log).toEqual(["open", "watch 302", "let go"]);
  });

  it("doesn't open one again after the player has left", async () => {
    realtime.watch = () => useWorldStore.getState().setStatus("online");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const entered = enter();
    await answer(joined(302));
    await vi.waitFor(() => expect(realtime.log.at(-1)).toBe("let go"));
    session.leave();
    await vi.advanceTimersByTimeAsync(6_000);
    await entered;
    expect(realtime.log).not.toContain("reopen");
  });

  it("keeps a connection that brought the record", async () => {
    const bringRecord = realtime.watch;
    realtime.watch = (world) => {
      useWorldStore.getState().setStatus("online");
      bringRecord(world);
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const entered = enter();
    await answer(joined(302));
    await entered;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(realtime.log).toEqual(["open", "watch 302", "let go"]);
  });

  it("switches worlds on the connection it has", async () => {
    const entered = enter();
    await answer(joined(302));
    await entered;
    const hopped = session.hop(305);
    await answer(joined(305));
    await hopped;
    await vi.waitFor(() => expect(realtime.log).toEqual(["open", "watch 302", "let go", "stop 302", "watch 305"]));
  });
});
