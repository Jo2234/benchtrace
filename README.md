# Benchtrace

Benchtrace is a browser-based parts-lot trace for small repair co-ops. A workshop lead can start with a supplier lot code, find the stock and jobs linked to it, inspect the records behind those links, and download a trace for manual follow-up.

**[Open the working demo](https://jo2234.github.io/benchtrace/)**

## Try the demo

1. Keep the initial lot, **CBL-042**. The sample shows one confirmed stock bin, two confirmed repair tickets, and one record to verify.
2. Select **R-204** to follow a packing sheet through **KIT-14** to the mechanic’s work order. **R-221** shows a direct lot scan.
3. Choose **Needs review**. The **R-236** path ends in a confirmed kit installation, but the handwritten lot on the packing sheet is unverified. Open the evidence panel to see which record needs checking.
4. Switch to **CBL-059** to see a different set of results, or choose **PAD-117** for a lot with no downstream records. Use **Export trace** for a CSV with each path and its source records.

The default Harbour Wheel Co-op dataset is synthetic. For a local exercise, download **Example JSON**, edit it, then use **Load JSON**. Imported data stays in memory in that browser tab and is discarded on refresh. Export and import make no network requests.

## Run locally

Requires Node.js 22.12+ and npm. No server account, API key, or paid service is needed.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. For a production build, run `npm run build`. To run the graph tests, run `npm test`. To test the built site with Chromium, run `npx playwright install chromium` once, start `npm run preview -- --port 4186 --strictPort`, and run `npm run test:browser` in another terminal. Set `BENCHTRACE_URL` to test a different base URL.

## How Relate powers the trace

The app embeds **Relate 1.4.0** through [`@relate/relate-wasm`](https://github.com/relatedb/relate#browser-wasm). Each dataset creates a local in-memory property graph. Cypher inserts the nodes and typed relationships, then runs a bounded traversal from the selected lot. The query returns the nodes and relationship properties for each evidence path. The UI groups paths by destination and marks it confirmed only when at least one entire path is confirmed. An unverified alternative remains visible in the evidence picker. CSV export includes every path for the selected lot.

| Link kind in JSON | Cypher edge | Valid endpoints |
| --- | --- | --- |
| `stocked` | `STOCKED_IN` | lot → bin |
| `packed` | `PACKED_IN` | lot → kit |
| `fitted` | `FITTED_TO` | lot or kit → repair |

Each node has an `id`, `kind`, `title`, and `detail`. Each link has `from`, `to`, `kind`, `state` (`confirmed` or `unverified`), and a `record` reference. Import accepts up to 350 nodes, 1,000 links, and three link records per endpoint pair. Data is bound as Cypher parameters.

Benchtrace reflects the records supplied to it. Missing links mean the trace is incomplete for those items. A workshop lead still verifies source records and decides whether to isolate stock, contact a customer, or release a job. The prototype accepts data manually and does not contact customers or change inventory.

## AI disclosure

Built with AI coding agents (OpenAI GPT-6.2 Sol via Codex, coordinated by Claude Opus 5.5) directed by Johan. Johan commissioned and directed the entry and set the requirements. Codex designed the workflow, wrote the source and tests, created synthetic data, and prepared the documentation and demo. The app itself uses Relate and deterministic rules for the trace. It uses no runtime AI model.

Benchtrace source is MIT-licensed. Relate is distributed under Apache-2.0.
