import assert from 'assert'
import { describe, it } from 'node:test'
import { CloudflareSocket } from 'pg-cloudflare'

describe('pg-cloudflare', () => {
  it('should export CloudflareSocket constructor', () => {
    assert.ok(new CloudflareSocket())
  })

  it('should safely end after the underlying socket has closed', async () => {
    const socket = new CloudflareSocket()
    const underlyingSocket = { closed: Promise.resolve() }
    socket._cfSocket = underlyingSocket
    socket._addClosedHandler()

    await underlyingSocket.closed
    assert.equal(socket._cfSocket, null)

    assert.doesNotThrow(() => socket.end())
  })

  it('should call the write(data, callback) callback exactly once', async () => {
    const socket = new CloudflareSocket()
    socket._cfWriter = { write: () => Promise.resolve() }

    let resolve
    const promise = new Promise((resolvePromise) => {
      resolve = resolvePromise
    })
    let called = false
    socket.write(Buffer.from('x'), (error) => {
      assert.ifError(error)
      assert(!called)
      called = true
      resolve()
    })

    await promise
  })

  it('should emit close when ending a socket whose closed promise never settles', async () => {
    const socket = new CloudflareSocket()
    socket._cfSocket = {
      closed: new Promise(() => {}),
      close: async () => {},
    }
    socket._addClosedHandler()

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('close event was not emitted')), 100)
      socket.once('close', () => {
        clearTimeout(timer)
        resolve()
      })
      socket.end()
    })
  })

  it('should emit an Error then close when the closed promise rejects with undefined', async () => {
    const socket = new CloudflareSocket()
    socket._cfSocket = { closed: Promise.reject(undefined) }
    const events = []
    socket.on('error', (error) => events.push(error))
    socket.on('close', () => events.push('close'))
    socket._addClosedHandler()

    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(events.length, 2)
    assert.ok(events[0] instanceof Error)
    assert.equal(events[1], 'close')
  })

  it('should keep the original error when the closed promise rejects with one', async () => {
    const socket = new CloudflareSocket()
    const cause = new Error('connection lost')
    socket._cfSocket = { closed: Promise.reject(cause) }
    const events = []
    socket.on('error', (error) => events.push(error))
    socket.on('close', () => events.push('close'))
    socket._addClosedHandler()

    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(events, [cause, 'close'])
  })

  it('should emit only close when the closed promise rejects after end()', async () => {
    const socket = new CloudflareSocket()
    let rejectClosed
    socket._cfSocket = {
      closed: new Promise((_, reject) => (rejectClosed = reject)),
      close: () => new Promise(() => {}),
    }
    const events = []
    socket.on('error', (error) => events.push(error))
    socket.on('close', () => events.push('close'))
    socket._addClosedHandler()

    socket.end()
    rejectClosed(undefined)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(events, ['close'])
  })
})
