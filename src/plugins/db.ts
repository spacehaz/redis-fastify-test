import pg from 'pg'
import fp from 'fastify-plugin'

export default fp(async (app) => {
  const dbConnectionString = process.env.DATABASE_URL || 'postgres://app:secret@localhost:5432/app'
  const pool = new pg.Pool({ connectionString: dbConnectionString, max: 10 })
  pool.on('error', (err) => app.log.error({ err }, 'pg pool error'))
  app.decorate('pool', pool)
  app.addHook('onClose', async () => { await pool.end() })
}, { name: 'db' })
