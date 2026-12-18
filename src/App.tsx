import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildExport,
  calcCostUsd,
  defaultSettings,
  estimateTokens,
  formatNaira,
  formatUsd,
  summarize,
  usdToNaira,
  validateEndpoint,
  validateImport,
  MAX_IMPORT_BYTES,
  MAX_OUTPUT,
  MAX_PROMPT,
  MAX_TITLE,
  type BoardState,
  type Lang,
  type RoleId,
  type Status,
  type Task,
} from './lib'

// ---------------------------------------------------------------------------
// Sanaa Agents — local AI agent task board.
// "Sanaa" = craft / work in Hausa. Everything lives in this browser:
// tasks + settings in localStorage, the API key in a separate localStorage
// entry that is never exported and only ever sent to the user's own endpoint.
// ---------------------------------------------------------------------------

const STATE_KEY = 'sanaa-agents-state-v1'
const API_KEY_KEY = 'sanaa-agents-api-key-v1' // separate on purpose: never exported

interface RoleMeta {
  id: RoleId
  icon: string
  en: string
  ha: string
  descEn: string
  descHa: string
  system: string
  chip: string
  bar: string
}

const ROLE_META: RoleMeta[] = [
  {
    id: 'coder', icon: '</>', en: 'Coder', ha: 'Mai Lamba',
    descEn: 'Code, bug fixes, small scripts', descHa: 'Lamba, gyaran kuskure, ƙananan script',
    system: 'You are a careful senior software developer. Give working, minimal code with brief explanations. Prefer plain, dependency-light solutions that run well on low-end phones and slow networks.',
    chip: 'bg-violet-500/20 text-violet-200 ring-violet-400/40', bar: 'from-violet-500 to-fuchsia-500',
  },
  {
    id: 'writer', icon: '✎', en: 'Writer', ha: 'Marubuci',
    descEn: 'Posts, captions, letters, scripts', descHa: 'Rubutu, taken hoto, wasiƙu, script',
    system: 'You are a clear, warm writer. Write simply and directly. If the user writes in Hausa, reply in Hausa; if English, reply in English. Nigerian context where relevant.',
    chip: 'bg-pink-500/20 text-pink-200 ring-pink-400/40', bar: 'from-pink-500 to-rose-500',
  },
  {
    id: 'researcher', icon: '◎', en: 'Researcher', ha: 'Mai Bincike',
    descEn: 'Summaries, comparisons, pros & cons', descHa: 'Taƙaitawa, kwatance, fa’ida da rashin fa’ida',
    system: 'You are a careful researcher. Structure answers with headings and bullet points. Separate facts from opinions, state uncertainty plainly, and never invent prices, dates or sources.',
    chip: 'bg-sky-500/20 text-sky-200 ring-sky-400/40', bar: 'from-sky-500 to-cyan-400',
  },
  {
    id: 'marketer', icon: '▲', en: 'Marketer', ha: 'Mai Talla',
    descEn: 'WhatsApp promos, ads, product copy', descHa: 'Tallan WhatsApp, sanarwa, bayanin kaya',
    system: 'You are a practical small-business marketer in Nigeria. Write short, honest, mobile-first copy for WhatsApp, Instagram and flyers. Prices in naira (₦) when mentioned. No hype, no false claims.',
    chip: 'bg-amber-500/20 text-amber-200 ring-amber-400/40', bar: 'from-amber-500 to-orange-500',
  },
  {
    id: 'support', icon: '✆', en: 'Support', ha: 'Mai Taimako',
    descEn: 'Customer replies, FAQs, polite follow-ups', descHa: 'Amsar abokan ciniki, tambayoyi, bin baya cikin ladabi',
    system: 'You are a polite customer-support assistant for a Nigerian small business. Draft short, friendly replies the owner can paste into WhatsApp. Offer English and Hausa versions when the customer language is unclear.',
    chip: 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/40', bar: 'from-emerald-500 to-teal-400',
  },
]
const roleMeta = (id: RoleId): RoleMeta => ROLE_META.find((r) => r.id === id) ?? ROLE_META[0]

