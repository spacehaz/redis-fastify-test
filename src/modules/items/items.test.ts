import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildTestApp, ensureSchema, resetDatabase } from '../../test/helpers.js'


describe('Items API', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildTestApp()
    await ensureSchema(app)
  })

  beforeEach(async () => {
    await resetDatabase(app)
  })

  afterAll(async () => {
    await app.close()
  })

  it('should create an item', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/items',
      payload: { name: 'Test Item' },
    })

    expect(response.statusCode).toBe(201)
    const body = response.json()
    expect(body).toHaveProperty('id')
    expect(body.name).toBe('Test Item')
  })

  it('should retrieve an item by ID', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/items',
      payload: { name: 'Test Item' },
    })

    const createdItem = createResponse.json()
    const getResponse = await app.inject({
      method: 'GET',
      url: `/items/${createdItem.id}`,
    })

    expect(getResponse.statusCode).toBe(200)
    const retrievedItem = getResponse.json()
    expect(retrievedItem.id).toBe(createdItem.id)
    expect(retrievedItem.name).toBe('Test Item')
  })
})