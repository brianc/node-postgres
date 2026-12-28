const assert = require('assert')
const Cursor = require('../')
const pg = require('pg')

const text = 'SELECT generate_series as num FROM generate_series(0, 5)'

describe('cursor using promises', function () {
  beforeEach(function (done) {
    const client = (this.client = new pg.Client())
    client.connect(done)

    this.pgCursor = function (text, values) {
      return client.query(new Cursor(text, values || []))
    }
  })

  afterEach(function () {
    this.client.end()
  })

  it('resolve with result', async function () {
    const cursor = this.pgCursor(text)
    const res = await cursor.read(6)
    assert.strictEqual(res.length, 6)
  })

  it('keeps duplicate fields in column order across array-mode reads', async function () {
    const sql = 'SELECT i AS value, i::text AS value FROM generate_series(1, 2) AS s(i)'
    const cursor = this.client.query(new Cursor(sql, [], { rowMode: 'array' }))
    assert.deepStrictEqual(await cursor.read(1), [[1, '1']])
    const fields = cursor.fields
    assert.deepStrictEqual(
      fields.map((field) => [field.name, field.dataTypeID]),
      [
        ['value', 23],
        ['value', 25],
      ]
    )
    assert.deepStrictEqual(await cursor.read(2), [[2, '2']])
    assert.strictEqual(cursor.fields, fields)
  })

  it('exposes fields after an empty result and subsequent reads', async function () {
    const cursor = new Cursor('SELECT 1 AS id WHERE false')
    assert.deepStrictEqual(cursor.fields, [])
    this.client.query(cursor)
    assert.deepStrictEqual(await cursor.read(1), [])
    assert.deepStrictEqual(await cursor.read(1), [])
    assert.deepStrictEqual(
      cursor.fields.map((field) => field.name),
      ['id']
    )
  })

  it('reject with error', function (done) {
    const cursor = this.pgCursor('select asdfasdf')
    cursor.read(1).catch((err) => {
      assert(err)
      done()
    })
  })

  it('read multiple times', async function () {
    const cursor = this.pgCursor(text)
    let res

    res = await cursor.read(2)
    assert.strictEqual(res.length, 2)

    res = await cursor.read(3)
    assert.strictEqual(res.length, 3)

    res = await cursor.read(1)
    assert.strictEqual(res.length, 1)

    res = await cursor.read(1)
    assert.strictEqual(res.length, 0)
  })
})
