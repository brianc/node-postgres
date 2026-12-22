'use strict'
const helper = require('../test-helper')
const pg = helper.pg
const assert = require('assert')

const suite = new helper.Suite()

// A transaction whose statement waits on a row lock held by another session until query_timeout fires.
// Without destroyOnQueryTimeout the statement keeps running on the server: the ROLLBACK queued behind it
// times out as well, the client goes back to the pool with the transaction still open, and the next caller's
// COMMIT commits the work the first caller was told had failed.
if (!helper.args.native) {
  suite.test('destroyOnQueryTimeout: a timed-out transaction is never committed by the next pool user', async () => {
    const table = `dqt_${process.pid}_${Date.now()}`
    const admin = new pg.Client()
    await admin.connect()
    await admin.query(`CREATE TABLE ${table} (id text PRIMARY KEY, n int)`)
    await admin.query(`INSERT INTO ${table} VALUES ('locked', 0)`)

    const locker = new pg.Client()
    await locker.connect()
    const pool = new pg.Pool({ max: 1, query_timeout: 200, destroyOnQueryTimeout: true })
    try {
      await locker.query('BEGIN')
      await locker.query(`SELECT * FROM ${table} WHERE id = 'locked' FOR UPDATE`)

      const client = await pool.connect()
      const started = Date.now()
      await client.query('BEGIN')
      await client.query(`INSERT INTO ${table} VALUES ('failed-order', 1)`)
      await assert.rejects(client.query(`UPDATE ${table} SET n = n + 1 WHERE id = 'locked'`), /Query read timeout/)
      await assert.rejects(client.query('ROLLBACK')) // fails right away: the connection is gone
      assert(Date.now() - started < 1000, 'failed fast')
      assert.strictEqual(client._queryable, false)
      client.release()

      // the next pool user gets a fresh connection, and its COMMIT only commits its own work
      const next = await pool.connect()
      await next.query('BEGIN')
      await next.query(`INSERT INTO ${table} VALUES ('next-order', 1)`)
      await next.query('COMMIT')
      next.release()

      // the server-side statement was cancelled: nothing of that session waits on the lock any more
      let waiting
      for (let i = 0; i < 50; i++) {
        const r = await admin.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity WHERE query LIKE 'UPDATE ${table}%' AND state = 'active'`
        )
        waiting = r.rows[0].n
        if (waiting === 0) break
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      assert.strictEqual(waiting, 0, 'timed-out statement still running on the server')

      await locker.query('COMMIT')
      const rows = (await admin.query(`SELECT id FROM ${table} ORDER BY id`)).rows.map((r) => r.id)
      assert.deepStrictEqual(rows, ['locked', 'next-order'])
    } finally {
      await pool.end()
      await locker.end()
      await admin.query(`DROP TABLE IF EXISTS ${table}`)
      await admin.end()
    }
  })

  suite.test(
    'destroyOnQueryTimeout: a queued query that times out is only dropped, the sent one closes the client',
    async () => {
      const client = new pg.Client({ query_timeout: 200, destroyOnQueryTimeout: true })
      await client.connect()
      const slow = client.query('SELECT pg_sleep(0.5)').catch((e) => e)
      const queued = client.query({ text: 'SELECT 1', query_timeout: 50 }).catch((e) => e)
      assert.match((await queued).message, /Query read timeout/)
      // the queued query was never sent, so only the slow one counts; it times out and the client is closed
      assert.match((await slow).message, /Query read timeout/)
      assert.strictEqual(client._queryable, false)
      await client.end()
    }
  )

  suite.test('without destroyOnQueryTimeout the client is kept (default behaviour unchanged)', async () => {
    const client = new pg.Client({ query_timeout: 100 })
    await client.connect()
    await assert.rejects(client.query('SELECT pg_sleep(0.15)'), /Query read timeout/)
    assert.strictEqual(client._queryable, true)
    const r = await client.query('SELECT 1 AS one')
    assert.strictEqual(r.rows[0].one, 1)
    await client.end()
  })
}
