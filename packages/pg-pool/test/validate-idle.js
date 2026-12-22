'use strict'
const co = require('co')
const expect = require('expect.js')

const describe = require('mocha').describe
const it = require('mocha').it

const Pool = require('../')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('validateIdleAfterMillis', () => {
  it(
    'replaces an idle client whose connection died while it was idle',
    co.wrap(function* () {
      const pool = new Pool({ max: 1, validateIdleAfterMillis: 20 })
      const first = yield pool.connect()
      const pid = first.processID
      first.release()
      // the connection goes away without the client noticing, as when a load balancer forgets an idle connection
      first.connection.stream.write = function () {
        this.destroy(new Error('read ECONNRESET'))
        return false
      }
      yield wait(40)
      const res = yield pool.query('SELECT pg_backend_pid() AS pid')
      expect(res.rows[0].pid).to.not.be(pid)
      expect(pool.totalCount).to.be(1)
      yield pool.end()
    })
  )

  it(
    'hands out a healthy idle client after checking it',
    co.wrap(function* () {
      const pool = new Pool({ max: 1, validateIdleAfterMillis: 20 })
      const first = yield pool.connect()
      const pid = first.processID
      first.release()
      yield wait(40)
      const second = yield pool.connect()
      expect(second.processID).to.be(pid)
      second.release()
      yield pool.end()
    })
  )

  it(
    'does not check clients that were idle for less than the threshold',
    co.wrap(function* () {
      const pool = new Pool({ max: 1, validateIdleAfterMillis: 60000 })
      const first = yield pool.connect()
      first.release()
      const queries = []
      const query = first.query
      first.query = function (text) {
        queries.push(text)
        return query.apply(this, arguments)
      }
      const second = yield pool.connect()
      expect(second).to.be(first)
      expect(queries).to.eql([])
      second.release()
      yield pool.end()
    })
  )

  it(
    'without the option, the dead idle client is handed out and the query fails',
    co.wrap(function* () {
      const pool = new Pool({ max: 1 })
      pool.on('error', () => {})
      const first = yield pool.connect()
      first.release()
      first.connection.stream.write = function () {
        this.destroy(new Error('read ECONNRESET'))
        return false
      }
      let err
      try {
        yield pool.query('SELECT 1')
      } catch (e) {
        err = e
      }
      expect(err).to.be.an(Error)
      yield pool.end()
    })
  )
})
