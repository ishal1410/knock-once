# KNOCK ONCE: final design spec (round 17, council merge)

Inputs merged: `design-frontend-design.md` (FD), `design-high-end-visual-design.md` (HE), `design-game-ui-design.md` (GU), `design-design-consultation.md` (DC). The repo was read but not edited.

Decided by the `ecc:council` skill (Architect, Skeptic, Pragmatist, Critic) on 2026-12-02. Every ratio below was measured with the WCAG 2.x formula by a Python script run this session. The test and requirement pins quoted below were read from the source this session.

---

## 0. Council verdicts

| # | Conflict | Decision | Vote (A / S / P / C) |
|---|---|---|---|
| C1 | Display font | **Bricolage Grotesque 800**, Home only (masthead and door titles). In-app text is **Atkinson Hyperlegible Next** everywhere. | Bricolage 3-1 (Skeptic: IM Fell). Atkinson 4-0. |
| C2 | Background | **Plum velvet `#26142B`** with mahogany `#4A2219` surfaces. No orbs, no grain, no gradients on `html`/`body`. | 3-1 (Pragmatist: warm near-black `#100B08`). |
| C3 | Jack pumpkin | **Five-lobe silhouette, `BODY_FRACTION` stays 0.72.** The 0.62 ellipse is rejected. | 4-0 |
| C4 | Home layout | **Left masthead, two door cards and one scan-speed item, in linear scan.** Bento, mini-scans, screenshot previews and nav are rejected. | 4-0 |
| C5 | Jack tools | **Left rail. Req 12.6 is amended in the same change and gets a new pinning test.** | 3-1 (Pragmatist: keep the top row). |
| C6 | Highlight motion | **Instant jump (0 ms).** No glide and no candle-pool element. | 4-0 |
| C7 | Press pulse | **Verdigris `#6FD0BC` fill, Ink text and a dashed Ink ring. No scale.** White-hot is rejected. | Verdigris 4-0. No-scale 3-1 (Critic: scale 0.97). |
| C8a | ETAOIN letters, pain-first phrases | **Rejected.** A–Z order and Yes/No-first stay. | 4-0 |
| C8b | "Home" item in both apps | **Accepted.** It is placed last in scan order, and the RT sentence persists in `sessionStorage`. | 4-0 |

**Why the dissents lost:**
- **C1 (IM Fell).** The Critic said distressed letterforms are hard to read for the low-vision audience. Bricolage also stays inside the two-font budget all four agreed on.
- **C2 (near-black).** It gives only slightly more contrast (Candle on velvet 13.87 vs 15.73 on near-black). Plum plus pumpkin orange is the identity cue, and FD flagged near-black plus orange as the generic Halloween default.
- **C5 (top row).** Kiro Implementation is scored on spec-to-code traceability. A visible amendment to Req 12.6 plus a test counts as evidence of that, not as churn. The rail also grows the canvas by about 15% and makes tool targets about 3x larger.
- **C7 scale.** Scale is a vestibular risk on every press, for hours a day (GU D11). The dashed Ink ring gives the luminance cue the Critic wanted, because Ink on Verdigris measures 10.36:1.

**Proposal claims the council found wrong:**
- GU said "No test hard-codes 0.72". That is false: `apps/jack/app.test.ts:316-319` expects `left:112px` and `width:576px`.
- FD said Candle `#FFCC33` vs flesh = 1.87:1. The measured value for any yellow vs the current flesh `#F2780D` is ≤ 2.26:1, so all three yellow candidates fail Req 12.4 there.
- GU used a planchette as the row marker. It is dropped: Req 12.7 and the project ban apply to every screen.
- HE's `kit/theme.css` approach cannot work. All three style tests read only each page's inline `<style>`, and Jack's background test needs a literal hex value, not `var(--void)`.

---

## 1. Hard constraints (read from source; every step must keep these green)

