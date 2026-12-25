import { fetchJsonOptional, joinUrl } from "./assets";

/**
 * World sound effects from the cache, played with WebAudio. The context is
 * created on the first user gesture (browser autoplay rules) and buffers are
 * decoded on first use.
 */

export type SoundName = "click" | "coins" | "levelup";

const SOUND_NAMES: readonly SoundName[] = ["click", "coins", "levelup"];

export class SoundBoard {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private readonly urls = new Map<SoundName, string>();
  private readonly buffers = new Map<SoundName, Promise<AudioBuffer | null>>();
  private enabled = true;
  /** Output gain; 0 is silent. */
  private level = 0.5;

  async load(assetBase: string): Promise<void> {
    const soundsBase = joinUrl(assetBase, "sounds/");
    const manifest = (await fetchJsonOptional(joinUrl(soundsBase, "manifest.json"))) as Partial<Record<SoundName, string>> | null;
    for (const name of SOUND_NAMES) {
      const file = manifest?.[name];
      if (file) this.urls.set(name, joinUrl(soundsBase, file));
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setVolume(gain: number): void {
    this.level = gain;
    if (this.gain) this.gain.gain.value = gain;
  }

  private get silent(): boolean {
    return !this.enabled || this.level <= 0;
  }

  /** Call from a user gesture: creates or resumes the audio context. */
  unlock(): void {
    if (typeof AudioContext === "undefined") return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.level;
      this.gain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private buffer(name: SoundName): Promise<AudioBuffer | null> {
    let pending = this.buffers.get(name);
    if (!pending) {
      const url = this.urls.get(name);
      const ctx = this.ctx;
      pending =
        url && ctx
          ? fetch(url)
              .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url} returned ${r.status}`))))
              .then((data) => ctx.decodeAudioData(data))
              .catch(() => null)
          : Promise.resolve(null);
      if (url && ctx) this.buffers.set(name, pending);
    }
    return pending;
  }

  play(name: SoundName, volume = 1): void {
    if (this.silent || !this.ctx || !this.gain || this.ctx.state !== "running") return;
    const ctx = this.ctx;
    const out = this.gain;
    void this.buffer(name).then((buffer) => {
      if (!buffer || this.silent || ctx.state !== "running") return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (volume !== 1) {
        const g = ctx.createGain();
        g.gain.value = volume;
        source.connect(g).connect(out);
      } else {
        source.connect(out);
      }
      source.start();
    });
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.gain = null;
    this.buffers.clear();
  }
}
