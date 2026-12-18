/** Fixed-window rate limits on writes, counted in the store. */
import { store } from "./store";

export async function allow(bucket: string, limit: number, windowSeconds: number): Promise<boolean> {
  const slot = Math.floor(Date.now() / 1000 / windowSeconds);
  const n = await store().incr(`rl:${bucket}:${slot}`, windowSeconds + 5);
  return n <= limit;
}

export const LIMITS = {
  upload: { limit: 30, window: 3600 }, // per repository
  write: { limit: 60, window: 600 }, // per signed-in user
  signin: { limit: 30, window: 600 }, // per client address
};
