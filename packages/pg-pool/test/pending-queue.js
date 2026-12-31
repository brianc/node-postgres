'use strict'
const expect = require('expect.js')
const co = require('co')

const describe = require('mocha').describe
const it = require('mocha').it

const Pool = require('../')

describe('requests waiting for a client', () => {
  it(
    'are served in the order they were made',
    co.wrap(function* () {
      const pool = new Pool({ max: 1 })
      const client = yield pool.connect()
      const served = []
      const waiting = Array.from({ length: 50 }, (_, i) => pool.query('SELECT 1').then(() => served.push(i)))
      expect(pool.waitingCount).to.equal(50)
      client.release()
      yield Promise.all(waiting)
      expect(served).to.eql(Array.from({ length: 50 }, (_, i) => i))
      expect(pool.waitingCount).to.equal(0)
      return yield pool.end()
    })
  )

  it(
    'keep their order when others time out at the start, middle and end of the queue',
    co.wrap(function* () {
      const pool = new Pool({ max: 1 })
      const client = yield pool.connect()
      const served = []
      const timedOut = []
      const request = (i, connectionTimeoutMillis) => {
        pool.options.connectionTimeoutMillis = connectionTimeoutMillis
        return pool.query('SELECT 1').then(
          () => served.push(i),
          (err) => {
            expect(err.message).to.contain('timeout')
            timedOut.push(i)
          }
        )
      }
      const requests = [0, 1, 2, 3, 4, 5, 6].map((i) => request(i, [0, 3, 4, 6].includes(i) ? 20 : 0))
      expect(pool.waitingCount).to.equal(7)

      yield Promise.all([0, 3, 4, 6].map((i) => requests[i]))
      expect(timedOut).to.eql([0, 3, 4, 6])
      expect(pool.waitingCount).to.equal(3)

      // the queue can still be added to after its last request was removed
      requests.push(request(7, 0))
      expect(pool.waitingCount).to.equal(4)

      client.release()
      yield Promise.all(requests)
      expect(served).to.eql([1, 2, 5, 7])
      expect(pool.waitingCount).to.equal(0)
      return yield pool.end()
    })
  )

  it(
    'can be added after all of them timed out',
    co.wrap(function* () {
      const pool = new Pool({ max: 1 })
      const client = yield pool.connect()
      pool.options.connectionTimeoutMillis = 20
      const errors = yield Promise.all([1, 2, 3].map(() => pool.connect().catch((err) => err)))
      errors.forEach((err) => expect(err.message).to.contain('timeout'))
      expect(pool.waitingCount).to.equal(0)

      pool.options.connectionTimeoutMillis = 0
      const waiting = pool.query('SELECT 1 AS num')
      expect(pool.waitingCount).to.equal(1)
      client.release()
      expect((yield waiting).rows).to.eql([{ num: 1 }])
      return yield pool.end()
    })
  )

  it(
    'stay in the queue when a request that already left it times out',
    co.wrap(function* () {
      const pool = new Pool({ max: 1, onConnect: () => new Promise((resolve) => setTimeout(resolve, 100)) })
      const client = yield pool.connect()

      pool.options.connectionTimeoutMillis = 50
      const first = pool.connect().catch((err) => err)
      pool.options.connectionTimeoutMillis = 0
      const second = pool.query('SELECT 1 AS num')
      expect(pool.waitingCount).to.equal(2)

      // replaces the client, and the first request times out while the new one is connecting
      client.release(true)
      expect((yield first).message).to.contain('timeout')
      expect(pool.waitingCount).to.equal(1)
      expect((yield second).rows).to.eql([{ num: 1 }])
      return yield pool.end()
    })
  )
})