| Pin | Where | Rule |
|---|---|---|
| Jack tool label size | `apps/jack/style.test.ts:32` | The rule `#tools [data-scan-action]` must set `font-size` to at least **32px**, written as a literal px value (not vh, not `clamp()`). |
| Jack status size | `style.test.ts:37` | `#status` must set `font-size` to at least **32px**, as a literal px value. |
| Jack highlight outline | `style.test.ts:42` | The exact selector `[data-scan-active="true"]` must have an `outline` of at least **6px**. |
| Jack background | `style.test.ts:47-49` | The `html` (or `body`) rule must contain `background: #RRGGBB` with luminance ≤ 0.05. It must be a literal hex. |
| Banned words | `style.test.ts:53-56` | The whole Jack HTML file, comments included, must not contain `ouija`, `spirit board`, `planchette` or `talking board`. |
| Jack pulse rules | `apps/jack/pulse-style.test.ts:17-39` | There must be a `[data-scan-pulse="true"]` rule for each of `#overlay [data-scan-action]`, `#overlay [data-scan-group]`, `#tools [data-scan-action]` and `#tools`. Each rule needs `background` plus `outline` or `box-shadow`. Each must come after the last rule that contains `data-scan-active`. |
| RT text bar | `apps/rapping-table/style.test.ts:24` | The exact selector `#text-bar` must have `font-size` ≥ 6vh. |
| RT items | `style.test.ts:29` | The exact selector `[data-scan-action]` must have `font-size` ≥ 3vh. |
| RT banner | `style.test.ts:34` | The exact selector `#spoken-banner` must have `font-size` ≥ 8vh. |
| RT scan rules exist | `style.test.ts:39-40` | Both `[data-scan-active="true"] {` and `[data-scan-pulse="true"] {` must be present. |
| Jack grid geometry | `app.test.ts:316-319` | Pins `BODY_FRACTION` 0.72 through `left:112px` and `width:576px`. |
| Jack render tests | `render.test.ts:31-34, 72-85, 87-93` | Cells are classified by fillStyle prefix: `hsla(` = halo, `hsl(48,` = lit cell, `hsl(20,` = dark cell. Two draws must produce **identical call lists**. The test asserts **zero reads** of `fillStyle`. |
| Overlay alignment | `overlay-align.test.ts` | Each carved cell must be exactly one `fillRect` in `hsl(20, 40%, 6%)`. |
| Mode label | `app.test.ts:145-158` | The text must stay exactly `Mode: Carve` / `Mode: Uncarve`. **Do not rename it.** |
| RT order | RT Req 2.2-2.5, `layout.test.ts:35,46-63`, `app.test.ts:78-105` | Rows and letters stay in their current order. |
| Jack Req 12.1 | requirements.md l.222 | Flesh must be hue 20-35, saturation ≥ 80%, lightness 40-60%. |
| Jack Req 12.2 | l.223 | Tool labels and status text must be ≥ 7:1. **No opacity dimming on Jack tools** (0.7 opacity takes Bone on Mahogany to 6.72). |
| Jack Req 12.4 | l.225 | Highlight must be hue 40-55, lightness ≥ 60%, ≥ 6px, and ≥ 3:1 vs the flesh and the page background. |
| Lint | `kit/lint.test.ts` | No pointer, mouse, touch or drag listeners in `apps/**/*.ts` (that includes the new `apps/home/`). |

---

## 2. Tokens

### 2.1 Colour (measured)

