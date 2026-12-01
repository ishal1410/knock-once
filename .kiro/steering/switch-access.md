---
inclusion: always
---

# Switch access rules

- The only input is one switch: keydown of Space or Enter is one press (preventDefault; ignore e.repeat). Nothing else (mouse, touch, hover, drag, arrows, other keys) may be needed for any action.
- Apps register every selectable element with the kit registry, which sets `data-scan-action="<id>"`; rows set `data-scan-group="<id>"` and contain their items. Apps never call `addEventListener` for pointer, mouse, touch or drag events and never set `draggable`.
- Exactly one element has `data-scan-active="true"`. `document.body.dataset.scanStep` (DOM attribute `data-scan-step`) increments on every highlight change.
- URL `?dwell=<ms>` (default 1000) and `?refractory=<ms>` (default 300). No action may need a press faster than dwell. A missed press costs one scan cycle, never progress.
- The kit exposes `window.__knock = { screen, active, step, actions(), run(id), snapshot() }`. `run(id)` applies the action's effect directly; `snapshot()` returns JSON app state. App state lives outside the canvas (state -> render).
- `kit/ghost/ghost.js` is plain JavaScript with no imports because it is injected into any page.
- TS files import siblings with explicit `.ts` extensions so CLIs run with plain node.