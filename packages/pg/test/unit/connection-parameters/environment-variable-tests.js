'use strict'
const Suite = require('../../suite')

const assert = require('assert')
const ConnectionParameters = require('../../../lib/connection-parameters')
const defaults = require('../../../lib').defaults

// clear process.env
const realEnv = {}
for (const key in process.env) {
  realEnv[key] = process.env[key]
  delete process.env[key]
}

const suite = new Suite('ConnectionParameters')

const clearEnv = () => {
  // clear process.env
  for (const key in process.env) {
    delete process.env[key]
  }
}

suite.test('ConnectionParameters initialized from environment variables', function () {
  clearEnv()
  process.env['PGHOST'] = 'local'
  process.env['PGUSER'] = 'bmc2'
  process.env['PGPORT'] = 7890
  process.env['PGDATABASE'] = 'allyerbase'
  process.env['PGPASSWORD'] = 'open'

  const subject = new ConnectionParameters()
  assert.equal(subject.host, 'local', 'env host')
  assert.equal(subject.user, 'bmc2', 'env user')
  assert.equal(subject.port, 7890, 'env port')
  assert.equal(subject.database, 'allyerbase', 'env database')
  assert.equal(subject.password, 'open', 'env password')
})

suite.test('ConnectionParameters initialized from mix', function () {
  clearEnv()
  process.env['PGHOST'] = 'local'
  process.env['PGUSER'] = 'bmc2'
  process.env['PGPORT'] = 7890
  process.env['PGDATABASE'] = 'allyerbase'
  process.env['PGPASSWORD'] = 'open'
  delete process.env['PGPASSWORD']
  delete process.env['PGDATABASE']
  const subject = new ConnectionParameters({
    user: 'testing',
    database: 'zugzug',
  })
  assert.equal(subject.host, 'local', 'env host')
  assert.equal(subject.user, 'testing', 'config user')
  assert.equal(subject.port, 7890, 'env port')
  assert.equal(subject.database, 'zugzug', 'config database')
  assert.equal(subject.password, defaults.password, 'defaults password')
})

suite.test('connection string parsing', function () {
  clearEnv()
  const string = 'postgres://brian:pw@boom:381/lala'
  const subject = new ConnectionParameters(string)
  assert.equal(subject.host, 'boom', 'string host')
  assert.equal(subject.user, 'brian', 'string user')
  assert.equal(subject.password, 'pw', 'string password')
  assert.equal(subject.port, 381, 'string port')
  assert.equal(subject.database, 'lala', 'string database')
})

suite.test('connection string parsing - ssl', function () {
  // clear process.env
  clearEnv()

  let string = 'postgres://brian:pw@boom:381/lala?ssl=true'
  let subject = new ConnectionParameters(string)
  assert.equal(subject.ssl, true, 'ssl')

  string = 'postgres://brian:pw@boom:381/lala?ssl=1'
  subject = new ConnectionParameters(string)
  assert.equal(subject.ssl, true, 'ssl')

  string = 'postgres://brian:pw@boom:381/lala?other&ssl=true'
  subject = new ConnectionParameters(string)
  assert.equal(subject.ssl, true, 'ssl')

  string = 'postgres://brian:pw@boom:381/lala?ssl=0'
  subject = new ConnectionParameters(string)
  assert.equal(!!subject.ssl, false, 'ssl')

  string = 'postgres://brian:pw@boom:381/lala'
  subject = new ConnectionParameters(string)
  assert.equal(!!subject.ssl, false, 'ssl')

  string = 'postgres://brian:pw@boom:381/lala?ssl=no-verify'
  subject = new ConnectionParameters(string)
  assert.deepStrictEqual(subject.ssl, { rejectUnauthorized: false }, 'ssl')
})

suite.test('ssl is false by default', function () {
  clearEnv()
  const subject = new ConnectionParameters()
  assert.equal(subject.ssl, false)
})

const testVal = function (mode, expected) {
  suite.test('ssl is ' + expected + ' when $PGSSLMODE=' + mode, function () {
    clearEnv()
    process.env.PGSSLMODE = mode
    const subject = new ConnectionParameters()
    assert.deepStrictEqual(subject.ssl, expected)
  })
}

testVal('', false)
testVal('disable', false)
testVal('allow', false)
testVal('prefer', true)
testVal('require', true)
testVal('verify-ca', true)
testVal('verify-full', true)
testVal('no-verify', { rejectUnauthorized: false })

suite.test('ConnectionParameters reads the remaining PG* environment variables', function () {
  clearEnv()
  process.env.PGBINARY = 'true'
  process.env.PGOPTIONS = '-c geqo=off'
  process.env.PGCLIENT_ENCODING = 'LATIN1'
  process.env.PGREPLICATION = 'database'
  process.env.PGAPPNAME = 'env-app'

  const subject = new ConnectionParameters()
  assert.equal(subject.binary, 'true', 'env binary')
  assert.equal(subject.options, '-c geqo=off', 'env options')
  assert.equal(subject.client_encoding, 'LATIN1', 'env client_encoding')
  assert.equal(subject.replication, 'database', 'env replication')
  assert.equal(subject.application_name, 'env-app', 'env application_name')
})

suite.test(
  'ConnectionParameters does not read timeouts or fallback_application_name from the environment',
  function () {
    clearEnv()
    process.env.PGSTATEMENT_TIMEOUT = '1000'
    process.env.PGLOCK_TIMEOUT = '1000'
    process.env.PGIDLE_IN_TRANSACTION_SESSION_TIMEOUT = '1000'
    process.env.PGQUERY_TIMEOUT = '1000'
    process.env.PGFALLBACK_APPLICATION_NAME = 'env-fallback'

    const subject = new ConnectionParameters()
    assert.equal(subject.statement_timeout, defaults.statement_timeout)
    assert.equal(subject.lock_timeout, defaults.lock_timeout)
    assert.equal(subject.idle_in_transaction_session_timeout, defaults.idle_in_transaction_session_timeout)
    assert.equal(subject.query_timeout, defaults.query_timeout)
    assert.equal(subject.fallback_application_name, defaults.fallback_application_name)
  }
)

suite.test('connection-parameters reads environment variables only by literal name', function () {
  const source = require('fs').readFileSync(require.resolve('../../../lib/connection-parameters'), 'utf8')
  const code = source.replace(/\/\/.*$/gm, '')
  assert.ok(!/process\.env\s*\[/.test(code), 'no computed process.env[...] access')
})

// restore process.env
for (const key in realEnv) {
  process.env[key] = realEnv[key]
}