| Token | Hex | Role | Key ratios |
|---|---|---|---|
| `velvet` | `#26142B` | Page background on all 3 screens (lum 0.0109) | Bone 13.96, Candle 13.87 |
| `mahogany` | `#4A2219` | Idle tiles, doors, tool tiles | Bone 11.08, Candle 11.01 |
| `ink` | `#1B0A17` | Text bar fill; text on Candle and Verdigris | on Candle 15.31, on Verdigris 10.36 |
| `bone` | `#F2E6CF` | All idle text | on ink 15.42 |
| `muted` | `#CDBBA5` | Hints, placeholder, "Said" label | on velvet 9.24, on ink 10.20 |
| `line` | `#9A8268` | Idle tile borders (UI ≥ 3:1) | vs velvet 4.74, vs mahogany 3.76 |
| `brass` | `#B8893A` | Text-bar border only | vs velvet 5.49 |
| `candle` | `#FFE680` | **The scan light only.** hsl(48,100%,75%) | vs Ember flesh **3.28** (the only candidate that passes Req 12.4), vs velvet 13.87 |
| `verdigris` | `#6FD0BC` | Press pulse only | vs Candle 1.48, so it always gets the dashed Ink ring |
| `ember` | `#CB5E0B` | Jack flesh, hsl(26,90%,42%), inside Req 12.1; Speak border | vs velvet 4.23 |
| `urgent` | `#7A1C12` | Fill for "I am in pain" and "Please call someone" only | Bone 8.49, Candle 8.43 |
| `urgent-line` | `#C2412E` | Border of those two tiles | |
| `night` | `#120810` | Jack page and canvas background while lit (lum 0.0034) | Bone 15.91, Candle 15.81 |

**Rules:**
- **Light rule.** `candle` appears only on `[data-scan-active]` states. No idle element is yellow or cream.
- **Pulse rule.** `verdigris` appears only on `[data-scan-pulse]`.
- **Urgent rule.** `urgent` is used on exactly two tiles.
- **No glow on chrome** in RT and Home. Jack keeps one glow on the scan highlight (Req 12.4 says "candle-glow") and the lit halo.

### 2.2 Type

- **Atkinson Hyperlegible Next** (`@fontsource-variable/atkinson-hyperlegible-next`; `npm view` this session: 5.3.0, `OFL-1.1`) sets every word inside the apps and Home body copy.
- **Bricolage Grotesque** (`@fontsource-variable/bricolage-grotesque`; `npm view`: 5.3.0, `OFL-1.1`) is weight 800 for Home masthead and door titles only.
  - Use `font-variation-settings: 'wdth' 75, 'opsz' 96` only if the installed package ships those axes. Kiro checks the package's CSS files after install. If they are missing, use plain wght 800 and do not add another font.
- **Loading.** Import both packages in each page's entry `main.ts` so Vite bundles the woff2 files. There is no CDN, because an AAC device must work offline. Fallback stack: `Verdana, "Segoe UI", sans-serif`.
- **Licence shipping.** Copy each package's `LICENSE` to `public/licenses/OFL-atkinson-hyperlegible-next.txt` and `public/licenses/OFL-bricolage-grotesque.txt` so they ship in `dist/`.
- **Banned.** Clash Display (ITF FFL forbids repository distribution, per HE §2a), Creepster, Nosifer, IM Fell and Geist.
- **Text style.** Sentence case everywhere. No eyebrows, no all-caps, no arrows in labels.

| Use | Size | Weight |
|---|---|---|
| Home masthead | 13vh, line-height .9, letter-spacing -0.02em | Bricolage 800 |
| Home door title | 7vh | Bricolage 800 |
| Home body / hint | 3.2vh / 2.6vh | Atkinson 400 |
| RT text bar | **7.6vh** | 400 |
| RT banner | **9vh** | 700 |
| RT phrase / control | **4.4vh** (base `[data-scan-action]` rule) | 700 |
| RT letter | 6.5vh | 700 |
| Jack tool | **36px** literal | 700 |
| Jack status | **32px** literal | 400 |

### 2.3 Shape, space, motion

