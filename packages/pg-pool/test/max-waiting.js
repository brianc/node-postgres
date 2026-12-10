const assert = require('node:assert/strict')
const { describe, it } = require('mocha')
const Pool = require('../')

describe('maxWaiting', () => {
  it('rejects excess checkouts and serves admitted waiters in FIFO order', async () => {
    const pool = new Pool({ max: 1, maxWaiting: 2, connectionTimeoutMillis: 1000 })
    const client = await pool.connect()
    const order = []
    const waiters = [1, 2].map(async (position) => {
      const next = await pool.connect()
      order.push(position)
      next.release()
    })

    await assert.rejects(pool.query('SELECT 1'), { code: 'POOL_QUEUE_FULL' })
    assert.equal(pool.waitingCount, 2)
    client.release()
    await Promise.all(waiters)
    assert.deepEqual(order, [1, 2])
    await pool.end()
  })

  it('allows checkouts for idle clients and new connections when waiting is disabled', async () => {
    const pool = new Pool({ max: 2, maxWaiting: 0 })
    const idle = await pool.connect()
    idle.release()

    const clients = Promise.all([pool.connect(), pool.connect()])
    let callbackCalled = false
    const rejected = new Promise((resolve) => {
      pool.connect((error, client, release) => {
        callbackCalled = true
        resolve({ error, client, release })
      })
    })
    assert.equal(callbackCalled, false)
    const { error, client, release } = await rejected
    assert.equal(error.code, 'POOL_QUEUE_FULL')
    assert.equal(client, undefined)
    assert.equal(typeof release, 'function')
    release()
    const [first, second] = await clients
    assert.equal(first, idle)
    first.release()
    second.release()
    await pool.end()
  })

  it('requires a non-negative integer when configured', () => {
    assert.throws(() => new Pool({ maxWaiting: -1 }), RangeError)
    assert.throws(() => new Pool({ maxWaiting: 1.5 }), RangeError)
  })
})