interface Template { role: RoleId; lang: Lang; title: string; prompt: string }
const TEMPLATES: Template[] = [
  { role: 'coder', lang: 'en', title: 'Fix this bug', prompt: 'Here is my code and the error I get. Find the bug, explain it in simple words, and give me the fixed code:\n\n[paste code + error here]' },
  { role: 'coder', lang: 'ha', title: 'Gyara wannan kuskure', prompt: 'Ga lambata da kuskuren da nake samu. Nemo matsalar, ka bayyana ta da sauƙin kalmomi, sannan ka ba ni lamban da aka gyara:\n\n[manne lamba + kuskure a nan]' },
  { role: 'coder', lang: 'en', title: 'Small script for my shop', prompt: 'Write a small JavaScript function that takes a list of items with prices in naira and returns the total with a 5% discount if the total is above ₦50,000. Add 3 test examples.' },
  { role: 'writer', lang: 'en', title: 'WhatsApp status post', prompt: 'Write 3 short WhatsApp status posts announcing that my shop now opens on Sundays, 10am–4pm. Friendly tone, one emoji each maximum.' },
  { role: 'writer', lang: 'ha', title: 'Rubutun WhatsApp', prompt: 'Rubuta gajerun saƙonnin WhatsApp guda 3 da ke sanar da cewa shagona yanzu yana buɗewa ranar Lahadi, 10 na safe zuwa 4 na yamma. Sauti na abokantaka.' },
  { role: 'researcher', lang: 'en', title: 'Compare two options', prompt: 'Compare [option A] and [option B] for a small business in Kano with unstable power and expensive data. Give pros, cons, running cost, and your recommendation.' },
  { role: 'researcher', lang: 'ha', title: 'Kwatanta zaɓi biyu', prompt: 'Kwatanta [zaɓi na farko] da [zaɓi na biyu] ga ƙaramin kasuwanci a Kano inda wuta ba ta da tabbas kuma data na da tsada. Ba da fa’ida, rashin fa’ida, kuɗin gudanarwa, da shawararka.' },
  { role: 'marketer', lang: 'en', title: 'Promo message', prompt: 'Write a short WhatsApp promo message for [product] at ₦[price]. Include: what it is, one benefit, price, how to order, and a gentle call to action. Keep it under 60 words.' },
  { role: 'marketer', lang: 'ha', title: 'Saƙon talla', prompt: 'Rubuta gajeren saƙon tallan WhatsApp don [kaya] a ₦[farashi]. Ya haɗa da: mene ne shi, fa’ida ɗaya, farashi, yadda za a yi oda, da kira mai sauƙi. Kalmomi ƙasa da 60.' },
  { role: 'support', lang: 'en', title: 'Reply to unhappy customer', prompt: 'A customer says their delivery is 2 days late and wants a refund. Draft a polite WhatsApp reply that apologises, explains the delay briefly, and offers two options. Keep it short.' },
  { role: 'support', lang: 'ha', title: 'Amsa ga abokin ciniki', prompt: 'Abokin ciniki ya ce kayansa ya yi jinkiri kwana 2 kuma yana son a mayar masa da kuɗi. Rubuta amsar WhatsApp cikin ladabi: neman afuwa, bayani a taƙaice, da zaɓi biyu. Gajera ce.' },
]

