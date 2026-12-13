'use strict'
const helper = require('./test-helper')
const net = require('net')
const pg = require('../../../lib/index.js')
const assert = require('assert')

const suite = new helper.Suite()

// the server accepts the connection and then closes it cleanly (FIN, no RST)
const closingServer = () =>
  new Promise((resolve) => {
    const server = net.createServer((socket) => socket.end())
    server.listen(0, () => resolve(server))
  })

suite.test('unexpected termination during connect has a code', async () => {
  const server = await closingServer()
  const client = new pg.Client({ host: 'localhost', port: server.address().port })
  try {
    await client.connect()
    assert.fail('connect should fail')
  } catch (err) {
    assert.equal(err.message, 'Connection terminated unexpectedly')
    assert.equal(err.code, 'CONNECTION_TERMINATED_UNEXPECTEDLY')
  } finally {
    server.close()
  }
})
