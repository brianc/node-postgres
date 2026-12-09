'use strict'
const helper = require('./test-helper')
const assert = require('assert')
const { Client } = helper

const suite = new helper.Suite('rows-mode query error sync')

if (helper.args.native) {
  return
}

suite.test('subsequent query succeeds after a rows-mode query errors on the backend', (done) => {
  const client = new Client()
  client.connect((err) => {
    if (err) return done(err)
    client
      .query({ text: 'SELECT 1 / 0 AS val', rows: 1 })
      .then(() => {
        client.end(() => done(new Error('expected rows-mode query to reject')))
      })
      .catch((queryErr) => {
        assert.equal(queryErr.code, '22012')
        return client.query('SELECT 1 AS ok').then((res) => {
          assert.deepEqual(res.rows, [{ ok: 1 }])
          client.end(done)
        })
      })
      .catch((unexpectedErr) => {
        client.end(() => done(unexpectedErr))
      })
  })
})

suite.test('subsequent query succeeds after an invalid SQL rows-mode query errors', (done) => {
  const client = new Client()
  client.connect((err) => {
    if (err) return done(err)
    client
      .query({ text: 'SELECT * FROM nonexistent_table_rows_sync_test', rows: 1 })
      .then(() => {
        client.end(() => done(new Error('expected invalid rows-mode query to reject')))
      })
      .catch((queryErr) => {
        assert.equal(queryErr.code, '42P01')
        return client.query('SELECT 2 AS ok').then((res) => {
          assert.deepEqual(res.rows, [{ ok: 2 }])
          client.end(done)
        })
      })
      .catch((unexpectedErr) => {
        client.end(() => done(unexpectedErr))
      })
  })
})