const T = {
  en: {
    tagline: 'Your AI work crew, on your phone. No account, no server — tasks and keys stay in this browser.',
    demoOn: 'DEMO MODE — no API key saved, so runs are simulated on this device and cost ₦0.',
    liveOn: 'LIVE MODE — runs go directly from this browser to your own endpoint.',
    addTask: 'New task', title: 'Title', prompt: 'What should the agent do?', templates: 'Templates',
    add: 'Add to board', run: 'Run', runAll: 'Run all queued', rerun: 'Run again', copy: 'Copy output',
    copied: 'Copied ✓', del: 'Delete', clearDone: 'Clear done', search: 'Search tasks…',
    todo: 'Queued', running: 'Running', done: 'Done', empty: 'Nothing here yet.',
    settings: 'AI connection & costs', endpoint: 'Endpoint (OpenAI-compatible)', model: 'Model',
    apiKey: 'Your API key', keySaved: 'Key saved in this browser only.', keyNone: 'No key saved — demo mode.',
    saveKey: 'Save key', deleteKey: 'Delete key', show: 'Show', hide: 'Hide',
    keyWarn: 'Your key is stored only in this browser (localStorage) and is sent only to the endpoint above — never to us, never in backups. Anyone with this unlocked phone/browser can use it, so use a key with a spending limit and delete it on shared devices.',
    prices: 'Cost estimate (edit to match your provider)', inPrice: 'Input $ / 1M tokens',
    outPrice: 'Output $ / 1M tokens', rate: '₦ per $1 (your estimate)',
    spend: 'Real spend (estimate)', demoRuns: 'Demo runs', tokens: 'Tokens used',
    export: 'Export backup (JSON)', import: 'Import backup', sample: 'SAMPLE', demo: 'DEMO',
    estNote: 'Estimates only — your provider bill is the source of truth. Demo runs never cost money.',
    footer: 'Sanaa Agents by MercuReal Tech Solutions, Kano, Nigeria · MIT · Works offline after first load',
    needTitlePrompt: 'Give the task a title and a prompt first.',
    runningMsg: 'Agent is working…', failed: 'Run failed — task moved back to Queued.',
    importOk: 'Backup imported ✓', confirmClear: 'Delete all finished tasks?',
    confirmDeleteKey: 'Delete your saved API key from this browser?',
    yourCrew: 'Your crew', board: 'Task board', allRoles: 'All agents',
  },
  ha: {
    tagline: 'Tawagar AI ɗinka, a wayarka. Babu asusu, babu server — ayyuka da maɓalli suna cikin wannan browser kawai.',
    demoOn: 'YANAYIN DEMO — babu maɓallin API, don haka gwaji ne a wannan na’ura, kuɗi ₦0.',
    liveOn: 'YANAYIN GASKIYA — ayyuka suna tafiya kai tsaye daga wannan browser zuwa endpoint ɗinka.',
    addTask: 'Sabon aiki', title: 'Take', prompt: 'Me kake son agent ya yi?', templates: 'Samfura',
    add: 'Ƙara a allo', run: 'Gudana', runAll: 'Gudanar da duka', rerun: 'Sake gudana', copy: 'Kwafi sakamako',
    copied: 'An kwafa ✓', del: 'Goge', clearDone: 'Share waɗanda aka gama', search: 'Nemi ayyuka…',
    todo: 'A layi', running: 'Ana gudana', done: 'An gama', empty: 'Babu komai tukuna.',
    settings: 'Haɗin AI & kuɗi', endpoint: 'Endpoint (mai dacewa da OpenAI)', model: 'Model',
    apiKey: 'Maɓallin API ɗinka', keySaved: 'An ajiye maɓalli a wannan browser kawai.', keyNone: 'Babu maɓalli — yanayin demo.',
    saveKey: 'Ajiye maɓalli', deleteKey: 'Goge maɓalli', show: 'Nuna', hide: 'Ɓoye',
    keyWarn: 'Ana ajiye maɓallinka a wannan browser kawai (localStorage) kuma ana aika shi zuwa endpoint ɗin da ke sama kawai — ba zuwa gare mu ba, ba a cikin backup ba. Duk wanda ke da wannan waya/browser a buɗe zai iya amfani da shi, don haka yi amfani da maɓalli mai iyakar kashe kuɗi kuma ka goge shi a na’urorin gama-gari.',
    prices: 'Kimanin kuɗi (gyara ya dace da mai ba ka sabis)', inPrice: 'Shigarwa $ / token miliyan 1',
    outPrice: 'Fitarwa $ / token miliyan 1', rate: '₦ a kowace $1 (kimaninka)',
    spend: 'Kuɗin gaskiya (kimani)', demoRuns: 'Gwajin demo', tokens: 'Token da aka yi amfani',
    export: 'Fitar da backup (JSON)', import: 'Shigar da backup', sample: 'MISALI', demo: 'DEMO',
    estNote: 'Kimani ne kawai — lissafin mai ba ka sabis shi ne gaskiya. Gwajin demo ba ya cin kuɗi.',
    footer: 'Sanaa Agents daga MercuReal Tech Solutions, Kano, Nigeria · MIT · Yana aiki ba tare da intanet ba bayan lodawa ta farko',
    needTitlePrompt: 'Ba aikin take da umarni tukuna.',
    runningMsg: 'Agent yana aiki…', failed: 'Gudana ya gaza — an mayar da aikin zuwa Layi.',
    importOk: 'An shigar da backup ✓', confirmClear: 'A goge duk ayyukan da aka gama?',
    confirmDeleteKey: 'A goge maɓallin API da aka ajiye daga wannan browser?',
    yourCrew: 'Tawagarka', board: 'Allon ayyuka', allRoles: 'Duk agents',
  },
} as const

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

function sampleTasks(): Task[] {
  const now = Date.now()
  const base = { output: '', error: '', demo: false, sample: true, promptTokens: 0, completionTokens: 0, costUsd: 0, finishedAt: 0 }
  return [
    { ...base, id: uid() + 'a', title: 'WhatsApp promo for new stock (sample)', role: 'marketer' as RoleId, prompt: TEMPLATES[7].prompt.replace('[product]', 'wireless earbuds').replace('[price]', '12,500'), status: 'todo' as Status, createdAt: now - 3000 },
    { ...base, id: uid() + 'b', title: 'Saƙon talla cikin Hausa (misali)', role: 'marketer' as RoleId, prompt: TEMPLATES[8].prompt.replace('[kaya]', 'takalma').replace('[farashi]', '18,000'), status: 'todo' as Status, createdAt: now - 2000 },
    { ...base, id: uid() + 'c', title: 'Fix my price calculator (sample)', role: 'coder' as RoleId, prompt: TEMPLATES[2].prompt, status: 'todo' as Status, createdAt: now - 1000 },
  ]
}

function loadState(): BoardState {
  try {
    const raw = localStorage.getItem(STATE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as BoardState
      if (parsed && parsed.version === 1 && Array.isArray(parsed.tasks)) {
        // A task left "running" by a closed tab goes back to the queue.
        parsed.tasks = parsed.tasks.map((t) => (t.status === 'running' ? { ...t, status: 'todo' as Status } : t))
        parsed.settings = { ...defaultSettings(), ...parsed.settings }
        return parsed
      }
    }
  } catch { /* corrupted storage → start fresh below */ }
  return { version: 1, tasks: sampleTasks(), settings: defaultSettings(), lang: 'en' }
}

