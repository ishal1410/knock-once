# KNOCK ONCE

Talk and play with one switch: a starter kit for one-switch web apps, with two apps built on it.

Live site: https://ishal1410.github.io/knock-once/

## What it is

- `kit/` is the skeleton template: a scan engine (`scan-engine.ts`), switch input (`switch.ts`) and a registry (`registry.ts`). An app registers its rows and items with `mountScanner`, and the kit moves the highlight, handles presses and exposes `window.__knock` for tests.
- `apps/rapping-table/` is a communicator: ready-made phrases, or spell a sentence letter by letter and have it spoken aloud.
- `apps/jack/` is a pumpkin carver: carve cells, stamp eyes and a mouth, light the candle and save the picture.
- `kit/haunt-check/` is a switch-access walker. It opens a built page in a browser, presses only the switch, and reports how many scan steps each action takes and any action it cannot reach.

## Run it

Needs Node.js. `haunt-check` also needs Microsoft Edge installed (it does not download a browser).

```sh
npm ci                 # install
npm run dev            # dev server; open the URL it prints
npm test               # unit and property tests (Vitest, fast-check)
npm run build          # static site in dist/
npm run haunt-check -- <target>   # after npm run build, e.g. apps/jack
```

`haunt-check` options: `--dwell <ms>`, `--ghost` (show the browser and replay the first failure), `--scan-budget <n>`, `--budget-ms <ms>`. It writes a JSON report and exits 1 if any action cannot be reached.

## The one switch

- The only input is a press of Space or Enter. Any switch interface that sends one of those keys works. Held keys do not repeat.
- A light moves through the items. Press when it is on what you want. In both apps the first press picks a row and the second picks an item in that row.
- A missed press costs one trip round the scan, never progress. Nothing has a time limit.
- `?dwell=<ms>` sets how long the light stays on each item (default 1000). `?refractory=<ms>` sets how long presses are ignored after a press (default 300). On Home, the "Scan speed" item picks Normal, Slow or Slower (1000, 1500 or 2000 ms) and passes it to both apps.

## How it was built with Kiro

- `.kiro/specs/` holds the requirements, design and task list for each part, one folder per part (for example `jack/`, `rapping-table/`, `haunt-check/`).
- `.kiro/steering/` holds the project rules every change follows, such as switch-only input and the shell rules.
- `.kiro/hooks/` runs the test suite after file saves.
- `docs/DESIGN.md` is the visual design spec the current look follows.

## License

MIT. See [LICENSE](LICENSE).
