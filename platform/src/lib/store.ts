/**
 * Key-value store for app state: sessions are cookies, so this holds projects, members, claims,
 * bundles, rate-limit counters and the audit log. Upstash Redis in production (free tier), an
 * in-memory map for local development and tests.
 */
import { Redis } from "@upstash/redis";

export interface Store {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { nx?: boolean; ex?: number }): Promise<boolean>;
  del(key: string): Promise<void>;
  hget<T>(key: string, field: string): Promise<T | null>;
  hset(key: string, field: string, value: unknown): Promise<void>;
  hdel(key: string, field: string): Promise<void>;
  hgetall<T>(key: string): Promise<Record<string, T>>;
  sadd(key: string, member: string): Promise<void>;
  srem(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  lpush(key: string, value: unknown): Promise<void>;
  lrange<T>(key: string, start: number, stop: number): Promise<T[]>;
  ltrim(key: string, start: number, stop: number): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
}

type Entry = { value: unknown; expires?: number };

/** For local development and tests only: lost on restart, one process. */
export class MemoryStore implements Store {
  private data = new Map<string, Entry>();

  private live(key: string): Entry | undefined {
    const e = this.data.get(key);
    if (e?.expires && e.expires <= Date.now()) {
      this.data.delete(key);
      return undefined;
    }
    return e;
  }
  private clone<T>(v: unknown): T {
    return v === undefined ? (null as T) : (structuredClone(v) as T);
  }
  async get<T>(key: string) {
    const e = this.live(key);
    return e ? this.clone<T>(e.value) : null;
  }
  async set(key: string, value: unknown, opts: { nx?: boolean; ex?: number } = {}) {
    if (opts.nx && this.live(key)) return false;
    this.data.set(key, { value: structuredClone(value), expires: opts.ex ? Date.now() + opts.ex * 1000 : undefined });
    return true;
  }
  async del(key: string) {
    this.data.delete(key);
  }
  private map(key: string): Map<string, unknown> {
    let e = this.live(key);
    if (!e) {
      e = { value: new Map<string, unknown>() };
      this.data.set(key, e);
    }
    return e.value as Map<string, unknown>;
  }
  async hget<T>(key: string, field: string) {
    const v = this.live(key) ? (this.live(key)!.value as Map<string, unknown>).get(field) : undefined;
    return v === undefined ? null : this.clone<T>(v);
  }
  async hset(key: string, field: string, value: unknown) {
    this.map(key).set(field, structuredClone(value));
  }
  async hdel(key: string, field: string) {
    if (this.live(key)) this.map(key).delete(field);
  }
  async hgetall<T>(key: string) {
    const out: Record<string, T> = {};
    if (this.live(key)) for (const [k, v] of this.map(key)) out[k] = this.clone<T>(v);
    return out;
  }
  private set_(key: string): Set<string> {
    let e = this.live(key);
    if (!e) {
      e = { value: new Set<string>() };
      this.data.set(key, e);
    }
    return e.value as Set<string>;
  }
  async sadd(key: string, member: string) {
    this.set_(key).add(member);
  }
  async srem(key: string, member: string) {
    if (this.live(key)) this.set_(key).delete(member);
  }
  async smembers(key: string) {
    return this.live(key) ? [...this.set_(key)].sort() : [];
  }
  private list(key: string): unknown[] {
    let e = this.live(key);
    if (!e) {
      e = { value: [] as unknown[] };
      this.data.set(key, e);
    }
    return e.value as unknown[];
  }
  async lpush(key: string, value: unknown) {
    this.list(key).unshift(structuredClone(value));
  }
  async lrange<T>(key: string, start: number, stop: number) {
    if (!this.live(key)) return [];
    const l = this.list(key);
    return l.slice(start, stop < 0 ? l.length + stop + 1 : stop + 1).map((v) => this.clone<T>(v));
  }
  async ltrim(key: string, start: number, stop: number) {
    if (!this.live(key)) return;
    const l = this.list(key);
    const kept = l.slice(start, stop < 0 ? l.length + stop + 1 : stop + 1);
    l.splice(0, l.length, ...kept);
  }
  async incr(key: string, ttlSeconds: number) {
    const e = this.live(key);
    const n = ((e?.value as number) ?? 0) + 1;
    this.data.set(key, { value: n, expires: e?.expires ?? Date.now() + ttlSeconds * 1000 });
    return n;
  }
}

export class UpstashStore implements Store {
  constructor(private redis: Redis) {}
  async get<T>(key: string) {
    return (await this.redis.get<T>(key)) ?? null;
  }
  async set(key: string, value: unknown, opts: { nx?: boolean; ex?: number } = {}) {
    const r = opts.nx
      ? opts.ex
        ? await this.redis.set(key, value, { nx: true, ex: opts.ex })
        : await this.redis.set(key, value, { nx: true })
      : opts.ex
        ? await this.redis.set(key, value, { ex: opts.ex })
        : await this.redis.set(key, value);
    return r === "OK";
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async hget<T>(key: string, field: string) {
    return (await this.redis.hget<T>(key, field)) ?? null;
  }
  async hset(key: string, field: string, value: unknown) {
    await this.redis.hset(key, { [field]: value });
  }
  async hdel(key: string, field: string) {
    await this.redis.hdel(key, field);
  }
  async hgetall<T>(key: string) {
    return ((await this.redis.hgetall<Record<string, T>>(key)) ?? {}) as Record<string, T>;
  }
  async sadd(key: string, member: string) {
    await this.redis.sadd(key, member);
  }
  async srem(key: string, member: string) {
    await this.redis.srem(key, member);
  }
  async smembers(key: string) {
    return ((await this.redis.smembers(key)) as string[]).sort();
  }
  async lpush(key: string, value: unknown) {
    await this.redis.lpush(key, value);
  }
  async lrange<T>(key: string, start: number, stop: number) {
    return (await this.redis.lrange<T>(key, start, stop)) as T[];
  }
  async ltrim(key: string, start: number, stop: number) {
    await this.redis.ltrim(key, start, stop);
  }
  async incr(key: string, ttlSeconds: number) {
    const p = this.redis.pipeline();
    p.incr(key);
    p.expire(key, ttlSeconds, "NX");
    const [n] = (await p.exec()) as [number, number];
    return n;
  }
}

const g = globalThis as unknown as { __pwbStore?: Store };

/** True when running on Vercel (preview or production), where development shortcuts are off. */
export const onVercel = () => process.env.VERCEL === "1";

export function store(): Store {
  if (g.__pwbStore) return g.__pwbStore;
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (url && token) g.__pwbStore = new UpstashStore(new Redis({ url, token }));
  else if (onVercel()) throw new Error("No Redis configured: set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN");
  else g.__pwbStore = new MemoryStore();
  return g.__pwbStore;
}

/** Tests only. */
export function useStore(s: Store) {
  g.__pwbStore = s;
}
