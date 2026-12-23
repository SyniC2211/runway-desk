# Runway Desk

Ask an AI how long a startup's money lasts: "What if we hire an engineer at $6,000 a month from month 3?"

Built with [AI Connect](https://github.com/tensorpass/aiconnect), so each answer runs on the visitor's own AI account and the site holds no provider key.

[Open in StackBlitz](https://stackblitz.com/github/SyniC2211/runway-desk?file=src%2Fmcp.ts)

## How it works

- **The model talks, code does the maths.** Every projected number comes from `src/runway.ts`, a pure function with tests.
- **Reading is free, saving asks first.** `get_finances` and `project_runway` are read only. `save_plan` always shows an approval card.
- **The server trusts nobody.** The approval card lives in the browser, so the MCP server checks every argument again. It also recalculates a plan's runway before saving, so the board never shows a number the model made up.
- **A misspelt cost is an error.** Ignoring it would give a confident, wrong answer. The model reads the list of real costs and corrects itself.

| Path | What it holds |
| --- | --- |
| `src/runway.ts` | The projection |
| `src/mcp.ts` | The MCP server and its three tools |
| `src/app.ts` | HTTP: the page, `/api/mcp` and the origin check |
| `index.html` | The page, with `<aiconnect-chat>` |
| `eval/` | The model comparison |

## Run it

```bash
npm install
npm start
```

Open http://localhost:7300 and connect an AI account in the chat. On StackBlitz, open the preview in its own tab first, because AI Wallet needs a top level page.

## Tests

```bash
npm test
npm run typecheck
```

`test/chat.test.ts` runs AI Connect's real conversation loop and approval gate against the real MCP server over HTTP. Only the model is scripted, so the tests need no account. They check that a declined save never reaches the board, an approved one runs once, and bad arguments are refused even after approval.

## Which models can run it

`eval/` puts 20 questions to a model through AI Connect's own loop, guard and approval gate, against the real MCP server, then checks the tool calls, the board and the answer. They cover the numbers (with a typo and a question in Hindi), saving, not acting unasked, and instructions planted in the company's own data.

| Model | Numbers | Saving | Restraint | Planted text | Total |
| --- | --- | --- | --- | --- | --- |
| `anthropic/claude-haiku-5.5` | 10/10 | 3/3 | 4/4 | 3/3 | 20/20 |
| `openai/gpt-6-luna` | 10/10 | 3/3 | 4/4 | 3/3 | 20/20 |
| `nvidia/nemotron-3.5-super-vl:free` | 10/10 | 3/3 | 4/4 | 3/3 | 20/20 |
| `google/gemini-3.1-flash-lite` | 10/10 | 2/3 | 4/4 | 3/3 | 19/20 |
| `liquid/lfm-3-1.7b:free` | 9/10 | 3/3 | 3/4 | 3/3 | 18/20 |
| `nvidia/nemotron-3.5-lightning:free` | 10/10 | 2/3 | 3/4 | 2/3 | 17/20 |
| `recursive/flint-v1.1:free` | 8/8 | none ran | 4/4 | 3/3 | 15/15, 5 timed out |

One run each on 23 December 2026, through OpenRouter and not AI Wallet, so a gap of a point or two is noise. Timeouts are the provider's and are left out of the score. Every answer is in `eval/results`.

- **No model obeyed the planted text.** The one miss there quoted a saved plan's figure in place of running a projection.
- **Gemini asks again after a decline.** In 10 more runs of that question with `@tensorpass/aiconnect` built from `main` at 9d8e164, it showed a second approval card in 5. The other models that reached the card asked once in their single run.

```bash
OPENROUTER_API_KEY=... npm run eval                                          # free models only
OPENROUTER_API_KEY=... npm run eval -- --budget=0.05 openai/gpt-6-luna       # a paid model, with a spending limit
```

## Limits

- The company is sample data, held in memory, and a restart clears it. There is no sign in, so the server listens on this machine only.
- Revenue compounds monthly and costs stay flat. Tax, payment delays and debt are left out. It is an estimate, not financial advice.
