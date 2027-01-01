'use strict'
const helper = require('./test-helper')
const { Client } = helper
const Connection = require('../../../lib/connection')
const assert = require('assert')
const suite = new helper.Suite()
const test = suite.test.bind(suite)

test('drain', function () {
  const con = new Connection({ stream: 'NO' })
  const client = new Client({ connection: con })
  con.connect = function () {
    con.emit('connect')
  }
  con.query = function () {}
  client.connect()

  let raisedDrain = false
  client.on('drain', function () {
    raisedDrain = true
  })

  client.query('hello')
  client.query('sup')
  client.query('boom')
  assert.equal(raisedDrain, false)
  con.emit('readyForQuery')

  assert.equal(raisedDrain, false)
  con.emit('readyForQuery')
  con.emit('readyForQuery')
  assert.equal(raisedDrain, false)
  con.emit('readyForQuery')

  process.nextTick(function () {
    assert.ok(raisedDrain)
  })
})

test('rejects query text containing a null byte without sending it', async function () {
  const client = helper.client()
  const con = client.connection

  const rejection = assert.rejects(client.query('select 1\0select 2'), /Query text must not contain null bytes/)
  // a query queued behind the rejected one should still be sent
  client.query('select 1')
  con.emit('readyForQuery')
  await rejection
  assert.deepEqual(con.queries, ['select 1'])
})

test('rejects query name containing a null byte without sending it', async function () {
  const client = helper.client()
  const con = client.connection

  const rejection = assert.rejects(
    client.query({ name: 'statement\0name', text: 'select 1' }),
    /Query name must not contain null bytes/
  )
  con.emit('readyForQuery')
  await rejection
  await assert.rejects(client.query({ name: 'statement\0name' }), /Query name must not contain null bytes/)
  assert.empty(con.queries)
  assert.empty(con.parseMessages)
})