/** Clearly-labelled simulated output for demo mode. No network, ₦0. */
function demoOutput(task: Task, lang: Lang): string {
  const role = roleMeta(task.role)
  const head = lang === 'ha'
    ? `[DEMO — sakamako na gwaji, ba AI na gaskiya ba]\nAgent: ${role.ha}\nAiki: ${task.title}\n`
    : `[DEMO — simulated output, not a real AI reply]\nAgent: ${role.en}\nTask: ${task.title}\n`
  const body: Record<RoleId, string> = {
    coder: 'function totalWithDiscount(items) {\n  const total = items.reduce((s, i) => s + i.price, 0)\n  return total > 50000 ? Math.round(total * 0.95) : total\n}\n// Demo snippet — connect your own endpoint for real code help.',
    writer: lang === 'ha'
      ? 'Assalamu alaikum! Shagonmu yanzu yana buɗewa ranar Lahadi, 10 na safe zuwa 4 na yamma. Muna maraba da ku! (Rubutun demo ne.)'
      : 'Good news! Our shop now opens on Sundays, 10am–4pm. Come through — we would love to see you. (Demo text.)',
    researcher: 'Summary (demo):\n• Option A — lower running cost, works offline.\n• Option B — more features, needs steady data.\nRecommendation: start with A, upgrade when sales grow.',
    marketer: lang === 'ha'
      ? 'Sannu! Sabbin kaya sun iso a shagonmu. Farashi mai sauƙi, inganci mai kyau. Aika mana saƙo a WhatsApp don yin oda yau. (Saƙon demo ne.)'
      : 'Hello! New stock just landed at our shop — good quality, fair price in naira. Message us on WhatsApp to order today. (Demo message.)',
    support: lang === 'ha'
      ? 'Assalamu alaikum, mun yi haƙuri sosai da jinkirin. Za mu duba kayanka yanzu mu dawo maka da labari cikin awa ɗaya. Na gode da haƙurinka. (Amsar demo ce.)'
      : 'Hello, we are very sorry for the delay. We are checking your delivery now and will update you within the hour. Thank you for your patience. (Demo reply.)',
  }
  return head + '\n' + body[task.role] + '\n\n— ' + (lang === 'ha'
    ? 'Ƙara maɓallin API ɗinka a Saituna don samun amsoshin AI na gaskiya.'
    : 'Add your own API key in Settings to get real AI replies.')
}

