import test from 'node:test'
import assert from 'node:assert'
import {
  calcCostUsd,
  usdToNaira,
  formatNaira,
  validateEndpoint,
  estimateTokens,
  hasPollutionKey,
  validateImport,
  buildExport,
  summarize,
  defaultSettings,
} from '../src/lib.ts'

test('cost calc: 1M in + 1M out at $0.15/$0.60 = $0.75', () => {
  assert.equal(calcCostUsd(1_000_000, 1_000_000, 0.15, 0.6), 0.75)
})

test('cost calc: small run', () => {
  // 2,000 prompt + 500 completion tokens
  assert.equal(calcCostUsd(2000, 500, 0.15, 0.6), 0.0006)
})

test('cost calc: junk inputs are treated as zero, never NaN/negative', () => {
  assert.equal(calcCostUsd(NaN, -5, Infinity, 0.6), 0)
  assert.equal(calcCostUsd(0, 0, 0.15, 0.6), 0)
})

test('naira conversion + formatting', () => {
  assert.equal(usdToNaira(2, 1550), 3100)
  assert.equal(usdToNaira(1, 0), 0)
  assert.equal(formatNaira(3100), '₦3,100.00')
  assert.equal(formatNaira(0), '₦0.00')
  assert.equal(formatNaira(0.0006 * 1550), '₦0.9300')
})

test('endpoint validation: https ok, http rejected except localhost', () => {
  assert.deepEqual(validateEndpoint('https://api.openai.com/v1/'), {
    ok: true,
    url: 'https://api.openai.com/v1',
  })
  assert.equal(validateEndpoint('http://api.example.com/v1').ok, false)
  assert.equal(validateEndpoint('http://localhost:11434/v1').ok, true)
  assert.equal(validateEndpoint('http://127.0.0.1:1234/v1').ok, true)
  assert.equal(validateEndpoint('not a url').ok, false)
  assert.equal(validateEndpoint('').ok, false)
  assert.equal(validateEndpoint('ftp://example.com').ok, false)
})

test('endpoint validation: credentials in URL are rejected', () => {
  assert.equal(validateEndpoint('https://user:sk-secret@api.example.com/v1').ok, false)
})

test('token estimate', () => {
  assert.equal(estimateTokens(''), 0)
  assert.equal(estimateTokens('abcd'), 1)
  assert.equal(estimateTokens('a'.repeat(400)), 100)
})

test('prototype pollution detection', () => {
  assert.equal(hasPollutionKey(JSON.parse('{"__proto__":{"polluted":true}}')), true)
  assert.equal(hasPollutionKey({ a: [{ constructor: 1 }] }), true)
  assert.equal(hasPollutionKey({ a: { b: [1, 2, { c: 'x' }] } }), false)
  assert.equal({}.polluted, undefined)
})

const goodTask = {
  id: 't1', title: 'Write a caption', role: 'marketer', prompt: 'Caption for shoes',
  status: 'done', output: 'Nice shoes!', error: '', demo: true, sample: false,
  promptTokens: 20, completionTokens: 10, costUsd: 0.000009,
  createdAt: 1700000000000, finishedAt: 1700000001000,
}
const backup = (over = {}) =>
  JSON.stringify({ app: 'sanaa-agents', version: 1, lang: 'ha', settings: defaultSettings(), tasks: [goodTask], ...over })

test('import: valid backup round-trips', () => {
  const r = validateImport(backup())
  assert.equal(r.ok, true)
  assert.equal(r.state.tasks.length, 1)
  assert.equal(r.state.tasks[0].title, 'Write a caption')
  assert.equal(r.state.lang, 'ha')
})

test('import: rejects non-JSON, wrong app, wrong version', () => {
  assert.equal(validateImport('{oops').ok, false)
  assert.equal(validateImport('[]').ok, false)
  assert.equal(validateImport(backup({ app: 'other' })).ok, false)
  assert.equal(validateImport(backup({ version: 2 })).ok, false)
  assert.equal(validateImport('').ok, false)
})

test('import: rejects oversized file (>2 MB)', () => {
  const big = backup({ tasks: [{ ...goodTask, output: 'x'.repeat(2_100_000) }] })
  assert.equal(validateImport(big).ok, false)
})

test('import: rejects prototype-pollution payloads', () => {
  const evil = '{"app":"sanaa-agents","version":1,"tasks":[],"__proto__":{"polluted":true}}'
  assert.equal(validateImport(evil).ok, false)
  assert.equal({}.polluted, undefined)
})

test('import: smuggled apiKey and unknown fields are dropped', () => {
  const r = validateImport(backup({ apiKey: 'sk-should-not-survive', settings: { ...defaultSettings(), apiKey: 'sk-nope' } }))
  assert.equal(r.ok, true)
  assert.equal(JSON.stringify(r.state).includes('sk-'), false)
})

test('import: malformed tasks skipped, running becomes todo, strings capped', () => {
  const r = validateImport(backup({
    tasks: [
      { ...goodTask, id: 'a', status: 'running', title: 'x'.repeat(500) },
      { id: 'b', title: 'bad role', role: 'hacker', prompt: 'p' },
      'not-an-object',
      { ...goodTask, id: 'c', promptTokens: -50, costUsd: 'lots' },
    ],
  }))
  assert.equal(r.ok, true)
  assert.equal(r.state.tasks.length, 2)
  assert.equal(r.state.tasks[0].status, 'todo')
  assert.equal(r.state.tasks[0].title.length, 160)
  assert.equal(r.state.tasks[1].promptTokens, 0)
  assert.equal(r.state.tasks[1].costUsd, 0)
})

test('import: bad endpoint in settings falls back to default', () => {
  const r = validateImport(backup({ settings: { ...defaultSettings(), endpoint: 'http://evil.example.com' } }))
  assert.equal(r.ok, true)
  assert.equal(r.state.settings.endpoint, 'https://api.openai.com/v1')
})

test('export never contains a key and re-imports cleanly', () => {
  const state = { version: 1, lang: 'en', settings: defaultSettings(), tasks: [goodTask] }
  const text = buildExport(state)
  assert.equal(text.includes('apiKey'), false)
  assert.equal(validateImport(text).ok, true)
})

test('summarize separates demo runs from real spend', () => {
  const tasks = [
    { ...goodTask, id: '1', demo: false, costUsd: 0.01 },
    { ...goodTask, id: '2', demo: true, costUsd: 0.02 },
    { ...goodTask, id: '3', status: 'todo', costUsd: 0 },
  ]
  const s = summarize(tasks, 1500)
  assert.equal(s.done, 2)
  assert.equal(s.realRuns, 1)
  assert.equal(s.demoRuns, 1)
  assert.equal(s.realUsd, 0.01)
  assert.equal(s.realNgn, 15)
  assert.equal(s.demoUsdWouldBe, 0.02)
})
