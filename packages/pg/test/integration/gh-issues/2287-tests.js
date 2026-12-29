'use strict'
const helper = require('./../test-helper')
const assert = require('assert')

const suite = new helper.Suite()

// the native client takes no parameter types
if (helper.args.native) {
  return
}

suite.test('a query with parameter types can return rows', async () => {
  const client = new helper.pg.Client()
  await client.connect()
  client.setTypeParser(helper.pg.types.builtins.INT4, (value) => `int:${value}`)

  const query = {
    text: "SELECT jsonb_set($1, '{a}', '2') AS settings, 7 AS n",
    values: [{ a: 1 }],
    types: [helper.pg.types.builtins.JSONB],
  }
  for (const config of [query, { ...query, name: 'gh-2287' }, { ...query, name: 'gh-2287' }]) {
    const { rows } = await client.query(config)
    assert.deepStrictEqual(rows, [{ settings: { a: 2 }, n: 'int:7' }])
  }

  await client.end()
})