export default function App() {
  const [state, setState] = useState<BoardState>(loadState)
  const [apiKey, setApiKey] = useState<string>(() => {
    try { return localStorage.getItem(API_KEY_KEY) ?? '' } catch { return '' }
  })
  const [keyDraft, setKeyDraft] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [role, setRole] = useState<RoleId>('marketer')
  const [filter, setFilter] = useState<RoleId | 'all'>('all')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [copiedId, setCopiedId] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const runningRef = useRef<Set<string>>(new Set())

  const lang = state.lang
  const t = T[lang]
  const s = state.settings
  const isDemo = !apiKey
  const stats = useMemo(() => summarize(state.tasks, s.usdToNgn), [state.tasks, s.usdToNgn])

  useEffect(() => {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(state)) } catch { /* storage full — board still works in memory */ }
  }, [state])

  const flash = (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice(''), 4500) }
  const patchTask = (id: string, patch: Partial<Task>) =>
    setState((st) => ({ ...st, tasks: st.tasks.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  const patchSettings = (patch: Partial<BoardState['settings']>) =>
    setState((st) => ({ ...st, settings: { ...st.settings, ...patch } }))

  function addTask() {
    if (!title.trim() || !prompt.trim()) { flash(t.needTitlePrompt); return }
    const task: Task = {
      id: uid(), title: title.trim().slice(0, MAX_TITLE), role,
      prompt: prompt.trim().slice(0, MAX_PROMPT), status: 'todo', output: '', error: '',
      demo: false, sample: false, promptTokens: 0, completionTokens: 0, costUsd: 0,
      createdAt: Date.now(), finishedAt: 0,
    }
    setState((st) => ({ ...st, tasks: [task, ...st.tasks] }))
    setTitle(''); setPrompt('')
  }

  async function runTask(task: Task) {
    if (runningRef.current.has(task.id)) return
    runningRef.current.add(task.id)
    patchTask(task.id, { status: 'running', error: '' })
    try {
      let output: string
      let promptTokens: number
      let completionTokens: number
      if (isDemo) {
        await new Promise((r) => setTimeout(r, 900 + Math.random() * 700))
        output = demoOutput(task, lang)
        promptTokens = estimateTokens(roleMeta(task.role).system + task.prompt)
        completionTokens = estimateTokens(output)
      } else {
        const check = validateEndpoint(s.endpoint)
        if (!check.ok) throw new Error(check.error)
        const res = await fetch(check.url + '/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: s.model,
            messages: [
              { role: 'system', content: roleMeta(task.role).system },
              { role: 'user', content: task.prompt },
            ],
          }),
        })
        if (!res.ok) {
          const detail = (await res.text().catch(() => '')).slice(0, 300)
          throw new Error(`Endpoint returned ${res.status}. ${detail}`)
        }
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[]
          usage?: { prompt_tokens?: number; completion_tokens?: number }
        }
        output = String(data.choices?.[0]?.message?.content ?? '').slice(0, MAX_OUTPUT)
        if (!output) throw new Error('Endpoint returned an empty reply.')
        promptTokens = data.usage?.prompt_tokens ?? estimateTokens(task.prompt)
        completionTokens = data.usage?.completion_tokens ?? estimateTokens(output)
      }
      patchTask(task.id, {
        status: 'done', output, demo: isDemo, error: '',
        promptTokens, completionTokens,
        costUsd: calcCostUsd(promptTokens, completionTokens, s.inputPricePer1M, s.outputPricePer1M),
        finishedAt: Date.now(),
      })
    } catch (err) {
      patchTask(task.id, {
        status: 'todo',
        error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      })
      flash(t.failed)
    } finally {
      runningRef.current.delete(task.id)
    }
  }

  async function runAll() {
    for (const task of state.tasks.filter((x) => x.status === 'todo')) {
      await runTask(task) // sequential: gentle on data, battery and rate limits
    }
  }

  function exportBackup() {
    const blob = new Blob([buildExport(state)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sanaa-agents-backup.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function importBackup(file: File) {
    if (file.size > MAX_IMPORT_BYTES) { flash('File is too large (max 2 MB).'); return }
    const text = await file.text()
    const result = validateImport(text)
    if (!result.ok) { flash(result.error); return }
    setState(result.state) // API key untouched — backups never contain one
    flash(T[result.state.lang].importOk)
  }

  const visible = state.tasks.filter(
    (x) =>
      (filter === 'all' || x.role === filter) &&
      (x.title + ' ' + x.prompt).toLowerCase().includes(query.toLowerCase()),
  )
  const columns: { id: Status; label: string; dot: string }[] = [
    { id: 'todo', label: t.todo, dot: 'bg-amber-400' },
    { id: 'running', label: t.running, dot: 'bg-fuchsia-400 animate-pulse-dot' },
    { id: 'done', label: t.done, dot: 'bg-emerald-400' },
  ]
  const inputCls =
    'w-full rounded-xl bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-fuchsia-400'
  const labelCls = 'mb-1.5 block text-xs font-semibold tracking-wide text-white/60 uppercase'

  return (
    <div className="min-h-screen bg-[#120a26] text-white">
      {/* Ambient gradient header backdrop */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(60%_100%_at_20%_0%,rgba(124,58,237,.45),transparent),radial-gradient(50%_90%_at_85%_0%,rgba(219,39,119,.35),transparent),radial-gradient(40%_70%_at_60%_20%,rgba(245,158,11,.22),transparent)]" />
      <div className="relative mx-auto max-w-6xl px-4 pt-6 pb-16 sm:px-6">
        <header className="animate-fade-up">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img src="/icon.svg" alt="" className="h-12 w-12 rounded-2xl shadow-lg shadow-fuchsia-900/50" />
              <div>
                <h1 className="bg-gradient-to-r from-violet-300 via-pink-300 to-amber-300 bg-clip-text text-2xl font-extrabold tracking-tight text-transparent sm:text-3xl">
                  Sanaa Agents
                </h1>
                <p className="text-xs font-medium text-white/55">sanaa = craft / work · aikin hannu</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex overflow-hidden rounded-full ring-1 ring-white/15" role="group" aria-label="Language">
                {(['en', 'ha'] as Lang[]).map((l) => (
                  <button key={l} onClick={() => setState((st) => ({ ...st, lang: l }))}
                    className={`px-3.5 py-1.5 text-sm font-bold ${lang === l ? 'bg-gradient-to-r from-violet-600 to-pink-600 text-white' : 'bg-white/5 text-white/60'}`}>
                    {l === 'en' ? 'EN' : 'HA'}
                  </button>
                ))}
              </div>
              <button onClick={() => setShowSettings((v) => !v)}
                className="rounded-full bg-white/8 px-4 py-1.5 text-sm font-bold ring-1 ring-white/15 backdrop-blur hover:bg-white/15">
                ⚙ {t.settings}
              </button>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/70">{t.tagline}</p>
          <div className={`mt-3 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 ${isDemo ? 'bg-amber-400/15 text-amber-200 ring-amber-400/40' : 'bg-emerald-400/15 text-emerald-200 ring-emerald-400/40'}`}>
            <span className={`h-2 w-2 rounded-full ${isDemo ? 'bg-amber-300' : 'bg-emerald-300 animate-pulse-dot'}`} />
            {isDemo ? t.demoOn : t.liveOn}
          </div>
        </header>

        {notice && (
          <div role="status" className="animate-fade-up mt-4 rounded-2xl bg-fuchsia-500/15 px-4 py-3 text-sm font-semibold text-fuchsia-100 ring-1 ring-fuchsia-400/40">
            {notice}
          </div>
        )}

        {/* Cost tracker */}
        <section className="animate-fade-up mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4" style={{ animationDelay: '60ms' }}>
          {[
            { label: t.spend, value: formatNaira(stats.realNgn), sub: `${formatUsd(stats.realUsd)} · ${stats.realRuns} live` },
            { label: t.demoRuns, value: String(stats.demoRuns), sub: `${formatNaira(usdToNaira(stats.demoUsdWouldBe, s.usdToNgn))} would-be` },
            { label: t.tokens, value: (stats.promptTokens + stats.completionTokens).toLocaleString(), sub: `${stats.promptTokens.toLocaleString()} in · ${stats.completionTokens.toLocaleString()} out` },
            { label: t.board, value: `${stats.done}/${stats.total}`, sub: `${stats.todo} ${t.todo.toLowerCase()} · ${stats.running} ${t.running.toLowerCase()}` },
          ].map((c) => (
            <div key={c.label} className="rounded-3xl bg-white/[.06] p-4 ring-1 ring-white/10 backdrop-blur">
              <p className="text-[11px] font-bold tracking-wider text-white/50 uppercase">{c.label}</p>
              <p className="mt-1 truncate text-xl font-extrabold sm:text-2xl">{c.value}</p>
              <p className="mt-0.5 truncate text-xs text-white/50">{c.sub}</p>
            </div>
          ))}
        </section>
        <p className="mt-2 text-[11px] text-white/40">{t.estNote}</p>

        {/* Settings */}
        {showSettings && (
          <section className="animate-fade-up mt-4 rounded-3xl bg-white/[.06] p-5 ring-1 ring-white/10 backdrop-blur">
            <h2 className="text-base font-extrabold">{t.settings}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="endpoint">{t.endpoint}</label>
                <input id="endpoint" className={inputCls} value={s.endpoint} inputMode="url" autoComplete="off"
                  onChange={(e) => patchSettings({ endpoint: e.target.value })} placeholder="https://api.openai.com/v1" />
                {s.endpoint && !validateEndpoint(s.endpoint).ok && (
                  <p className="mt-1.5 text-xs font-semibold text-rose-300">{(validateEndpoint(s.endpoint) as { error: string }).error}</p>
                )}
              </div>
              <div>
                <label className={labelCls} htmlFor="model">{t.model}</label>
                <input id="model" className={inputCls} value={s.model} autoComplete="off"
                  onChange={(e) => patchSettings({ model: e.target.value })} placeholder="gpt-4o-mini" />
              </div>
            </div>
            <div className="mt-4">
              <label className={labelCls} htmlFor="apikey">{t.apiKey}</label>
              <p className="mb-2 text-xs font-semibold text-white/60">{apiKey ? '🔒 ' + t.keySaved : t.keyNone}</p>
              <div className="flex flex-wrap gap-2">
                <input id="apikey" className={`${inputCls} min-w-52 flex-1`} type={showKey ? 'text' : 'password'}
                  value={keyDraft} autoComplete="off" placeholder="sk-…"
                  onChange={(e) => setKeyDraft(e.target.value)} />
                <button className="rounded-xl bg-white/8 px-3.5 py-2.5 text-sm font-bold ring-1 ring-white/15"
                  onClick={() => setShowKey((v) => !v)}>{showKey ? t.hide : t.show}</button>
                <button className="rounded-xl bg-gradient-to-r from-violet-600 to-pink-600 px-4 py-2.5 text-sm font-bold disabled:opacity-40"
                  disabled={!keyDraft.trim()}
                  onClick={() => {
                    const k = keyDraft.trim()
                    try { localStorage.setItem(API_KEY_KEY, k) } catch { /* ignore */ }
                    setApiKey(k); setKeyDraft(''); setShowKey(false)
                  }}>{t.saveKey}</button>
                {apiKey && (
                  <button className="rounded-xl bg-rose-500/20 px-4 py-2.5 text-sm font-bold text-rose-200 ring-1 ring-rose-400/40"
                    onClick={() => {
                      if (!window.confirm(t.confirmDeleteKey)) return
                      try { localStorage.removeItem(API_KEY_KEY) } catch { /* ignore */ }
                      setApiKey('')
                    }}>{t.deleteKey}</button>
                )}
              </div>
              <p className="mt-2.5 rounded-2xl bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100 ring-1 ring-amber-400/30">⚠ {t.keyWarn}</p>
            </div>
            <p className="mt-5 mb-2 text-xs font-bold tracking-wide text-white/60 uppercase">{t.prices}</p>
            <div className="grid grid-cols-3 gap-3">
              {([
                [t.inPrice, s.inputPricePer1M, (v: number) => patchSettings({ inputPricePer1M: v })],
                [t.outPrice, s.outputPricePer1M, (v: number) => patchSettings({ outputPricePer1M: v })],
                [t.rate, s.usdToNgn, (v: number) => patchSettings({ usdToNgn: v })],
              ] as [string, number, (v: number) => void][]).map(([label, value, set]) => (
                <div key={label}>
                  <label className={labelCls}>{label}</label>
                  <input className={inputCls} type="number" min="0" step="any" value={value}
                    onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))} />
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button onClick={exportBackup} className="rounded-xl bg-white/8 px-4 py-2.5 text-sm font-bold ring-1 ring-white/15">⬇ {t.export}</button>
              <button onClick={() => fileRef.current?.click()} className="rounded-xl bg-white/8 px-4 py-2.5 text-sm font-bold ring-1 ring-white/15">⬆ {t.import}</button>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void importBackup(f); e.target.value = '' }} />
            </div>
          </section>
        )}

        {/* Crew */}
        <section className="animate-fade-up mt-6" style={{ animationDelay: '120ms' }}>
          <h2 className="text-sm font-extrabold tracking-wider text-white/60 uppercase">{t.yourCrew}</h2>
          <div className="no-scrollbar -mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-5 sm:px-0">
            {ROLE_META.map((r) => {
              const count = state.tasks.filter((x) => x.role === r.id && x.status !== 'done').length
              const active = role === r.id
              return (
                <button key={r.id} onClick={() => { setRole(r.id); setFilter(r.id) }}
                  className={`w-40 shrink-0 rounded-3xl p-4 text-left ring-1 backdrop-blur transition sm:w-auto ${active ? 'bg-white/[.12] ring-fuchsia-400/60' : 'bg-white/[.05] ring-white/10 hover:bg-white/[.09]'}`}>
                  <span className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br ${r.bar} text-sm font-extrabold shadow-lg`}>{r.icon}</span>
                  <span className="mt-2.5 block font-extrabold">{lang === 'ha' ? r.ha : r.en}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-white/55">{lang === 'ha' ? r.descHa : r.descEn}</span>
                  <span className="mt-2 inline-block rounded-full bg-white/8 px-2 py-0.5 text-[11px] font-bold text-white/65 ring-1 ring-white/10">{count} {t.todo.toLowerCase()}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* New task */}
        <section className="animate-fade-up mt-5 rounded-3xl bg-white/[.06] p-5 ring-1 ring-white/10 backdrop-blur" style={{ animationDelay: '180ms' }}>
          <h2 className="text-base font-extrabold">{t.addTask} · <span className="text-fuchsia-300">{lang === 'ha' ? roleMeta(role).ha : roleMeta(role).en}</span></h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
            <input className={inputCls} value={title} maxLength={MAX_TITLE} placeholder={t.title}
              onChange={(e) => setTitle(e.target.value)} aria-label={t.title} />
            <select className={`${inputCls} sm:w-44`} value={role} onChange={(e) => setRole(e.target.value as RoleId)} aria-label="Agent">
              {ROLE_META.map((r) => <option key={r.id} value={r.id} className="bg-[#1a1033]">{lang === 'ha' ? r.ha : r.en}</option>)}
            </select>
          </div>
          <textarea className={`${inputCls} mt-3 min-h-24 resize-y`} value={prompt} maxLength={MAX_PROMPT}
            placeholder={t.prompt} onChange={(e) => setPrompt(e.target.value)} aria-label={t.prompt} />
          <p className="mt-1.5 text-[11px] text-white/40">≈ {estimateTokens(prompt).toLocaleString()} tokens · {formatNaira(usdToNaira(calcCostUsd(estimateTokens(prompt), 300, s.inputPricePer1M, s.outputPricePer1M), s.usdToNgn))} est. {isDemo ? '(demo: ₦0)' : ''}</p>
          <p className="mt-3 text-xs font-bold tracking-wide text-white/50 uppercase">{t.templates}</p>
          <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-1">
            {TEMPLATES.filter((x) => x.role === role).map((tpl) => (
              <button key={tpl.title} onClick={() => { setTitle(tpl.title); setPrompt(tpl.prompt) }}
                className="shrink-0 rounded-full bg-white/8 px-3.5 py-1.5 text-xs font-bold ring-1 ring-white/12 hover:bg-white/15">
                {tpl.lang === 'ha' ? 'HA · ' : 'EN · '}{tpl.title}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={addTask} className="rounded-2xl bg-gradient-to-r from-violet-600 via-pink-600 to-amber-500 px-5 py-3 text-sm font-extrabold shadow-lg shadow-pink-900/40">＋ {t.add}</button>
            <button onClick={() => void runAll()} disabled={stats.todo === 0}
              className="rounded-2xl bg-white/10 px-5 py-3 text-sm font-extrabold ring-1 ring-white/15 disabled:opacity-40">▶ {t.runAll} ({stats.todo})</button>
          </div>
        </section>

        {/* Board controls */}
        <div className="mt-7 flex flex-wrap items-center gap-2">
          <h2 className="mr-1 text-sm font-extrabold tracking-wider text-white/60 uppercase">{t.board}</h2>
          <button onClick={() => setFilter('all')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 ${filter === 'all' ? 'bg-white text-[#1a1033] ring-white' : 'bg-white/5 text-white/65 ring-white/12'}`}>{t.allRoles}</button>
          {ROLE_META.map((r) => (
            <button key={r.id} onClick={() => setFilter(r.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 ${filter === r.id ? 'bg-white text-[#1a1033] ring-white' : 'bg-white/5 text-white/65 ring-white/12'}`}>
              {lang === 'ha' ? r.ha : r.en}
            </button>
          ))}
          <input className={`${inputCls} ml-auto w-44`} value={query} placeholder={t.search}
            onChange={(e) => setQuery(e.target.value)} aria-label={t.search} />
          {stats.done > 0 && (
            <button className="rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-bold text-rose-200 ring-1 ring-rose-400/30"
              onClick={() => {
                if (!window.confirm(t.confirmClear)) return
                setState((st) => ({ ...st, tasks: st.tasks.filter((x) => x.status !== 'done') }))
              }}>{t.clearDone}</button>
          )}
        </div>

        {/* Board */}
        <section className="mt-4 grid items-start gap-4 md:grid-cols-3">
          {columns.map((col) => {
            const list = visible.filter((x) => x.status === col.id)
            return (
              <div key={col.id} className="rounded-3xl bg-white/[.04] p-3 ring-1 ring-white/8">
                <h3 className="flex items-center gap-2 px-1.5 py-1 text-sm font-extrabold">
                  <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} /> {col.label}
                  <span className="ml-auto rounded-full bg-white/8 px-2 py-0.5 text-xs font-bold text-white/60">{list.length}</span>
                </h3>
                <div className="mt-2 space-y-3">
                  {list.length === 0 && <p className="px-1.5 py-4 text-center text-sm text-white/35">{t.empty}</p>}
                  {list.map((task) => {
                    const r = roleMeta(task.role)
                    return (
                      <article key={task.id} className="animate-fade-up overflow-hidden rounded-3xl bg-white/[.07] ring-1 ring-white/10">
                        <div className={`h-1.5 bg-gradient-to-r ${r.bar}`} />
                        <div className="p-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ring-1 ${r.chip}`}>{r.icon} {lang === 'ha' ? r.ha : r.en}</span>
                            {task.sample && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-extrabold text-white/70 ring-1 ring-white/15">{t.sample}</span>}
                            {task.status === 'done' && task.demo && <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-extrabold text-amber-200 ring-1 ring-amber-400/40">{t.demo} · ₦0</span>}
                            {task.status === 'done' && !task.demo && <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[11px] font-extrabold text-emerald-200 ring-1 ring-emerald-400/40">LIVE</span>}
                          </div>
                          <h4 className="mt-2 font-bold break-words">{task.title}</h4>
                          {/* Prompt + output render as plain text only — never HTML (XSS-safe). */}
                          <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap text-white/60">{task.prompt}</p>
                          {task.status === 'running' && (
                            <div className="mt-3 space-y-2" aria-label={t.runningMsg}>
                              <div className="animate-shimmer h-3.5 rounded-full" />
                              <div className="animate-shimmer h-3.5 w-4/5 rounded-full" />
                              <p className="text-xs font-semibold text-fuchsia-200">{t.runningMsg}</p>
                            </div>
                          )}
                          {task.error && task.status === 'todo' && (
                            <p className="mt-3 rounded-2xl bg-rose-500/15 px-3 py-2 text-xs font-semibold break-words text-rose-200 ring-1 ring-rose-400/30">{task.error}</p>
                          )}
                          {task.status === 'done' && task.output && (
                            <>
                              <pre className="mt-3 max-h-72 overflow-auto rounded-2xl bg-black/30 p-3.5 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-white/90 ring-1 ring-white/8">{task.output}</pre>
                              <p className="mt-2 text-[11px] font-semibold text-white/45">
                                {task.promptTokens.toLocaleString()} + {task.completionTokens.toLocaleString()} tokens ·{' '}
                                {task.demo
                                  ? `${formatNaira(usdToNaira(task.costUsd, s.usdToNgn))} would-be · ₦0 actual`
                                  : `${formatNaira(usdToNaira(task.costUsd, s.usdToNgn))} (${formatUsd(task.costUsd)})`}
                              </p>
                            </>
                          )}
                          <div className="mt-3.5 flex flex-wrap gap-2">
                            {task.status !== 'running' && (
                              <button onClick={() => void runTask(task)}
                                className="rounded-xl bg-gradient-to-r from-violet-600 to-pink-600 px-4 py-2 text-sm font-extrabold shadow-md shadow-pink-900/40">
                                ▶ {task.status === 'done' ? t.rerun : t.run}{isDemo ? ` (${t.demo})` : ''}
                              </button>
                            )}
                            {task.status === 'done' && task.output && (
                              <button className="rounded-xl bg-white/8 px-3.5 py-2 text-sm font-bold ring-1 ring-white/12"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(task.output).catch(() => {})
                                  setCopiedId(task.id)
                                  window.setTimeout(() => setCopiedId(''), 2000)
                                }}>{copiedId === task.id ? t.copied : t.copy}</button>
                            )}
                            {task.status !== 'running' && (
                              <button className="ml-auto rounded-xl px-3 py-2 text-sm font-bold text-rose-300/80 hover:bg-rose-500/15"
                                onClick={() => setState((st) => ({ ...st, tasks: st.tasks.filter((x) => x.id !== task.id) }))}>{t.del}</button>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </section>

        <footer className="mt-10 text-center text-xs leading-relaxed text-white/40">
          <p>{t.footer}</p>
          <p className="mt-1">No account · No tracking · Your key never leaves this browser except to your own endpoint</p>
        </footer>
      </div>
    </div>
  )
}
