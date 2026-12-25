import { FastifyInstance, FastifyRequest } from 'fastify'
import { TItemCreateRequest } from "./types.js"
import { createItemSchema, getItemSchema } from "./schemas.js"
import { insertItemQuery, getItemByIdQuery } from "./repo.js"

export default async (app: FastifyInstance) => {
  app.get("/:id",
    getItemSchema,
    async (request: FastifyRequest<{ Params: { id: string }; Querystring: { nocache?: string } }>, response) => {
      const { id } = request.params
      const nocache = request.query.nocache === "1"
      const key = `item:${id}`
      if (!nocache) {
        const item = await app.redis.get(key)
        if (item) return JSON.parse(item)
      }
      const row = await getItemByIdQuery(app.pool, id)
      if (!row) {
        return response.code(404).send({ error: 'Not found' })
      }
      if (!nocache) await app.redis.set(key, JSON.stringify(row), 'EX', 60)
      response.send(row)
    }
  )

  app.post("/",
    createItemSchema,
    async (request: FastifyRequest<{ Body: TItemCreateRequest }>, response) => {
      const { name } = request.body

      if (!name) return response.code(400).send({ error: 'Name required' })
      const row = await insertItemQuery(app.pool, name)
      await app.redis.set(`item:${row.id}`, JSON.stringify(row), 'EX', 60)
      response.code(201).send(row)
    }
  )
}