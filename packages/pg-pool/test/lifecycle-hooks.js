const describe = require('mocha').describe
const it = require('mocha').it
const expect = require('expect.js')

const Pool = require('..')

describe('lifecycle hooks', () => {
  it('are called on connect', async () => {
    const pool = new Pool({
      onConnect: (client) => {
        client.HOOK_CONNECT_COUNT = (client.HOOK_CONNECT_COUNT || 0) + 1
      },
    })
    const client = await pool.connect()
    expect(client.HOOK_CONNECT_COUNT).to.equal(1)
    client.release()
    const client2 = await pool.connect()
    expect(client).to.equal(client2)
    expect(client2.HOOK_CONNECT_COUNT).to.equal(1)
    client.release()
    await pool.end()
  })

  it('are called on connect with an async hook', async () => {
    const pool = new Pool({
      onConnect: async (client) => {
        const res = await client.query('SELECT 1 AS num')
        client.HOOK_CONNECT_RESULT = res.rows[0].num
      },
    })
    const client = await pool.connect()
    expect(client.HOOK_CONNECT_RESULT).to.equal(1)
    const res = await client.query('SELECT 1 AS num')
    expect(res.rows[0].num).to.equal(1)
    client.release()
    const client2 = await pool.connect()
    expect(client).to.equal(client2)
    expect(client2.HOOK_CONNECT_RESULT).to.equal(1)
    client.release()
    await pool.end()
  })

  it('errors out the connect call if the async connect hook rejects', async () => {
    const pool = new Pool({
      onConnect: async (client) => {
        await client.query('SELECT INVALID HERE')
      },
    })
    try {
      await pool.connect()
      throw new Error('Expected connect to throw')
    } catch (err) {
      expect(err.message).to.contain('invalid')
    }
    await pool.end()
  })

  it('does not acquire a client that errored before onConnect resolved', async () => {
    const failure = new Error('connection lost during setup')
    const pool = new Pool({
      onConnect: async (client) => {
        await Promise.resolve()
        client.emit('error', failure)
      },
    })
    const events = []
    pool.on('error', () => events.push('error'))
    pool.on('connect', () => events.push('connect'))
    pool.on('acquire', () => events.push('acquire'))

    const error = await pool.connect().then(
      (client) => client.release(),
      (err) => err
    )
    await pool.end()
    expect(error).to.equal(failure)
    expect(events).to.eql([])
  })

  it('serves the next waiter even if the failed client still has a pending hook', async () => {
    const failure = new Error('connection lost during setup')
    let rejectSetup
    const pool = new Pool({
      max: 1,
      onConnect: (client) => {
        if (rejectSetup) return
        return new Promise((resolve, reject) => {
          rejectSetup = reject
          setImmediate(() => client.emit('error', failure))
        })
      },
    })

    const errors = []
    pool.connect((err) => errors.push(err))
    const result = await pool.query('SELECT 1 AS num')
    expect(result.rows[0].num).to.equal(1)
    expect(pool.waitingCount).to.equal(0)

    rejectSetup(new Error('late hook rejection'))
    await new Promise((resolve) => setImmediate(resolve))
    await pool.end()
    expect(errors).to.have.length(1)
    expect(errors[0]).to.equal(failure)
  })

  it('calls onConnect when using pool.query', async () => {
    const pool = new Pool({
      onConnect: async (client) => {
        const res = await client.query('SELECT 1 AS num')
        client.HOOK_CONNECT_RESULT = res.rows[0].num
      },
    })
    const res = await pool.query('SELECT $1::text AS name', ['brianc'])
    expect(res.rows[0].name).to.equal('brianc')
    const client = await pool.connect()
    expect(client.HOOK_CONNECT_RESULT).to.equal(1)
    client.release()
    await pool.end()
  })

  it('recovers after a hook error', async () => {
    let shouldError = true
    const pool = new Pool({
      onConnect: () => {
        if (shouldError) {
          throw new Error('connect hook error')
        }
      },
    })
    try {
      await pool.connect()
      throw new Error('Expected connect to throw')
    } catch (err) {
      expect(err.message).to.equal('connect hook error')
    }
    shouldError = false
    const client = await pool.connect()
    const res = await client.query('SELECT 1 AS num')
    expect(res.rows[0].num).to.equal(1)
    client.release()
    await pool.end()
  })

  it('calls onConnect for each new client', async () => {
    let connectCount = 0
    const pool = new Pool({
      max: 2,
      onConnect: async (client) => {
        connectCount++
        await client.query('SELECT 1')
      },
    })
    const client1 = await pool.connect()
    const client2 = await pool.connect()
    expect(connectCount).to.equal(2)
    expect(client1).to.not.equal(client2)
    client1.release()
    client2.release()
    await pool.end()
  })

  it('cleans up clients after repeated hook failures', async () => {
    let errorCount = 0
    const pool = new Pool({
      max: 2,
      onConnect: () => {
        if (errorCount < 10) {
          errorCount++
          throw new Error('connect hook error')
        }
      },
    })
    for (let i = 0; i < 10; i++) {
      let threw = false
      try {
        await pool.connect()
      } catch (err) {
        threw = true
        expect(err.message).to.equal('connect hook error')
      }
      expect(threw).to.equal(true)
    }
    expect(errorCount).to.equal(10)
    expect(pool.totalCount).to.equal(0)
    expect(pool.idleCount).to.equal(0)
    const client1 = await pool.connect()
    const res1 = await client1.query('SELECT 1 AS num')
    expect(res1.rows[0].num).to.equal(1)
    const client2 = await pool.connect()
    const res2 = await client2.query('SELECT 2 AS num')
    expect(res2.rows[0].num).to.equal(2)
    expect(pool.totalCount).to.equal(2)
    client1.release()
    client2.release()
    await pool.end()
  })

  it('errors out the connect call if the connect hook throws', async () => {
    const pool = new Pool({
      onConnect: () => {
        throw new Error('connect hook error')
      },
    })
    try {
      await pool.connect()
      throw new Error('Expected connect to throw')
    } catch (err) {
      expect(err.message).to.equal('connect hook error')
    }
    await pool.end()
  })
})
