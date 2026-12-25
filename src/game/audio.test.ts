import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoundBoard, parseSoundManifest } from "./audio";

describe("sound manifest", () => {
  it("reads name-to-file maps", () => {
    const m = parseSoundManifest({ coins: "coins.ogg", click: { file: "click.wav", id: 2266 } });
    expect(m.get("coins")).toBe("coins.ogg");
    expect(m.get("click")).toBe("click.wav");
  });

  it("reads lists and { sounds } wrappers", () => {
    const m = parseSoundManifest({ sounds: [{ name: "Coins", url: "/game/sounds/sfx_2585.wav" }, { id: 100, src: "sfx_100.wav" }] });
    expect(m.get("coins")).toBe("/game/sounds/sfx_2585.wav");
    expect(m.get("100")).toBe("sfx_100.wav");
  });

  it("ignores missing or malformed manifests", () => {
    expect(parseSoundManifest(null).size).toBe(0);
    expect(parseSoundManifest([1, 2]).size).toBe(0);
  });
});

describe("sound volume", () => {
  /** The gain of every node a board made, and how many sounds it started. */
  let gains: { gain: { value: number } }[];
  let started: number;

  beforeEach(() => {
    gains = [];
    started = 0;
    const node = { connect: (to: unknown) => to };
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "running";
        destination = node;
        createGain() {
          const gain = { ...node, gain: { value: 1 } };
          gains.push(gain);
          return gain;
        }
        createBufferSource() {
          return { ...node, buffer: null, start: () => started++ };
        }
        decodeAudioData = async () => ({});
      },
    );
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("manifest.json") ? Response.json({ coins: "coins.ogg" }) : new Response(new ArrayBuffer(8)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const board = async () => {
    const sounds = new SoundBoard();
    await sounds.load("/game/");
    return sounds;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("plays at the volume set before the first click, and follows it after", async () => {
    const sounds = await board();
    sounds.setVolume(0.15);
    sounds.unlock();
    expect(gains[0]!.gain.value).toBe(0.15);
    sounds.setVolume(0.6);
    expect(gains[0]!.gain.value).toBe(0.6);
    sounds.play("coins");
    await settle();
    expect(started).toBe(1);
  });

  it("starts nothing at zero, even for a sound still loading when the volume drops", async () => {
    const sounds = await board();
    sounds.unlock();
    sounds.play("coins");
    sounds.setVolume(0);
    await settle();
    sounds.play("coins");
    await settle();
    expect(started).toBe(0);
    expect(gains[0]!.gain.value).toBe(0);
  });
});