- **Radius.** Tiles 1.2vh (Jack 12px). Text bar and banner 1.2vh. Home doors 2.4vh. Row frames 1.8vh.
- **Spacing.** Gaps 1.2vh. Outer padding 2vh (Home: 6vw sides). Every screen is exactly 100vh with `overflow:hidden`.
- **Depth.** Flat. The only shadows are the pumpkin's floor shadow (drawn on the canvas) and Jack's highlight glow.
- **Motion.**
  - The scan highlight jumps with 0 ms and no transition.
  - Row dimming is an opacity change over 120 ms ease-out.
  - The pulse is a colour swap with no transform.
  - Jack Light switches the background instantly.
  - `@media (prefers-reduced-motion: reduce)` removes the 120 ms opacity transition and the text-bar caret blink.

### 2.4 Shared scan states (written inline in every page's `<style>`, with literal values)

| State | Look |
|---|---|
| Row active | 0.6vh `candle` border, `rgba(255,230,128,.12)` wash. Other rows `opacity:.7` (RT and Home only; not Jack tools). |
| Item active | `candle` fill, `ink` text, bold, 0.5vh `bone` outline at 0.3vh offset. **No scale.** |
| Pulse | `verdigris` fill, `ink` text, 0.6vh **dashed** `ink` outline at -0.9vh offset. No transform. Always placed last in the stylesheet. |

Tokens may also live as `:root` variables in a new `kit/tokens.css` imported from each `main.ts`. **However, every property a test parses must be written as a literal**: `background:#26142B` on `html,body`; px sizes in Jack; vh sizes on the exact RT selectors.

---

## 3. Home: "the parlour door" (step 1, the single approval screen)

```
+--------------------------------------------------------------+
| Knock once                       (Bricolage 800, 13vh, bone)  |
| Talk and play with one switch.   (Atkinson 3.2vh, muted)      |
|                                                               |
| +---------------------------+  +---------------------------+  |
| |  [SVG: speech bubble over |  |  [SVG: five-lobe pumpkin, |  |
| |   three phrase tiles]     |  |   carved face, lit]       |  |
| |  Rapping Table            |  |  Jack                     |  |
| |  Spell it, say it aloud.  |  |  Carve a pumpkin, light it|  |
| +---------------------------+  +---------------------------+  |
| [ Scan speed: Normal ]                                        |
| Press Space, Enter or your switch when the light is on what   |
| you want.                         (2.6vh, muted)              |
+--------------------------------------------------------------+
```

**Layout**
- `main` is a grid with `grid-template-rows: auto auto 1fr auto auto`, left-aligned, padding 4vh 6vw.
- The doors sit in one row with `grid-template-columns: 1fr 1fr` and a 2vw gap, about 52vh tall.
- Door style: `mahogany` fill, 0.3vh `line` border, 2.4vh radius.
- Door contents: inline SVG in the top 60%, title (7vh) and one line (3.2vh) below.

**Art**
- Each SVG uses at most about 10 shapes and `stroke="currentColor"`, so the art turns Ink when the door is active.
- The Jack art reuses the lobe proportions from §5.3.
- No letter, arc, board, sun/moon or pointer imagery.

**Scan-speed item**
- A pill (mahogany, 4.4vh Atkinson 700) labelled `Scan speed: Normal`.
- Each knock cycles **Normal 1000 → Slow 1500 → Slower 2000 → Normal**.
- **It never goes faster than 1000 ms.** Both the Skeptic and the Critic flagged that a fast setting could lock a switch user out.
- The choice is stored in `localStorage['knock.dwell']`, and the door links become `./apps/<app>/?dwell=<ms>`. The kit already reads `?dwell` (`kit/registry.ts:56`).

**Scan**
- `mountScanner({ mode: 'linear', rows: [{ id: 'home', items: [rt, jack, speed] }] })` starts immediately, with no press-to-start gate.
- The door actions run `location.assign(href)`. The navigate function is injected so tests can stub it.

**States** (follow §2.4)
- Active door: whole card `candle`, title and art Ink, 0.8vh `bone` outline at 0.4vh offset.
- Pulse: Verdigris, then navigate.
- Idle items dim to 0.7 opacity while another item is active.

