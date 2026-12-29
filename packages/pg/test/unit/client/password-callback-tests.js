const helper = require('./test-helper')
const assert = require('assert')
const suite = new helper.Suite()
const pgpass = require('pgpass')

class Wait {
  constructor() {
    this.promise = new Promise((resolve) => {
      this.resolve = resolve
    })
  }

  until() {
    return this.promise
  }

  done(time) {
    if (time) {
      setTimeout(this.resolve.bind(this), time)
    } else {
      this.resolve()
    }
  }
}

suite.test('password callback is called with conenction params', async function () {
  const wait = new Wait()
  const client = helper.client({
    user: 'foo',
    database: 'bar',
    host: 'baz',
    password: async (params) => {
      assert.equal(params.user, 'foo')
      assert.equal(params.database, 'bar')
      assert.equal(params.host, 'baz')
      wait.done(10)
      return 'password'
    },
  })
  client.connection.emit('authenticationCleartextPassword')
  await wait.until()
  assert.equal(client.user, 'foo')
  assert.equal(client.database, 'bar')
  assert.equal(client.host, 'baz')
  assert.equal(client.connectionParameters.password, 'password')
})

suite.test('cleartext password auth does not crash with null password using pg-pass', async function () {
  process.env.PGPASSFILE = `${__dirname}/pgpass.file`
  // set this to undefined so pgpass will use the file
  delete process.env.PGPASSWORD
  const wait = new Wait()
  const client = helper.client({
    host: 'foo',
    port: 5432,
    database: 'bar',
    user: 'baz',
    password: (params) => {
      return new Promise((resolve) => {
        pgpass(params, (pass) => {
          wait.done(10)
          resolve(pass)
        })
      })
    },
  })
  client.connection.emit('authenticationCleartextPassword')
  await wait.until()
  assert.equal(client.password, 'quz')
})

suite.test('connect preserves a database error from a password query', async function () {
  const error = new helper.pg.DatabaseError('password query failed', 0, 'error')
  const stack = error.stack
  const client = new helper.Client({
    stream: new helper.MemoryStream(),
    password: async () => {
      throw error
    },
  })
  const connected = client.connect()
  client.connection.emit('authenticationCleartextPassword')
  await assert.rejects(connected, (err) => err === error && err.stack === stack)
})
