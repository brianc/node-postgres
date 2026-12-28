import assert from 'assert'
import helper from './helper'
import QueryStream from '../src'

helper('passing options', function (client) {
  it('passes row mode array', function (done) {
    const stream = new QueryStream('SELECT * FROM generate_series(0, 10) num', [], { rowMode: 'array' })
    const query = client.query(stream)
    const result = []
    query.on('data', (datum) => {
      result.push(datum)
    })
    query.on('end', () => {
      const expected = new Array(11).fill(0).map((_, i) => [i])
      assert.deepEqual(result, expected)
      done()
    })
  })

  it('exposes fields by position while streaming array rows', async () => {
    const sql = 'SELECT i AS value, i::text AS value FROM generate_series(1, 2) AS s(i)'
    const stream = new QueryStream(sql, [], { rowMode: 'array', batchSize: 1 })
    const rows = []
    for await (const row of client.query(stream)) {
      assert.deepStrictEqual(
        stream.fields.map((field) => [field.name, field.dataTypeID]),
        [
          ['value', 23],
          ['value', 25],
        ]
      )
      rows.push(row)
    }
    assert.deepStrictEqual(rows, [
      [1, '1'],
      [2, '2'],
    ])
  })

  it('retains fields after a stream ends without emitting rows', async () => {
    const stream = new QueryStream('SELECT 1 AS id WHERE false')
    assert.deepStrictEqual(stream.fields, [])
    for await (const _ of client.query(stream)) {
      assert.fail('expected an empty result')
    }
    assert.deepStrictEqual(
      stream.fields.map((field) => field.name),
      ['id']
    )
  })

  it('passes custom types', function (done) {
    const types = {
      getTypeParser: () => (string) => string,
    }
    const stream = new QueryStream('SELECT * FROM generate_series(0, 10) num', [], { types })
    const query = client.query(stream)
    const result = []
    query.on('data', (datum) => {
      result.push(datum)
    })
    query.on('end', () => {
      const expected = new Array(11).fill(0).map((_, i) => ({
        num: i.toString(),
      }))
      assert.deepEqual(result, expected)
      done()
    })
  })
})