**Portrait** (`max-aspect-ratio: 3/4`): the doors stack, each about 30vh, and stay in the same single linear row.

**Files**
- `index.html`: markup plus inline `<style>`, script `./apps/home/main.ts`.
- `apps/home/home.ts`: pure functions `nextDwell(ms)` and `doorHref(path, ms)`.
- `apps/home/main.ts`: font imports and the mount.
- Tests: `apps/home/home.test.ts` and `apps/home/style.test.ts`.

**Approval gate.** Build Home, take screenshots at 1440x900 and 1280x720 with the first door active, run the full test suite, then **stop for approval** before step 2.

---

## 4. Rapping Table: "the séance table" (CSS-only, DOM untouched)

```
+--------------------------------------------------------------+
| Knock to start typing▌             (plaque: ink, brass, 7.6vh)|  <- banner overlays this same cell when speaking
+--------------------------------------------------------------+
| [Yes] [No] [I am in pain] [I'm thirsty] [Please call someone] |  phrases, flex 1.3
| [      Speak (flex 2)      ] [ Delete ] [ Clear ]             |  controls
| A  B  C  D  E  F                                              |
| G  H  I  J  K  L                                              |
| M  N  O  P  Q  R                                              |
| S  T  U  V  W  X                                              |
| Y  Z  [ Space (flex 2) ]                                      |
| [ Home ]                                  (step 5 only)       |
+--------------------------------------------------------------+
```

**Page grid.** `#app` is a grid with `grid-template-rows: 12vh 1fr`. `#text-bar` and `#spoken-banner` share `grid-area: 1 / 1`, so the banner covers the bar instead of pushing the board down. This removes today's 11vh layout shift in the middle of a scan.

**`#text-bar`**
- `ink` fill, 0.4vh `brass` border, `font-size: 7.6vh`, `bone` text.
- A Candle block caret 0.5em wide that blinks at 1 Hz, with no blink under reduced motion. Candle on Ink is allowed here because it marks the writing point, and it is the only non-scan use.
- Empty state (`[data-empty="true"]`): `muted`, upright (remove the italic), text "Knock to start typing".
- Long text keeps the newest characters visible.

**`#spoken-banner`**
- `mahogany` fill, 0.4vh `bone` border, `font-size: 9vh`, bold `bone` text.
- A `::before` label "Said" in `muted` at 2.2vh.
- It is **not yellow** (light rule).

**Phrases row** (`[data-scan-group="phrases"]`, `flex: 1.3`)
- Mahogany tiles, 0.3vh `line` border.
- `[data-scan-action="phrase-pain"]` and `[data-scan-action="phrase-call"]` use `urgent` fill and an `urgent-line` border.
- "Please call someone" gets `font-size: 3.8vh; text-wrap: balance`.

**Controls row**
- `[data-scan-action="speak"]`: `flex: 2`, mahogany fill, 0.4vh `ember` border, bold.
- Delete and Clear: `velvet` fill, `line` border, weight 400.

**Letter rows**
- `[data-scan-group^="letters-"] [data-scan-action]` is set at 6.5vh bold on mahogany.
- `[data-scan-action="letter-space"]` gets `flex: 2`.
- Straight rows only, no arc.

**Base rule.** `[data-scan-action] { font-size: 4.4vh; ... }` must stay as the exact selector the test reads.

**Scan states**
- Follow §2.4.
- Dimming: `#rows:has([data-scan-active="true"]) > [data-scan-group]:not([data-scan-active="true"]):not(:has([data-scan-active="true"])) { opacity: .7 }`.
- Measured: Bone on mahogany at 0.7 = 6.72. That is fine here, because RT Req 10 sets only 3:1 for highlight vs idle.
- Remove the old `transform: scale(1.04)` pulse, the cyan pulse and the `#262a35`/`#4a5060` slate colours.

---

## 5. Jack: "the porch at night"

