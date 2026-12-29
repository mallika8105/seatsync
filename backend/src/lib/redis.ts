import { Redis } from 'ioredis';
import { config } from '../config.js';

export const createRedis = () => new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });
export const redis = createRedis();
