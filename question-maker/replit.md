# Question Maker

A Node.js CLI tool for generating and tracking practice tests/questions.

## Stack
- Node.js 20 (ESM modules)
- Dependencies: `chalk`, `lowdb`, `prompts`
- Entry point: `index.js`

## Project Layout
- `index.js` — main CLI loop
- `src/` — menus and utilities
- `actions/` — individual menu action handlers
- `data.json`, `history.json`, `misc.json` — lowdb data files

## Running
This is an interactive CLI (TUI). It runs as a console workflow:
```
node index.js
```

The "Start application" workflow runs the CLI in console output mode. Since this is not a web app, no port is exposed and no deployment is configured.
