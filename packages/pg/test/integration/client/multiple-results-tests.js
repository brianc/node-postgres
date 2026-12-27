'use strict'
const assert = require('assert')
const co = require('co')

const helper = require('./test-helper')

const suite = new helper.Suite('multiple result sets')

suite.test(
  'two select results work',
  co.wrap(function* () {
    const client = new helper.Client()
    yield client.connect()

    const results = yield client.query(`SELECT 'foo'::text as name; SELECT 'bar'::text as baz`)
    assert(Array.isArray(results))

    assert.equal(results[0].fields[0].name, 'name')
    assert.deepEqual(results[0].rows, [{ name: 'foo' }])

    assert.equal(results[1].fields[0].name, 'baz')
    assert.deepEqual(results[1].rows, [{ baz: 'bar' }])

    return client.end()
  })
)

suite.test(
  'throws if queryMode set to "extended"',
  co.wrap(function* () {
    const client = new helper.Client()
    yield client.connect()

    // TODO should be text or sql?
    try {
      yield client.query({
        text: `SELECT 'foo'::text as name; SELECT 'bar'::text as baz`,
        queryMode: 'extended',
      })
      assert.fail('Should have thrown')
    } catch (err) {
      if (err instanceof assert.AssertionError) throw err

      assert.equal(err.severity, 'ERROR')
      assert.equal(err.code, '42601')
      assert.equal(err.message, 'cannot insert multiple commands into a prepared statement')
    }

    return client.end()
  })
)

suite.test(
  'a client with queryMode "extended" sends every query extended',
  co.wrap(function* () {
    const client = new helper.Client({ queryMode: 'extended' })
    yield client.connect()

    try {
      yield client.query(`SELECT 'foo'::text as name; SELECT 'bar'::text as baz`)
      assert.fail('Should have thrown')
    } catch (err) {
      if (err instanceof assert.AssertionError) throw err

      assert.equal(err.code, '42601')
      assert.equal(err.message, 'cannot insert multiple commands into a prepared statement')
    }

    const result = yield client.query(`SELECT 'foo'::text as name`)
    assert.deepEqual(result.rows, [{ name: 'foo' }])

    return client.end()
  })
)

suite.test(
  'a query with queryMode "simple" overrides the client default',
  co.wrap(function* () {
    const client = new helper.Client({ queryMode: 'extended' })
    yield client.connect()

    const results = yield client.query({
      text: `SELECT 'foo'::text as name; SELECT 'bar'::text as baz`,
      queryMode: 'simple',
    })
    assert(Array.isArray(results))
    assert.deepEqual(results[1].rows, [{ baz: 'bar' }])

    return client.end()
  })
)

suite.test(
  'a pool passes queryMode to its clients',
  co.wrap(function* () {
    const pool = new helper.pg.Pool({ queryMode: 'extended' })

    try {
      yield pool.query(`SELECT 1; SELECT 2`)
      assert.fail('Should have thrown')
    } catch (err) {
      if (err instanceof assert.AssertionError) throw err

      assert.equal(err.code, '42601')
    }

    return pool.end()
  })
)

suite.test(
  'multiple selects work',
  co.wrap(function* () {
    const client = new helper.Client()
    yield client.connect()

    const text = `
  SELECT * FROM generate_series(2, 4) as foo;
  SELECT * FROM generate_series(8, 10) as bar;
  SELECT * FROM generate_series(20, 22) as baz;
  `

    const results = yield client.query(text)
    assert(Array.isArray(results))

    assert.equal(results[0].fields[0].name, 'foo')
    assert.deepEqual(results[0].rows, [{ foo: 2 }, { foo: 3 }, { foo: 4 }])

    assert.equal(results[1].fields[0].name, 'bar')
    assert.deepEqual(results[1].rows, [{ bar: 8 }, { bar: 9 }, { bar: 10 }])

    assert.equal(results[2].fields[0].name, 'baz')
    assert.deepEqual(results[2].rows, [{ baz: 20 }, { baz: 21 }, { baz: 22 }])

    assert.equal(results.length, 3)

    return client.end()
  })
)

suite.test(
  'mixed queries and statements',
  co.wrap(function* () {
    const client = new helper.Client()
    yield client.connect()

    const text = `
  CREATE TEMP TABLE weather(type text);
  INSERT INTO weather(type) VALUES ('rain');
  SELECT * FROM weather;
  `

    const results = yield client.query(text)
    assert(Array.isArray(results))
    assert.equal(results[0].command, 'CREATE')
    assert.equal(results[1].command, 'INSERT')
    assert.equal(results[2].command, 'SELECT')

    return client.end()
  })
)
