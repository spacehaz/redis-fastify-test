import Fastify, { FastifyServerOptions } from 'fastify'
import poolPlugin from './plugins/db.js'
import redisPlugin from './plugins/redis.js'
import itemsRoutes from './modules/items/routes.js'
import healthRoutes from './modules/health/routes.js'
import metricsPlugin from './plugins/metrics.js'

export function buildApp(opts: FastifyServerOptions = {}) {
  const app = Fastify({ logger: { level: 'warn' }, ...opts })
  app.register(poolPlugin)
  app.register(redisPlugin)
  app.register(metricsPlugin)
  app.register(healthRoutes)
  app.register(itemsRoutes, { prefix: '/items' })
  return app
}
