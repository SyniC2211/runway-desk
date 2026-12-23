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

## Limits

- The company is sample data, held in memory, and a restart clears it. There is no sign in, so the server listens on this machine only.
- Revenue compounds monthly and costs stay flat. Tax, payment delays and debt are left out. It is an estimate, not financial advice.