### 5.1 Layout (rail; Req 12.6 amended)

```
+----------------+---------------------------------------------+
| (eye)   Eyes   |                                             |
| (mouth) Mouth  |           curled stem                       |
| (knife) Mode:  |      ( five-lobe ribbed pumpkin )           |
|         Carve  |      (  10x10 grid inside, 0.72 )           |
| (arrow) Undo   |                                             |
| (flame) Light  |                                             |
| (disk)  Save   |        Eyes carved.      (status 32px)      |
| (door)  Home   |  <- step 5 only                             |
+----------------+---------------------------------------------+
```

**Grid**
- `#app { display:grid; grid-template-columns: minmax(300px, 26vw) 1fr; grid-template-rows: 1fr auto; gap: 16px; padding: 16px; height: 100vh }`.
- `#tools` spans both rows in column 1: `flex-direction: column` with each tool `flex: 1`. DOM order and scan order are unchanged.
- `#stage` sits in column 2, row 1. `#status` sits in column 2, row 2, centred.

**Square canvas**
- `#stage { container-type: size }` and `#pumpkin { width: min(100cqw, 100cqh); height: auto; aspect-ratio: 1/1; background: #26142B }`.
- Do not use `object-fit` (DC: it makes the overlays drift).

**Realign on resize.** Add `#overlay` (or `#stage`) to the existing ResizeObserver at `app.ts:292-296` so the overlays realign when the stage width changes.

**Portrait** (`orientation: portrait`): tools go back to a top row with `grid-template-columns: 1fr; grid-template-rows: auto 1fr auto`.

**Req 12.6 amendment** (edit `.kiro/specs/jack/requirements.md` l.227 in the same change):
> "THE Jack SHALL size the Pumpkin_Canvas to fill the page height beside the Tools_Row (a vertical rail in landscape; a top row in portrait), so that at a 1280 x 720 viewport no scrollbar appears and the Tools_Row and the whole Pumpkin_Canvas are fully visible."

Update `design.md`/`tasks.md` references to match.

### 5.2 Tools and status

**Tool tiles: `#tools [data-scan-action]`**
- `font-size: 36px`, weight 700, `bone` on `mahogany`, 3px `#9A8268` border, 12px radius.
- A 44px inline-SVG line glyph on the left, from a CSS `::before` mask or an inline SVG added in `makeAction`. Prefer CSS masks keyed on `[data-scan-action="undo"]` etc., so no TS change is needed.
- **Remove `text-shadow`.**
- `white-space: normal; line-height: 1.05`, so `Mode: Uncarve` wraps to two lines inside the rail instead of being clipped. The label text stays unchanged (tests pin it).

**Tool states**
- Active: `candle` fill, `ink` text (15.31:1, passes Req 12.2).
- Pulse: §2.4 Verdigris (Ink on it 10.36:1).
- **No opacity dimming.**

**`#status`**
- `font-size: 32px`, `bone` on velvet (13.96:1), `role="status"` kept, `white-space: nowrap`.
- On a successful save, show "Saved jack.png" (GU found that a success currently clears the status). Optional, only if `app.test.ts:222-275` allows it; otherwise skip.

### 5.3 Pumpkin renderer (`render.ts`)

**Geometry.** `pumpkinBody()` and `BODY_FRACTION = 0.72` stay unchanged. With S = grid size (576 on the 800px canvas), draw five vertical ellipses centred on the grid centre:

| Lobe | centre x | half-width | half-height |
|---|---|---|---|
| outer (×2) | ±0.417 S | 0.226 S | 0.582 S |
| inner (×2) | ±0.208 S | 0.226 S | 0.582 S |
| centre | 0 | 0.234 S | 0.599 S |

Re-checked by script this session: every grid-edge point lies on flesh, the widest extent is 370.4px (the half-canvas is 400), and 55px is left above for the stem.

