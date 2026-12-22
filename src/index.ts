import Fastify, { FastifyRequest } from 'fastify'
import pg from 'pg'
import { Redis } from 'ioredis'
import {
  Histogram,
  register,
  Counter,
  collectDefaultMetrics
} from "prom-client"
import TItemRequest from "./types/item-create-request.js"


const dbConnectionString = process.env.DATABASE_URL || 'postgres://app:secret@localhost:5432/app'
const redisUrl = process.env.REDIS_URL

const pool = new pg.Pool({
  connectionString: dbConnectionString,
  max: 10
})

const redisClient =  new Redis(redisUrl || 'redis://localhost:6379')
redisClient.on('error', (err) => app.log.error({ err }, 'redis error'))
pool.on('error', (err) => app.log.error({ err }, 'pg pool error'))


// collecting duration metrics
const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Request duration',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
});

// collecting requests count
const requestCounter = new Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['method', 'route', 'status'],
})

collectDefaultMetrics()

const app = Fastify({
  logger: {
    level: 'warn'
    // includes warns, errors and fatals
  }
})

app.addHook('onResponse', (request, reply, done) => {
  const route = request.routeOptions?.url ?? 'unknown'
  const labels = { method: request.method, route }
  requestCounter.inc({
    ...labels, status: reply.statusCode
  })
  httpDuration.observe(labels, reply.elapsedTime / 1000) // ms
  done()
})

// endpoint to check health
app.route({
  method: 'GET',
  url: '/health',
  handler: async (request, response) => {
    await pool.query('SELECT 1')
    await redisClient.ping()
    response.send({ status: 'ok' })
  }
})


// endpoint to check item by ID
app.get("/items/:id",
  {
    schema: {
      params: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
      querystring: { type: 'object', properties: { nocache: { type: 'string', enum: ['0', '1'] } } },
    },
  },
  async (request: FastifyRequest<{ Params: { id: string }; Querystring: { nocache?: string } }>, response) => {
  const { id } = request.params
  const nocache = request.query.nocache === "1"
  const key = `item:${id}`
   if (!nocache) {
    const item = await redisClient.get(key)
    if (item) return JSON.parse(item)
  }
  const { rows } = await pool.query('SELECT * FROM items WHERE id=$1', [id])
  const row = rows[0]
  if (!row) {
    return response.code(404).send({ error: 'Not found' })
  }
  if (!nocache) await redisClient.set(key, JSON.stringify(row), 'EX', 60)
  response.send(row)
})

app.post("/items",
  {
    // build-in Joi like validation
    schema: {
      body: {
        type: 'object',
        required: ['name'],
        additionalProperties: false,
        properties: { name: { type: 'string', minLength: 1 } },
      },
    },
  },
  async (request: FastifyRequest<{ Body: TItemRequest }>, response) => {
  const { name } = request.body

  if (!name) return response.code(400).send({ error: 'Name required' })
  const { rows } = await pool.query('INSERT INTO items(name) VALUES($1) RETURNING id, name', [name])
  const row = rows[0]
  await redisClient.set(`item:${row.id}`, JSON.stringify(row), 'EX', 60)
  response.code(201).send(row)
})


app.get("/metrics", async (request, response) => {
  response.header('Content-Type', register.contentType)
  return register.metrics()
})

await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT) || 3000 })
console.log('Server started')