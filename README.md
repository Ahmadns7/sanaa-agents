# Sanaa Agents 🤖

**Your AI work crew, on your phone.** *Sanaa* means craft/work in Hausa.

A phone-first, offline-capable AI agent task board built for Nigeria: queue jobs for five specialist agents, run them with **your own** OpenAI-compatible endpoint and key — or try everything first in a clearly-labelled **demo mode** that costs ₦0. English/Hausa throughout, with naira cost tracking so you always know what a run really cost.

No account. No server. No tracking. Your tasks, settings and key never leave your browser, except that a live run goes directly from your browser to the endpoint *you* chose.

Built by **Ahmad Nasir Sadiq, MercuReal Tech Solutions** (Kano, Nigeria). MIT licensed, original code.

## The crew

| Agent | Hausa | Good for |
|---|---|---|
| Coder `</>` | Mai Lamba | Code, bug fixes, small scripts |
| Writer ✎ | Marubuci | Posts, captions, letters, scripts |
| Researcher ◎ | Mai Bincike | Summaries, comparisons, pros & cons |
| Marketer ▲ | Mai Talla | WhatsApp promos, ads, product copy |
| Support ✆ | Mai Taimako | Customer replies, FAQs, polite follow-ups |

Each agent has its own system prompt (Nigerian context, naira, low-data friendly) and ready-made prompt templates in **English and Hausa**.

## Features

- **Task board** — Queued → Running → Done columns, run one task or run the whole queue (sequentially, gentle on data, battery and rate limits), re-run, copy output, search, filter by agent.
- **Demo mode (default)** — no key needed. Runs are simulated on-device, every output is stamped `DEMO · ₦0`, and the tracker shows what it *would* have cost.
- **Bring your own AI** — any OpenAI-compatible `/chat/completions` endpoint: OpenAI, OpenRouter, Groq, Together, or a local model via Ollama/LM Studio (`http://localhost:…` is allowed; everything else must be HTTPS).
- **₦ cost tracker** — per-task tokens + cost, real-spend total in naira and dollars, demo runs counted separately. Prices per 1M tokens and the ₦/$ rate are editable estimates — your provider bill is the source of truth.
- **English / Hausa UI** — one tap switches the whole interface, templates and demo replies.
- **Offline PWA** — installable, works offline after first load (demo mode fully offline; live runs need data, obviously). Small bundle (~80 KB gzipped JS) for expensive-data realities.
- **Backup** — full JSON export/import of tasks + settings. **Your API key is never in a backup** — it lives in a separate browser entry and imports can't smuggle one in.
- Sample tasks are labelled `SAMPLE` / `MISALI` so you can delete them with confidence.

## Your API key & safety

- The key is stored **only in your browser** (`localStorage`), shown masked, with a **Delete key** button. It is sent only as an `Authorization` header to your chosen endpoint — never to us (there is no "us"; there's no backend), never in URLs, never in backups.
- ⚠ Anyone with your unlocked phone/browser can use a saved key. Use a provider key with a **spending limit**, and delete the key on shared devices.
- Endpoint URLs are validated: HTTPS only (except localhost), credentials-in-URL rejected.
- Agent output is rendered as **plain text, never HTML** — a malicious reply can't run script in your browser.
- Imported backups are untrusted input: 2 MB size cap, prototype-pollution keys rejected, every field re-validated and length-capped, unknown fields dropped.
- No real money moves in this app. It only *estimates* what your provider may charge you.

## Quick start

```bash
npm install
npm run dev      # local development
npm test         # unit tests (cost calc, endpoint + import validation)
npm run build    # production build into dist/
```

Or just deploy the `dist/` folder (or `dist.zip`) to any static host — InfinityFree, GitHub Pages, Netlify, Vercel, Cloudflare Pages. No environment variables, no backend.

**To go live:** open ⚙ AI connection & costs → paste your endpoint (e.g. `https://api.openai.com/v1`), model (e.g. `gpt-4o-mini`) and your key → Save key. The banner switches from DEMO to LIVE. Delete the key any time to return to demo mode.

> Note: some providers block browser calls (CORS). If a live run fails with a network error, try a provider that allows browser access (e.g. OpenRouter) or a local model endpoint.

## Tech

React 19 · TypeScript · Vite · Tailwind CSS 4 · zero runtime dependencies beyond React. Pure logic (costs, validation, import/export) lives in `src/lib.ts` and is unit-tested with `node --test`.

## License

MIT © 2026 Ahmad Nasir Sadiq, MercuReal Tech Solutions