**Draw order** (fixed, so repeated draws produce identical call lists):
1. Background `fillRect`.
2. Halo, if lit.
3. Floor shadow ellipse.
4. Stem.
5. Outer lobes, then inner lobes, then the centre lobe.
6. Rib seams.
7. Cells.

**Colours** (hsl strings must avoid the test prefixes `hsl(20,`, `hsl(48,` and `hsla(`):

| Constant | Value | Notes |
|---|---|---|
| `PUMPKIN_BODY` | `'hsl(26, 90%, 42%)'` | = `ember`. Req 12.1 OK. Candle vs this = 3.28 |
| `PUMPKIN_RIB` | `'hsl(25, 91%, 34%)'` | Lobe seams, as 3px strokes or thin ellipses |
| `PUMPKIN_STEM` | `'hsl(88, 44%, 29%)'` | A curl drawn with `quadraticCurveTo` + `fill`/`stroke` |
| `FLOOR_SHADOW` | `'hsl(290, 40%, 7%)'` | Opaque. **Never** `hsla(` |
| `BACKGROUND` | unlit `'hsl(287, 37%, 12%)'` (= velvet); lit `'hsl(312, 38%, 5%)'` (= night) | Must match the page so no dark square shows |
| `CELL_DARK`, `CELL_BRIGHT`, `CELL_CORE` | Unchanged | One `fillRect` per cell |
| `HALO_LAYERS` | Same `hsla(...)` strings | Drawn as concentric **ellipses** around the silhouette instead of rects |

- **`DrawTarget`** is widened to add `beginPath | ellipse | fill | stroke | moveTo | quadraticCurveTo | closePath` plus `strokeStyle: string; lineWidth: number`.
  - No `createRadialGradient` and no `shadowBlur`, because `fillStyle` stays a string type.
  - No randomness inside `drawPumpkin`. Any flicker happens outside it, and it is optional.
- **Lit payoff.** `app.ts` sets `document.body.dataset.lit = 'true'|'false'` on toggle. The CSS rule `body[data-lit="true"] { background: #120810 }` switches instantly. The canvas background switches in the same frame because it is drawn from `state.lit`.

### 5.4 Scan highlight on the canvas overlay

- **Base rule** (the tested selector):

  ```css
  [data-scan-active="true"] {
    outline: 8px solid #FFE680;
    outline-offset: -4px;
    box-shadow: 0 0 0 3px #1B0A17, 0 0 24px 4px rgba(255, 230, 128, .55);
  }
  ```

  - Candle vs flesh is 3.28 (passes Req 12.4).
  - The hard 3px Ink ring keeps the frame visible on lit cells, where any yellow vs `hsl(48,100%,70%)` is about 1.1.
- `#overlay [data-scan-group][data-scan-active="true"]`: `background: rgba(255,230,128,.15)`.
- `#overlay [data-scan-action][data-scan-active="true"]`: `background: rgba(27,10,23,.55)`. This previews a carved hole.
- Pulse: the existing four-scope rules are kept, recoloured to Verdigris with a dashed Ink ring, placed after every active rule. They must keep `background` plus `outline`/`box-shadow`.

---

## 6. Build order and tests touched

Rule for every step: run `npm test` before and after. Existing tests are updated, never deleted. At the end of the step, the step's new or updated tests must pass along with the full suite.

