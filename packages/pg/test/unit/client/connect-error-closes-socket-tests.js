'use strict'
const helper = require('./test-helper')
const assert = require('assert')
const net = require('net')
const tls = require('tls')
const fs = require('fs')
const path = require('path')

const suite = new helper.Suite()

// Postgres AuthenticationCleartextPassword frame: 'R' + int32(8) + int32(3)
const AUTH_CLEARTEXT_PASSWORD = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3])

async function startAuthServer() {
  let resolveClosed
  const socketClosed = new Promise((resolve) => {
    resolveClosed = resolve
  })
  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', () => {
      socket.write(AUTH_CLEARTEXT_PASSWORD)
    })
    socket.on('close', () => resolveClosed(true))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port, socketClosed }
}

function waitWithTimeout(promise, ms) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), ms)
    }),
  ])
}

suite.test('destroys socket when async password function rejects during connect (#3869)', async function () {
  const { server, port, socketClosed } = await startAuthServer()
  const client = new helper.Client({
    host: '127.0.0.1',
    port,
    user: 'app',
    password: async () => {
      throw new Error('could not sign a token')
    },
    connectionTimeoutMillis: 60_000,
  })

  try {
    await assert.rejects(client.connect(), /could not sign a token/)
    const closed = await waitWithTimeout(socketClosed, 1000)
    assert.strictEqual(closed, true, 'server socket should close after connect error')
    const ended = await waitWithTimeout(
      client.end().then(() => true),
      1000
    )
    assert.strictEqual(ended, true, 'client.end() should resolve after connect error')
  } finally {
    client.connection.stream.destroy()
    server.close()
  }
})

suite.test('destroys socket when password function resolves to non-string during connect (#3869)', async function () {
  const { server, port, socketClosed } = await startAuthServer()
  const client = new helper.Client({
    host: '127.0.0.1',
    port,
    user: 'app',
    password: async () => 42,
    connectionTimeoutMillis: 60_000,
  })

  try {
    await assert.rejects(client.connect(), /Password must be a string/)
    const closed = await waitWithTimeout(socketClosed, 1000)
    assert.strictEqual(closed, true, 'server socket should close after invalid password type')
  } finally {
    client.connection.stream.destroy()
    server.close()
  }
})

suite.test('client.end() resolves after connect() fails with a TLS alert from the server (#3870)', async function () {
  const tlsDir = path.join(__dirname, '..', '..', 'tls')
  const read = (name) => fs.readFileSync(path.join(tlsDir, name))

  const tlsServer = tls.createServer({
    key: read('test-server.key'),
    cert: read('test-server.crt'),
    ca: read('test-client-ca.crt'),
    requestCert: true,
    rejectUnauthorized: true,
  })
  tlsServer.on('tlsClientError', () => {})

  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', () => {
      socket.write(Buffer.from('S'))
      tlsServer.emit('connection', socket)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  const client = new helper.Client({
    host: '127.0.0.1',
    port: server.address().port,
    ssl: { ca: read('test-server-ca.crt'), servername: 'localhost' },
  })

  try {
    await assert.rejects(client.connect())
    const ended = await waitWithTimeout(
      client.end().then(() => true),
      1000
    )
    assert.strictEqual(ended, true, 'client.end() should resolve after a TLS connect error')
  } finally {
    client.connection.stream.destroy()
    server.close()
  }
})
