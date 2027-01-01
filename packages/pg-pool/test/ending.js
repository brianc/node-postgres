'use strict'
const co = require('co')
const expect = require('expect.js')
const EventEmitter = require('events').EventEmitter

const describe = require('mocha').describe
const it = require('mocha').it

const Pool = require('../')

describe('pool ending', () => {
  it('ends without being used', (done) => {
    const pool = new Pool()
    pool.end(done)
  })

  it('ends with a promise', () => {
    return new Pool().end()
  })

  it(
    'ends with clients',
    co.wrap(function* () {
      const pool = new Pool()
      const res = yield pool.query('SELECT $1::text as name', ['brianc'])
      expect(res.rows[0].name).to.equal('brianc')
      return pool.end()
    })
  )

  it(
    'allows client to finish',
    co.wrap(function* () {
      const pool = new Pool()
      const query = pool.query('SELECT $1::text as name', ['brianc'])
      yield pool.end()
      const res = yield query
      expect(res.rows[0].name).to.equal('brianc')
    })
  )

  it('pool.end() - finish pending queries', async () => {
    const pool = new Pool({ max: 20 })
    let completed = 0
    for (let x = 1; x <= 20; x++) {
      pool.query('SELECT $1::text as name', ['brianc']).then(() => completed++)
    }
    await pool.end()
    expect(completed).to.equal(20)
  })

  it('waits for idle clients to finish ending', async () => {
    let endedClients = 0
    const order = []
    const pool = new Pool({
      max: 2,
      Client: mockClientClass((cb) => {
        setTimeout(() => {
          endedClients++
          cb()
        }, 25)
      }),
    })
    pool.on('remove', () => order.push('remove'))
    const client1 = await pool.connect()
    const client2 = await pool.connect()
    client1.release()
    client2.release()

    let poolEnded = false
    const ending = pool.end().then(() => {
      poolEnded = true
      order.push('pool end')
    })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(poolEnded).to.equal(false)
    expect(endedClients).to.equal(0)

    await ending
    expect(endedClients).to.equal(2)
    expect(order).to.eql(['remove', 'remove', 'pool end'])
  })

  it('waits for a client already being removed when end is called', async () => {
    let endedClients = 0
    const pool = new Pool({
      Client: mockClientClass((cb) => {
        setTimeout(() => {
          endedClients++
          cb()
        }, 25)
      }),
    })
    const client = await pool.connect()
    // Releasing with an error removes the client; its end() is still
    // in flight when pool.end() is called.
    client.release(new Error('problem'))
    await pool.end()
    expect(endedClients).to.equal(1)
  })

  it('ends idle clients whose end settles synchronously exactly once', async () => {
    let endedClients = 0
    let removedClients = 0
    const pool = new Pool({
      max: 2,
      Client: mockClientClass((cb) => {
        endedClients++
        cb()
      }),
    })
    pool.on('remove', () => removedClients++)
    const client1 = await pool.connect()
    const client2 = await pool.connect()
    client1.release()
    client2.release()
    await pool.end()
    expect(endedClients).to.equal(2)
    expect(removedClients).to.equal(2)
  })
})

function mockClientClass(end) {
  return class MockClient extends EventEmitter {
    constructor() {
      super()
      this._queryable = true
    }

    connect(cb) {
      process.nextTick(() => cb())
    }

    end(cb) {
      end(cb)
    }
  }
}