| Step | Work | Tests touched |
|---|---|---|
| **0. Fonts and tokens** | `npm i @fontsource-variable/atkinson-hyperlegible-next @fontsource-variable/bricolage-grotesque` (an install, so it needs the user's OK). Add `public/licenses/OFL-*.txt` and `kit/tokens.css`. | None changed. The full suite must stay green. |
| **1. Home (APPROVAL SCREEN)** | §3: `index.html`, `apps/home/{home.ts,main.ts}`. Screenshots at 1440x900 and 1280x720. **Stop for approval.** | **New** `apps/home/home.test.ts`: `nextDwell` cycles 1000→1500→2000→1000 and never goes below 1000; `doorHref` appends `?dwell=`; the mount registers 3 linear items in order rt, jack, speed; a knock on a door calls the injected navigate. **New** `apps/home/style.test.ts`: literal hex background with lum ≤ 0.05, `[data-scan-active="true"]` and `[data-scan-pulse="true"]` rules present with the pulse last, banned words absent. `kit/lint.test.ts` now also covers `apps/home/`. |
| **2. Rapping Table restyle** | §4, CSS only in `apps/rapping-table/index.html`. | `apps/rapping-table/style.test.ts` must pass **unchanged**: text bar 7.6vh ≥ 6, base item 4.4vh ≥ 3, banner 9vh ≥ 8, scan rules present. `app.test.ts` and `layout.test.ts` are untouched (no DOM or order change). |
| **3. Jack layout and CSS + Req 12.6** | §5.1, §5.2, §5.4 CSS. Amend Req 12.6 text. ResizeObserver also observes `#overlay`. | `apps/jack/style.test.ts` and `pulse-style.test.ts` must pass **unchanged** (36px, 32px, 8px, `#26142B` lum 0.0109, banned words). **Add** to `style.test.ts`: "Req 12.6 (amended): `#app` declares `grid-template-columns` (rail) and a portrait media rule puts tools on top". `app.test.ts:292-319` overlay/realign tests stay green; add one assertion if the observer target changes. |
| **4. Jack renderer** | §5.3: lobes, flesh, background, halo ellipses, `DrawTarget` widening, `body[data-lit]`. | **Update the fakes, not the assertions**: `render.test.ts:8-27` `makeFakeCtx` (record the new ops as calls; add `strokeStyle`/`lineWidth` setters that record without being read), `app.test.ts:31-38` `makeFakeCanvas` (new `vi.fn()`s), `overlay-align.test.ts:23-31` (no-op methods). Every existing assertion must stay as written, including `render.test.ts` "identical call lists" and "never reads back", `overlay-align` "one CELL_DARK fillRect per cell", and `app.test.ts:316-319` 112/576. **Add** to `render.test.ts`: body fill `hsl(26, 90%, 42%)` is inside the Req 12.1 range; Candle `#FFE680` vs body ≥ 3:1 (Req 12.4); lit draw uses the `night` background. |
| **5. Home item in both apps** | RT: a new final row `nav` with item `go-home` "Home". The sentence persists in `sessionStorage['knock.sentence']` and is restored on load, guarded when storage is absent. Jack: a seventh tool `go-home` "Home" at the bottom of the rail. Both navigate to `../../` + `location.search` through an injected navigate. **Amend specs**: RT Req 2.2 (row order adds `nav` last); Jack Req 2.3 ("exactly 7 Items … `save`, `go-home`") and 2.5 (6+100 → 7+100 = 107). | Update `apps/rapping-table/app.test.ts:78-88` (row ids add `nav`); add a test that `go-home` calls navigate and that the sentence survives a remount. Update `apps/jack/app.test.ts:81` `TOOL_IDS` (add `go-home`) and `:107-111` (106 → 107); add a navigate test. Check the `kit/scan-engine.reachability` / `return` tests still pass. Re-run `npm run haunt-check` for `reports/jack.json`. |
| **6. Proof** | Screenshots of all 3 screens at 1440x900, 1280x720 and 390x844 (no scroll, no clipped label). Greyscale check that the active item is the brightest block. Emulate `prefers-reduced-motion`. Keyboard-only run: Home → RT → type "hi" → Speak → Home → Jack → Eyes → Light → Save → Home. Then a harsh review. | All suites green. |

**Out of scope this round** (council 4-0): ETAOIN letter order, pain-first phrases, Clear confirmation, candle-pool element, glide, orbs, film grain, bento, Home mini-scan, screenshot previews, Save wordmark, ambient flicker.
