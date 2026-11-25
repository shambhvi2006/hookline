// The small slice of Redis the game service uses. src/server/core/redisKV.ts adapts Devvit
// Redis to this; MemoryKV is an in-memory version for tests and local runs.

export type KV = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  mGet(keys: string[]): Promise<(string | null)[]>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hIncrBy(key: string, field: string, by: number): Promise<number>;
  hSet(key: string, field: string, value: string): Promise<void>;
  /** sorted set: add/update member with score */
  zAdd(key: string, member: string, score: number): Promise<void>;
  /** members by ascending score, by rank (inclusive) */
  zRange(key: string, start: number, stop: number): Promise<{ member: string; score: number }[]>;
  /** 0-based rank by ascending score */
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  /** delete the key after `seconds` */
  expire(key: string, seconds: number): Promise<void>;
};

export class MemoryKV implements KV {
  async expire(): Promise<void> {
    // tests don't run long enough to care
  }
  private strings = new Map<string, string>();
  private hashes = new Map<string, Map<string, string>>();
  private zsets = new Map<string, Map<string, number>>();

  async get(key: string): Promise<string | undefined> {
    return this.strings.get(key);
  }
  async set(key: string, value: string): Promise<void> {
    this.strings.set(key, value);
  }
  async mGet(keys: string[]): Promise<(string | null)[]> {
    return keys.map((k) => this.strings.get(k) ?? null);
  }
  private hash(key: string): Map<string, string> {
    let h = this.hashes.get(key);
    if (!h) this.hashes.set(key, (h = new Map()));
    return h;
  }
  async hGet(key: string, field: string): Promise<string | undefined> {
    return this.hashes.get(key)?.get(field);
  }
  async hGetAll(key: string): Promise<Record<string, string>> {
    return Object.fromEntries(this.hashes.get(key) ?? []);
  }
  async hSet(key: string, field: string, value: string): Promise<void> {
    this.hash(key).set(field, value);
  }
  async hIncrBy(key: string, field: string, by: number): Promise<number> {
    const h = this.hash(key);
    const v = Number(h.get(field) ?? 0) + by;
    h.set(field, String(v));
    return v;
  }
  private sorted(key: string): [string, number][] {
    // Redis orders equal scores lexicographically by member
    return [...(this.zsets.get(key) ?? [])].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  }
  async zAdd(key: string, member: string, score: number): Promise<void> {
    let z = this.zsets.get(key);
    if (!z) this.zsets.set(key, (z = new Map()));
    z.set(member, score);
  }
  async zRange(key: string, start: number, stop: number): Promise<{ member: string; score: number }[]> {
    return this.sorted(key)
      .slice(start, stop + 1)
      .map(([member, score]) => ({ member, score }));
  }
  async zRank(key: string, member: string): Promise<number | undefined> {
    const i = this.sorted(key).findIndex(([m]) => m === member);
    return i < 0 ? undefined : i;
  }
  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }
}
