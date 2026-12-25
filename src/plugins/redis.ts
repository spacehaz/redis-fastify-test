import { Redis } from 'ioredis'
import fp from 'fastify-plugin'

export default fp(async (app) => {
  const redisUrl = process.env.REDIS_URL
  const redisClient =  new Redis(redisUrl || 'redis://localhost:6379')
  redisClient.on('error', (err) => app.log.error({ err }, 'redis error'))
  app.decorate('redis', redisClient)
  app.addHook('onClose', async () => { await redisClient.quit() })
}, { name: 'redis' })