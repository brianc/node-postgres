'use strict'
const co = require('co')
const expect = require('expect.js')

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

  it('finishes queries waiting for a client when the pool ends', async () => {
    const pool = new Pool({ max: 1 })
    const client = await pool.connect()
    const queries = [1, 2, 3].map((n) => pool.query('SELECT $1::int AS n', [n]))
    const ended = pool.end()
    client.release()

    const results = await Promise.all(queries)
    await ended

    expect(results.map((x) => x.rows[0].n)).to.eql([1, 2, 3])
    expect(pool.totalCount).to.equal(0)
    expect(pool.ended).to.equal(true)
  })

  it('fails a request waiting for a client instead of connecting a new one when the pool ends', async () => {
    const pool = new Pool({ max: 1 })
    let connects = 0
    pool.on('connect', () => connects++)
    const client = await pool.connect()
    const waiting = pool.connect()
    const ended = pool.end()
    client.release(new Error('broken'))

    let error
    try {
      await waiting
    } catch (err) {
      error = err
    }
    await ended

    expect(error && error.message).to.equal('Cannot use a pool after calling end on the pool')
    expect(connects).to.equal(1)
    expect(pool.ended).to.equal(true)
  })

  it('gives a request waiting for a client one that comes back after another was removed', async () => {
    const pool = new Pool({ max: 2 })
    let connects = 0
    pool.on('connect', () => connects++)
    const first = await pool.connect()
    const second = await pool.connect()
    const waiting = pool.query('SELECT 1 AS n')
    const ended = pool.end()
    first.release(new Error('broken'))
    second.release()

    const result = await waiting
    await ended

    expect(result.rows[0].n).to.equal(1)
    expect(connects).to.equal(2)
    expect(pool.totalCount).to.equal(0)
    expect(pool.ended).to.equal(true)
  })

  it('pool.end() - finish pending queries', async () => {
    const pool = new Pool({ max: 20 })
    let completed = 0
    for (let x = 1; x <= 20; x++) {
      pool.query('SELECT $1::text as name', ['brianc']).then(() => completed++)
    }
    await pool.end()
    expect(completed).to.equal(20)
  })
})
