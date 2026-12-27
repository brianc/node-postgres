const describe = require('mocha').describe
const it = require('mocha').it
const expect = require('expect.js')
const { getEventListeners } = require('events')

const Pool = require('..')

const settle = (promise) =>
  promise.then(
    (res) => ({ res }),
    (err) => ({ err })
  )

const abortError = (ac, reason) => (ac.signal.reason !== undefined ? reason : undefined)

describe('pool.query with an AbortSignal', () => {
  it('rejects at once with an already aborted signal and checks out no client', async () => {
    const pool = new Pool({ max: 1 })
    const ac = new AbortController()
    const reason = new Error('gave up')
    ac.abort(reason)
    const { err } = await settle(pool.query({ text: 'SELECT 1', signal: ac.signal }))
    expect(err).to.be.ok()
    if (abortError(ac, reason)) {
      expect(err).to.equal(reason)
    } else {
      expect(err.name).to.equal('AbortError')
    }
    expect(pool.totalCount).to.equal(0)
    await pool.end()
  })

  it('ends the wait for a client on abort', async () => {
    const pool = new Pool({ max: 1 })
    const client = await pool.connect()
    const ac = new AbortController()
    const query = settle(pool.query({ text: 'SELECT 1', signal: ac.signal }))
    expect(pool.waitingCount).to.equal(1)
    ac.abort()
    const { err } = await query
    expect(err.name).to.equal('AbortError')
    expect(pool.waitingCount).to.equal(0)
    client.release()
    expect(pool.idleCount).to.equal(1)
    const res = await pool.query('SELECT 1 AS num')
    expect(res.rows[0].num).to.equal(1)
    await pool.end()
  })

  it('ends the wait with a callback', (done) => {
    const pool = new Pool({ max: 1 })
    pool.connect((err, client, release) => {
      if (err) return done(err)
      const ac = new AbortController()
      pool.query({ text: 'SELECT 1', signal: ac.signal }, (err) => {
        expect(err.name).to.equal('AbortError')
        release()
        pool.end(done)
      })
      ac.abort()
    })
  })

  it('withdraws a waiter that has a connection timeout, which then never fires', async () => {
    const pool = new Pool({ max: 1, connectionTimeoutMillis: 50 })
    const client = await pool.connect()
    const ac = new AbortController()
    let calls = 0
    const query = new Promise((resolve) => {
      pool.query({ text: 'SELECT 1', signal: ac.signal }, (err) => {
        calls++
        resolve(err)
      })
    })
    ac.abort()
    const err = await query
    expect(err.name).to.equal('AbortError')
    expect(pool.waitingCount).to.equal(0)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(calls).to.equal(1)
    client.release()
    await pool.end()
  })

  it('gives back a client that finishes connecting after the abort', async () => {
    let finishConnect
    const connecting = new Promise((resolve) => {
      finishConnect = resolve
    })
    const pool = new Pool({ max: 1, onConnect: () => connecting })
    const ac = new AbortController()
    const query = settle(pool.query({ text: 'SELECT 1', signal: ac.signal }))
    ac.abort()
    const { err } = await query
    expect(err.name).to.equal('AbortError')
    finishConnect()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(pool.totalCount).to.equal(1)
    expect(pool.idleCount).to.equal(1)
    await pool.end()
  })

  it('removes its abort listener once a client is checked out', async () => {
    const pool = new Pool({ max: 1 })
    const ac = new AbortController()
    const res = await pool.query({ text: 'SELECT 1 AS num', signal: ac.signal })
    expect(res.rows[0].num).to.equal(1)
    expect(getEventListeners(ac.signal, 'abort').length).to.equal(0)
    ac.abort()
    expect(pool.idleCount).to.equal(1)
    const res2 = await pool.query('SELECT 2 AS num')
    expect(res2.rows[0].num).to.equal(2)
    await pool.end()
  })
})
