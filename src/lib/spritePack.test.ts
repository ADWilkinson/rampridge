import { beforeEach, describe, expect, it, vi } from "vitest";
import { SPRITE_PACK, SPRITE_PACK_BYTES, SPRITE_PACK_HASH } from "./spritePack.generated";

const URL_WITH_HASH = expect.stringMatching(new RegExp(`game/sprites/pack\\.bin\\?v=${SPRITE_PACK_HASH}$`));

/** A pack of the right length whose every byte says where it is. */
const bytes = new Uint8Array(SPRITE_PACK_BYTES).map((_, i) => i % 251);

const serve = (body: BodyInit = bytes, status = 200) => Promise.resolve(new Response(body, { status }));
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

describe("loadSpritePack", () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  let pack: typeof import("./spritePack");

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("fetch", fetch.mockReset());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    pack = await import("./spritePack");
  });

  it("downloads once for every caller and cuts out each PNG", async () => {
    fetch.mockImplementation(() => serve());
    const [one, two] = await Promise.all([pack.loadSpritePack(), pack.loadSpritePack()]);
    expect(two).toBe(one);
    expect(await pack.loadSpritePack()).toBe(one);
    expect(fetch.mock.calls).toEqual([[URL_WITH_HASH, { cache: undefined }]]);

    expect([...one.keys()]).toEqual(Object.keys(SPRITE_PACK));
    const [start, length, w, h] = SPRITE_PACK.compass;
    const compass = one.get("compass")!;
    expect(compass).toMatchObject({ w, h, url: expect.stringMatching(/^data:image\/png;base64,/) });
    vi.unstubAllGlobals();
    const png = await globalThis.fetch(compass.url);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await png.arrayBuffer())).toEqual(bytes.slice(start, start + length));
  });

  it.each([
    ["the network fails", offline],
    ["the file is missing", () => serve(bytes, 404)],
    ["the host answers with another file", () => serve("<!doctype html>")],
  ])("tries once more, past the HTTP cache, when %s", async (_, failure) => {
    fetch.mockImplementationOnce(failure).mockImplementation(() => serve());
    expect((await pack.loadSpritePack()).size).toBe(Object.keys(SPRITE_PACK).length);
    expect(fetch.mock.calls).toEqual([
      [URL_WITH_HASH, { cache: undefined }],
      [URL_WITH_HASH, { cache: "reload" }],
    ]);
  });

  it("forgets a failure, so a later call brings the pack to everyone waiting", async () => {
    let arrived = false;
    void pack.spritePackArrived.then(() => (arrived = true));
    fetch.mockImplementation(offline);
    await expect(pack.loadSpritePack()).rejects.toThrow("Failed to fetch");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(arrived).toBe(false);

    fetch.mockImplementation(() => serve());
    const loaded = await pack.loadSpritePack();
    expect(await pack.spritePackArrived).toBe(loaded);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
