import {
  Histogram,
  Registry,
  Counter,
  collectDefaultMetrics
} from "prom-client"

import fp from 'fastify-plugin'

export default fp(async (app) => {
  const register = new Registry()

  const httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Request duration',
    labelNames: ['method', 'route'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [register]
  });

  // collecting requests count
  const requestCounter = new Counter({
    name: 'http_requests_total',
    help: 'Total HTTP requests',
    labelNames: ['method', 'route', 'status'],
    registers: [register]
  })

  collectDefaultMetrics({ register })

  app.addHook('onResponse', (request, reply, done) => {
    const route = request.routeOptions?.url ?? 'unknown'
    const labels = { method: request.method, route }
    requestCounter.inc({
      ...labels, status: reply.statusCode
    })
    httpDuration.observe(labels, reply.elapsedTime / 1000) // ms
    done()
  })


  app.get("/metrics", async (request, response) => {
    response.header('Content-Type', register.contentType)
    return register.metrics()
  })
}, { name: 'metrics' })

