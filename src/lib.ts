// Sanaa Agents — pure logic (no DOM), unit-tested in scripts/lib.test.mjs.
// Original code by MercuReal Tech Solutions, MIT licensed.

export type RoleId = 'coder' | 'writer' | 'researcher' | 'marketer' | 'support'
export type Status = 'todo' | 'running' | 'done'
export type Lang = 'en' | 'ha'

export interface Task {
  id: string
  title: string
  role: RoleId
  prompt: string
  status: Status
  output: string
  error: string
  demo: boolean
  sample: boolean
  promptTokens: number
  completionTokens: number
  costUsd: number
  createdAt: number
  finishedAt: number
}

export interface Settings {
  endpoint: string
  model: string
  inputPricePer1M: number // USD per 1M input tokens (user-editable estimate)
  outputPricePer1M: number // USD per 1M output tokens
  usdToNgn: number // user-editable exchange-rate estimate
}

export interface BoardState {
  version: 1
  tasks: Task[]
  settings: Settings
  lang: Lang
}

export const ROLES: RoleId[] = ['coder', 'writer', 'researcher', 'marketer', 'support']
export const MAX_IMPORT_BYTES = 2_000_000 // 2 MB hard cap on imported files
export const MAX_TASKS = 500
export const MAX_TITLE = 160
export const MAX_PROMPT = 8_000
export const MAX_OUTPUT = 60_000

export const defaultSettings = (): Settings => ({
  endpoint: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  inputPricePer1M: 0.15,
  outputPricePer1M: 0.6,
  usdToNgn: 1550,
})

/** Cost in USD for one run, from token counts and per-1M-token prices. */
export function calcCostUsd(
  promptTokens: number,
  completionTokens: number,
  inputPricePer1M: number,
  outputPricePer1M: number,
): number {
  const safe = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)
  const cost =
    (safe(promptTokens) / 1_000_000) * safe(inputPricePer1M) +
    (safe(completionTokens) / 1_000_000) * safe(outputPricePer1M)
  return Math.round(cost * 1e8) / 1e8
}

/** Convert a USD amount to naira using the user's editable rate estimate. */
export function usdToNaira(usd: number, rate: number): number {
  if (!Number.isFinite(usd) || !Number.isFinite(rate) || usd <= 0 || rate <= 0) return 0
  return usd * rate
}

export function formatNaira(ngn: number): string {
  if (!Number.isFinite(ngn) || ngn <= 0) return '₦0.00'
  if (ngn < 1) return '₦' + ngn.toFixed(4)
  return '₦' + ngn.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.00'
  if (usd < 0.01) return '$' + usd.toFixed(6)
  return '$' + usd.toFixed(4)
}

/**
 * Validate a user-supplied AI endpoint.
 * HTTPS only, except plain HTTP to localhost / 127.0.0.1 (local models
 * like Ollama or LM Studio running on the same device/network box).
 * Credentials embedded in the URL are rejected — the key goes in the
 * Authorization header, never in a URL that could leak into logs.
 */
export function validateEndpoint(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { ok: false, error: 'Endpoint is empty.' }
  let u: URL
  try {
    u = new URL(trimmed)
  } catch {
    return { ok: false, error: 'That is not a valid URL. Example: https://api.openai.com/v1' }
  }
  if (u.username || u.password) {
    return { ok: false, error: 'Do not put a username or key inside the URL. Use the API key field instead.' }
  }
  const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1'
  if (u.protocol === 'http:' && !isLocal) {
    return { ok: false, error: 'Endpoint must use HTTPS (plain HTTP is only allowed for localhost).' }
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return { ok: false, error: 'Endpoint must start with https://' }
  }
  // Normalise: strip trailing slashes so we can append /chat/completions.
  return { ok: true, url: (u.origin + u.pathname).replace(/\/+$/, '') }
}

/** Rough token estimate for demo mode / pre-run budgeting (~4 chars per token). */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

// ---------------------------------------------------------------------------
// Import validation. Imported JSON is untrusted input: cap the size, reject
// prototype-pollution keys anywhere in the tree, then rebuild a clean state
// field-by-field with type checks, enum checks and length caps. Anything
// unexpected (including a smuggled "apiKey" field) is simply dropped.
// ---------------------------------------------------------------------------

const POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function hasPollutionKey(value: unknown, depth = 0): boolean {
  if (depth > 12 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some((v) => hasPollutionKey(v, depth + 1))
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (POLLUTION_KEYS.has(key)) return true
    if (hasPollutionKey((value as Record<string, unknown>)[key], depth + 1)) return true
  }
  return false
}

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.slice(0, max) : ''
const num = (v: unknown, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0

export function validateImport(
  text: string,
): { ok: true; state: BoardState } | { ok: false; error: string } {
  if (typeof text !== 'string' || text.length === 0) return { ok: false, error: 'File is empty.' }
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'File is too large (max 2 MB).' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'File is not valid JSON.' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup must be a JSON object exported by Sanaa Agents.' }
  }
  if (hasPollutionKey(parsed)) {
    return { ok: false, error: 'Backup contains forbidden keys and was rejected.' }
  }
  const root = parsed as Record<string, unknown>
  if (root.app !== 'sanaa-agents' || root.version !== 1 || !Array.isArray(root.tasks)) {
    return { ok: false, error: 'This is not a Sanaa Agents backup (version 1).' }
  }
  if (root.tasks.length > MAX_TASKS) {
    return { ok: false, error: `Backup has too many tasks (max ${MAX_TASKS}).` }
  }

  const tasks: Task[] = []
  for (const raw of root.tasks as unknown[]) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
    const t = raw as Record<string, unknown>
    const role = ROLES.includes(t.role as RoleId) ? (t.role as RoleId) : null
    const title = str(t.title, MAX_TITLE).trim()
    const prompt = str(t.prompt, MAX_PROMPT)
    if (!role || !title || !prompt) continue // skip malformed rows, keep the rest
    const status: Status = t.status === 'done' ? 'done' : 'todo' // never import "running"
    tasks.push({
      id: str(t.id, 64) || `imp-${tasks.length}`,
      title,
      role,
      prompt,
      status,
      output: str(t.output, MAX_OUTPUT),
      error: str(t.error, 500),
      demo: t.demo === true,
      sample: t.sample === true,
      promptTokens: Math.floor(num(t.promptTokens, 10_000_000)),
      completionTokens: Math.floor(num(t.completionTokens, 10_000_000)),
      costUsd: num(t.costUsd, 100_000),
      createdAt: num(t.createdAt, 4_102_444_800_000) || Date.now(),
      finishedAt: num(t.finishedAt, 4_102_444_800_000),
    })
  }

  const d = defaultSettings()
  const s =
    root.settings !== null && typeof root.settings === 'object' && !Array.isArray(root.settings)
      ? (root.settings as Record<string, unknown>)
      : {}
  const endpointCheck = validateEndpoint(str(s.endpoint, 300))
  const settings: Settings = {
    endpoint: endpointCheck.ok ? endpointCheck.url : d.endpoint,
    model: str(s.model, 120).trim() || d.model,
    inputPricePer1M: num(s.inputPricePer1M, 10_000) || d.inputPricePer1M,
    outputPricePer1M: num(s.outputPricePer1M, 10_000) || d.outputPricePer1M,
    usdToNgn: num(s.usdToNgn, 1_000_000) || d.usdToNgn,
  }

  return {
    ok: true,
    state: { version: 1, tasks, settings, lang: root.lang === 'ha' ? 'ha' : 'en' },
  }
}

/**
 * Build the export payload. The API key is NEVER part of state, so it can
 * never leak into a backup file — this function only receives board state.
 */
export function buildExport(state: BoardState): string {
  return JSON.stringify(
    {
      app: 'sanaa-agents',
      version: 1,
      exportedAt: new Date().toISOString(),
      note: 'Sanaa Agents backup. Contains tasks and settings only — never your API key.',
      lang: state.lang,
      settings: state.settings,
      tasks: state.tasks,
    },
    null,
    2,
  )
}

/** Totals for the cost tracker. Demo runs are counted separately (₦0 real spend). */
export function summarize(tasks: Task[], rate: number) {
  const done = tasks.filter((t) => t.status === 'done')
  const real = done.filter((t) => !t.demo)
  const demo = done.filter((t) => t.demo)
  const sum = (list: Task[], f: (t: Task) => number) => list.reduce((a, t) => a + f(t), 0)
  const realUsd = sum(real, (t) => t.costUsd)
  return {
    total: tasks.length,
    todo: tasks.filter((t) => t.status === 'todo').length,
    running: tasks.filter((t) => t.status === 'running').length,
    done: done.length,
    demoRuns: demo.length,
    realRuns: real.length,
    promptTokens: sum(done, (t) => t.promptTokens),
    completionTokens: sum(done, (t) => t.completionTokens),
    realUsd,
    realNgn: usdToNaira(realUsd, rate),
    demoUsdWouldBe: sum(demo, (t) => t.costUsd),
  }
}
