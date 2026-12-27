'use strict'

const assert = require('assert')
const dns = require('dns')
const Suite = require('../../suite')
const ConnectionParameters = require('../../../lib/connection-parameters')

const suite = new Suite()

const withEncodingEnvironment = function (value, action) {
  const previous = process.env.PGCLIENT_ENCODING
  if (value === undefined) {
    delete process.env.PGCLIENT_ENCODING
  } else {
    process.env.PGCLIENT_ENCODING = value
  }
  const restore = () => {
    if (previous === undefined) {
      delete process.env.PGCLIENT_ENCODING
    } else {
      process.env.PGCLIENT_ENCODING = previous
    }
  }
  try {
    return Promise.resolve(action()).finally(restore)
  } catch (error) {
    restore()
    throw error
  }
}

const serialize = function (config) {
  return new Promise((resolve, reject) => {
    new ConnectionParameters(config).getLibpqConnectionString((error, connectionString) => {
      if (error) return reject(error)
      resolve(connectionString)
    })
  })
}

const assertUnixEncoding = function (config, encoding) {
  const lookup = dns.lookup
  dns.lookup = () => {
    throw new Error('Unix socket connection strings must not require DNS')
  }
  return serialize(config)
    .then((connectionString) => {
      assert.ok(connectionString.includes("client_encoding='" + encoding + "'"), connectionString)
      assert.strictEqual((connectionString.match(/(?:^| )client_encoding=/g) || []).length, 1)
      assert.ok(!connectionString.includes('hostaddr='), connectionString)
      return connectionString
    })
    .finally(() => {
      dns.lookup = lookup
    })
}

const unixCases = [
  ['config', { host: '/tmp/', client_encoding: 'LATIN1' }, 'LATIN1'],
  ['socket URI', 'socket://scout@/tmp/?db=scout&encoding=UTF8', 'UTF8'],
  ['URI query', 'postgres://scout@/scout?host=/tmp/&client_encoding=LATIN1', 'LATIN1'],
  ['encoded socket host', 'postgres://scout@%2Ftmp/scout?client_encoding=UTF8', 'UTF8'],
]

for (const [name, config, encoding] of unixCases) {
  suite.test('libpq Unix socket encoding from ' + name, function () {
    return withEncodingEnvironment(undefined, () => assertUnixEncoding(config, encoding))
  })
}

suite.test('libpq Unix socket encoding from environment', function () {
  return withEncodingEnvironment('LATIN1', () => assertUnixEncoding({ host: '/tmp/' }, 'LATIN1'))
})

suite.test('libpq Unix socket config encoding overrides environment', function () {
  return withEncodingEnvironment('LATIN1', () => assertUnixEncoding({ host: '/tmp/', client_encoding: 'UTF8' }, 'UTF8'))
})

suite.test('libpq Unix socket encoding preserves database escaping', function () {
  return withEncodingEnvironment(undefined, () =>
    assertUnixEncoding({ host: '/tmp/', database: "quoted'\\database", client_encoding: 'UTF8' }, 'UTF8').then(
      (connectionString) => assert.ok(connectionString.includes("dbname='quoted\\'\\\\database'"), connectionString)
    )
  )
})

suite.test('libpq Unix socket leaves unspecified encoding absent', function () {
  return withEncodingEnvironment(undefined, () => {
    const lookup = dns.lookup
    dns.lookup = () => {
      throw new Error('Unix socket connection strings must not require DNS')
    }
    return serialize({ host: '/tmp/', client_encoding: '' })
      .then((connectionString) => {
        assert.ok(!connectionString.includes('client_encoding='), connectionString)
        assert.ok(!connectionString.includes('hostaddr='), connectionString)
      })
      .finally(() => {
        dns.lookup = lookup
      })
  })
})

for (const encoding of ['UTF8', '']) {
  suite.test('libpq TCP preserves ' + (encoding ? 'configured' : 'unspecified') + ' encoding and DNS', function () {
    return withEncodingEnvironment(undefined, () => {
      const lookup = dns.lookup
      let calls = 0
      dns.lookup = (host, callback) => {
        assert.strictEqual(host, 'localhost')
        calls++
        callback(null, '127.0.0.1')
      }
      return serialize({ host: 'localhost', client_encoding: encoding })
        .then((connectionString) => {
          assert.strictEqual(calls, 1)
          assert.ok(connectionString.includes("hostaddr='127.0.0.1'"), connectionString)
          assert.strictEqual(connectionString.includes('client_encoding='), !!encoding)
          if (encoding) assert.ok(connectionString.includes("client_encoding='UTF8'"), connectionString)
        })
        .finally(() => {
          dns.lookup = lookup
        })
    })
  })
}
