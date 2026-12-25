import { buildApp } from '../app.js'
import { FastifyInstance } from 'fastify'

export async function buildTestApp(): Promise<FastifyInstance> {
  const app = buildApp()
  await app.ready()
  return app
}

export async function ensureSchema(app: FastifyInstance) {
  await app.pool.query(`
    CREATE TABLE IF NOT EXISTS items (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL
    )
  `)
}

export async function resetDatabase(app: FastifyInstance) {
  await app.pool.query('TRUNCATE items RESTART IDENTITY CASCADE')
  await app.redis.flushdb()
}