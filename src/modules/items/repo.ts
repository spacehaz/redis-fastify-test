import pg from 'pg'

export const insertItemQuery = async (pool: pg.Pool, name: string) => {
  const { rows } = await pool.query('INSERT INTO items(name) VALUES($1) RETURNING id, name', [name])
  return rows[0]
}

export const getItemByIdQuery = async (pool: pg.Pool, id: string) => {
  const { rows } = await pool.query('SELECT * FROM items WHERE id=$1', [id])
  return rows[0]
}