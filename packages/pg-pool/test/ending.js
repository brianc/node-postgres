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

  it('pool.end() - drains a query queued behind an idle client', async () => {
    const pool = new Pool({ Client: FakeClient })
    await pool.query('SELECT NOW()')
    const events = []
    const queued = new Promise((resolve, reject) => {
      pool.query('SELECT NOW()', (err, res) => {
        if (err) {
          return reject(err)
        }
        events.push('query')
        resolve(res)
      })
    })
    await pool.end()
    events.push('end')
    const res = await queued
    expect(res.rows[0].name).to.equal('fake')
    expect(events).to.eql(['query', 'end'])
  })

  it('pool.end() - drains a query queued behind a checked-out client', async () => {
    const pool = new Pool({ Client: FakeClient, max: 1 })
    const client = await pool.connect()
    const queued = pool.query('SELECT NOW()')
    const ended = pool.end()
    client.release()
    const res = await queued
    expect(res.rows[0].name).to.equal('fake')
    await ended
  })

  it('pool.end() - rejects a queued query when no client remains to serve it', async () => {
    const pool = new Pool({ Client: FakeClient, max: 1 })
    const client = await pool.connect()
    const queued = pool.query('SELECT NOW()')
    const ended = pool.end()
    client.release(new Error('client is broken'))
    let caught
    try {
      await queued
    } catch (err) {
      caught = err
    }
    expect(caught).to.be.an(Error)
    expect(caught.message).to.equal('Cannot use a pool after calling end on the pool')
    await ended
  })
})

class FakeClient extends EventEmitter {
  constructor() {
    super()
    this._queryable = true
  }

  connect(cb) {
    process.nextTick(() => cb())
  }

  query(text, values, cb) {
    process.nextTick(() => cb(undefined, { rows: [{ name: 'fake' }] }))
  }

  end(cb) {
    process.nextTick(() => cb && cb())
  }
}
