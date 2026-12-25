import type pg from 'pg'
import type { Redis } from 'ioredis'

declare module 'fastify' {
  interface FastifyInstance {
    pool: pg.Pool
    redis: Redis
  }
}