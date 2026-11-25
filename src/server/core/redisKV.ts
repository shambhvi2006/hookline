import { redis } from '@devvit/web/server';
import type { KV } from '../../shared/service/kv';

/** Devvit Redis behind the game service's KV interface. */
export const redisKV: KV = {
  get: (key) => redis.get(key),
  set: async (key, value) => {
    await redis.set(key, value);
  },
  mGet: (keys) => (keys.length ? redis.mGet(keys) : Promise.resolve([])),
  hGet: (key, field) => redis.hGet(key, field),
  hGetAll: (key) => redis.hGetAll(key),
  hIncrBy: (key, field, by) => redis.hIncrBy(key, field, by),
  hSet: async (key, field, value) => {
    await redis.hSet(key, { [field]: value });
  },
  zAdd: async (key, member, score) => {
    await redis.zAdd(key, { member, score });
  },
  zRange: (key, start, stop) => redis.zRange(key, start, stop, { by: 'rank' }),
  zRank: (key, member) => redis.zRank(key, member),
  zCard: (key) => redis.zCard(key),
  expire: (key, seconds) => redis.expire(key, seconds),
};
