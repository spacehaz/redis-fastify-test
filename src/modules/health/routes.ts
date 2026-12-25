import { FastifyInstance } from 'fastify'

export default async (app: FastifyInstance) => {
  app.route({
    method: 'GET',
    url: '/health',
    handler: async (request, response) => {
      await app.pool.query('SELECT 1')
      await app.redis.ping()
      response.send({ status: 'ok' })
    }
  })
}