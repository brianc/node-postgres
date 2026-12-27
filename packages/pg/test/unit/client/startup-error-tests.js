'use strict'
const helper = require('./test-helper')
const assert = require('assert')
const { Duplex } = require('stream')
const suite = new helper.Suite()

for (const mode of ['disable', 'postgres', 'direct']) {
  for (const useCallback of [false, true]) {
    suite.test(`startup validation failure with ssl=${mode}, callback=${useCallback}`, async function () {
      const packets = []
      const stream = new Duplex({
        read() {},
        write(packet, encoding, callback) {
          packets.push(packet)
          callback()
        },
      })
      stream.connect = function () {}
      stream.setNoDelay = function () {}
      const client = new helper.Client({
        stream,
        ssl: mode !== 'disable',
        sslnegotiation: mode === 'direct' ? 'direct' : 'postgres',
        application_name: 'demo\0search_path\0public',
        connectionTimeoutMillis: 1000,
      })
      let callbackCount = 0
      let clientErrors = 0
      client.on('error', () => clientErrors++)
      const ended = new Promise((resolve) => client.once('end', resolve))
      const connected = useCallback
        ? new Promise((resolve, reject) => {
            client.connect((err) => {
              callbackCount++
              if (err) {
                reject(err)
              } else {
                resolve()
              }
            })
          })
        : client.connect()
      const rejected = assert.rejects(connected, /Startup parameter values must not contain null bytes/)

      client.connection.emit('connect')
      if (mode !== 'disable') {
        client.connection.emit('sslconnect')
      }

      await rejected
      await ended
      assert.equal(stream.destroyed, true)
      assert.equal(client._connected, false)
      assert.equal(client._connectionError, true)
      assert.equal(clientErrors, 0)
      assert.equal(callbackCount, useCallback ? 1 : 0)
      assert.equal(packets.length, mode === 'postgres' ? 1 : 0)
    })
  }
}
