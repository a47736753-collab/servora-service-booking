# Servora — Task 02: Implement booking form

This version extends the approved Task 01 website (original commit `76b503f`) with a functional, responsive **simulated booking form**. Existing pages, styles, animations and contact form are retained.

## Run

Open `index.html` in a browser or start a local server:

```sh
python -m http.server 8000
```

Visit `http://localhost:8000/booking.html` or select Book now from a service card. No dependencies or backend are needed to use the site.

## Task 02 workflow and deliverables

- `data/task2-original/` contains the seven supplied Task 02 inputs and instructions, preserved unmodified.
- I compared the Task 02 CSV and JSON with the Task 01 inputs: all 24 records and five fields match. CSV line endings may differ. No field values are changed.
- Existing `scripts/build_data.py` generates `data/services.js` from the equivalent original Task 01 CSV. Rebuild with `python scripts/build_data.py`.
- `booking.html`, `css/booking.css`, and `js/script.js` provide the new form, service selection, summary, inline errors, error summary, and confirmation. The shared navigation and cards connect to the new page.
- `validation/task2/validation-results.csv` records expected and observed outcomes using the supplied template's six columns; `logic-test-log.txt` is the observed evidence.
- `tests/booking_logic_tests.js` exercises the actual form's validation function in Node.js.
- `tests/booking_tests.py` contains full browser tests for the UI, navigation, accessibility, responsive widths, and screenshot evidence. These have **not been run successfully in the current environment**, which lacks an accessible Chromium executable. Do not interpret historical Task 01 logs as current Task 02 browser evidence.

## Validation rules and decisions

| Field | Rule |
|---|---|
| Service | Must be one of the supplied valid service IDs; each ID is unique. |
| Date | Valid calendar date, today or later, in the user's local calendar. |
| Time | Must match the selected service's single supplied slot; today's elapsed slots are rejected. |
| Fictional name | Required, 2–80 trimmed characters. |
| Fictional email | Required, syntactically plausible, maximum 254 characters. |

Prices remain numbers without invented currency; durations are minutes, time uses 24-hour local format. The supplied dataset does not include dates, so the same listed slot is treated as simulated availability on every allowed date. Name, email and dates are added synthetic fields. The demo does not reserve a service, check real availability, process payments, send emails, save contact data or verify identities. Form contents are not transmitted; contact fields are cleared after confirmation. No real personal data should be entered.

## Reproduce validation

```sh
node tests/booking_logic_tests.js
```

Observed result: **11/11 logic tests passed**. This is not an end-to-end browser test. Static checks also found no duplicate HTML IDs or broken relative page links. For browser evidence, use:

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/booking_tests.py
```

If using a separately installed browser, set the `CHROME_PATH` environment variable to its executable. The browser script writes separate `browser-validation-results.csv`, `browser-test-log.txt`, and screenshots under `validation/task2/evidence/`. Browser tests and the original Task 01 regression suite must be run locally before claiming that the UI is fully verified. Existing Task 01 evidence remains unchanged.

## Original Task 01 README (historical baseline)

The following original README describes the approved baseline, not the current Task 02 functionality. In particular, references to no booking and test results describe the previous version only.

---

# Servora - responsive, accessible, interactive service pages (v2)

Web Development Internship, Task 01: *Build responsive pages - create accessible service pages from supplied data.*

Servora is a **fictional** service marketplace. Every service, price and time on the site comes from the supplied **synthetic** practice data (24 records, 5 fields). No real customers, accounts, credentials or production systems are involved.

## What is in the submission

| Required item | Where |
|---|---|
| Pages | `index.html`, `services.html`, `service-details.html`, `about.html`, `contact.html` |
| Original input files (untouched) | `data/practice-data.csv`, `data/data-dictionary.csv`, `data/mock-input.json` (supplied JSON copy of the same 24 records) |
| Working output | `data/services.js` (generated from the CSV) |
| Validation record | `validation/validation-results.csv` (filled), `validation/validation-template.csv` (original, blank) |
| Evidence | `validation/evidence/` - screenshots, `axe-report.txt`, `test-log.txt` (file://), `test-log-http.txt` (served over HTTP) |
| Reproducibility | this README, `scripts/build_data.py`, `tests/run_validation.py`, `tests/motion_tests.py` |

## What v2 adds (premium interaction layer)

The v1 site was upgraded in place: same pages, palette, data and repo structure; plain HTML, CSS and vanilla JavaScript; no build step, no dependencies. New files: `css/effects.css`, `js/effects.js`, `images/*.svg` (original artwork, no stock photos).

| # | Feature | How it works |
|---|---|---|
| 1 | Scroll animations | `data-reveal` / `data-stagger` attributes, one `IntersectionObserver`; staggered delays via `--i` |
| 2 | Custom cursor | Created only when `(hover: hover) and (pointer: fine)`; states for links, text fields and press; a touch event switches it off |
| 3 | Page transitions | Shared curtain: link click adds `is-leaving`, next page starts with `is-entering`; back/forward (bfcache) handled; works on all browsers, no View Transitions API needed |
| 4 | Animated navbar | Sticky; `is-scrolled` state after 24 px; coral indicator slides under hovered / focused / current link |
| 5 | Magnetic buttons | Primary buttons shift up to 12 px toward the pointer (fine pointers only) |
| 6 | Loading screen | Logo + indeterminate bar, **first visit of a session only**; lifts as soon as data and fonts are ready (font wait capped at 1 s, hard failsafe 2.2 s) |
| 7 | Hover effects | Card lift + animated shadow + pointer spotlight, image zoom on type tiles, animated link underline, button states |
| 8 | Parallax | Hero artwork and selected blocks via one scroll scheduler; mouse-depth on hero cards |
| 9 | Smooth scrolling | CSS smooth anchors, plus eased wheel scrolling for **mouse wheels only** (trackpads, nested scrollers and zoom are left native) |
| 10 | Text reveal | Headlines split into words that slide up |
| 11 | Floating contact button | Fixed, expands on hover / keyboard focus, links to `contact.html`; inside a labelled landmark |
| 12 | Mobile animation | Animated, staggered full-width menu (scroll lock, Esc closes, links leave the tab order when closed); filter panel animates open; links 56 px tall |
| 13 | FAQ accordion | Buttons in headings with `aria-expanded` / `aria-controls`; arrows, Home, End; closed answers are `visibility:hidden` |
| 14 | Animated backgrounds | Slow drifting shapes and a film-grain texture; paused when off-screen |
| 15 | Scroll progress | 3 px coral bar, fixed to the top |

**Safety nets.** All "hidden before reveal" styles hang off an `fx` class that is only added when motion is allowed. With `prefers-reduced-motion: reduce` there is no `fx`, curtain, cursor, parallax or drifting shapes and the marquee becomes a static strip. With JavaScript off, everything is plainly visible. If `effects.js` fails to load, a 4.5 s failsafe removes `fx` so content can never stay hidden. Pointer-dependent effects are off on touch devices.

**Honest scope notes.** The brief asked for image zoom and parallax on "hero images"; no licensed photos were available, so these effects are applied to original SVG illustrations (a 12-hour dial marking the real slots 09:00 / 11:00 / 15:30, duration rings, type artwork).

## How to view it (no install needed)

Open `index.html` in a browser (double-click works), **or** serve the folder:

```bash
python3 -m http.server 8000      # then visit http://localhost:8000/
```

The pages load `data/services.js` with a normal `<script>` tag instead of `fetch()`, which is why they also work from `file://`.

Web fonts (Fraunces, Inter) load from Google Fonts (the only external request). If they are unavailable, the CSS falls back to Georgia / system-ui and the layout still works.

## Original-to-output workflow

```
data/practice-data.csv  (supplied, never edited)
        |   python3 scripts/build_data.py
        v
data/services.js        window.SERVORA_DATA = [ ...24 records... ]
        |   <script> tag on every page
        v
js/script.js            validateRecord() -> valid records are rendered, invalid ones are reported
```

Rules applied by `build_data.py`: `service_id` stays text; `duration_min` and `price` become numbers only when the CSV cell is a clean number, otherwise the raw text is passed through so the website can flag it. Nothing is silently replaced. I confirmed the CSV and `mock-input.json` contain identical records. To rebuild: `python3 scripts/build_data.py`.

## Pages

- **Home** - immersive hero with search, marquee, FAQ and call-to-action, statistics computed from the data, how it works, three featured services, service-type overview.
- **Services** - all 24 services with search (name / reference / slot / numbers), filters (type, slot, duration band, maximum price), sorting, live result count, empty state, and shareable URLs such as `services.html?type=Sample%20C&slot=09:00`.
- **Service details** - `service-details.html?id=SERVICE-0013`: duration, price, slot, comparison with the type average, related services. Unknown, missing or invalid ids show a clear message.
- **About** - brand, accessibility statement, the data rules.
- **Contact** - demonstration form with inline and summary validation. **Nothing is sent or stored.**

## Data rules (validation constraints)

| Field | Rule |
|---|---|
| `service_id` | text `SERVICE-0000`, unique |
| `name` | not empty |
| `duration_min` | whole number, 1-480 |
| `price` | number, 0 or more |
| `available_slot` | 24-hour `HH:MM` |

A record that breaks a rule is **excluded from the list and reported** in a notice that names the record and the broken field. An empty array shows "No services are available yet"; an unreachable data file shows "Service data could not be loaded".

## Assumptions

1. The data dictionary says only that `price` is a "fictional practice value", so **no currency is assumed**. Prices are shown as plain numbers and the site says so.
2. `duration_min` is minutes; `available_slot` is a 24-hour local time. Each service has exactly one slot.
3. "Sample A / B / C" are placeholder names, kept exactly as supplied and treated as three **service types**.
4. **Added fictional copy:** the one-line type descriptions (A "Everyday essentials", B "Flexible picks", C "The full range"), the brand name Servora and the page text are invented presentation content. They live in `js/script.js` (`TYPE_COPY`) and the HTML and do not alter any supplied value.
5. The brief says a full booking system is not required, so there is no booking, login, payment, database or backend. "Ask about this service" links to the demo contact form.

## Accessibility measures

Landmarks and a logical heading order; skip link; keyboard-operable menu (Esc closes), filters and forms; visible high-contrast focus; labelled controls with `aria-invalid` and linked error text; error summary that receives focus; live result count (`aria-live`); link names that are unique ("View details for Sample A, SERVICE-0001"); tap targets of at least 44 px; `prefers-reduced-motion` respected; content works with JavaScript disabled where it is static.
Measured contrast: navy on cream 14.5:1, navy on coral buttons 5.6:1, slate on cream 4.6:1. Soft coral fails as text on cream (2.6:1), so links and small labels use a deeper coral (`#B04A36`, 5.0:1) instead.

## Validation

Run `python3 tests/run_validation.py [base-url]` (needs `pip install playwright` and Chrome; set `CHROME_PATH` if Chrome is not auto-detected). It drives a real browser, computes the expected results independently from `practice-data.csv`, writes `validation/validation-results.csv` and refreshes the screenshots. A test is marked PASS only if the observation matches its expectation. T01-T09 run with reduced motion on; M01-M20 (`tests/motion_tests.py`) run with motion on, plus touch and no-JavaScript contexts.

**Latest run: 30 of 30 tests passed**, both from `file://` (`test-log.txt`) and served over HTTP (`test-log-http.txt`), Google Chrome 159 headless.

| ID | Case | Result |
|---|---|---|
| T01 / T01b | 24 services match the CSV exactly; home statistics | PASS |
| T02 | Empty and missing data | PASS |
| T03 | Invalid duration / price / name / slot | PASS |
| T04 | Layout 320-1366 px: no overflow, menu, filter panel, tap targets | PASS |
| T05 | Search, filter, sort, URL-preset filters, empty state | PASS |
| T06 | All 24 detail pages, unknown id, no id | PASS |
| T07 | Contact form validation | PASS |
| T08 | Keyboard: skip link, filters, focus outline, link names | PASS |
| T09 | axe-core, 16 page states, 0 violations | PASS |
| M01 | Reduced motion turns effects off, content visible | PASS |
| M02 | Loader: first visit only, no fixed delay, failsafe if script fails | PASS |
| M03 | Readable with JavaScript disabled | PASS |
| M04 | Scroll reveal, stagger, word reveal, counters | PASS |
| M05 | Coral progress bar (position, value, painted pixel colour) | PASS |
| M06 | Navbar scroll state and sliding indicator | PASS |
| M07 | Custom cursor on mouse, absent on touch | PASS |
| M08 | Magnetic buttons | PASS |
| M09 | Page transitions, Back button, hash links | PASS |
| M10 | Hover effects | PASS |
| M11 | Parallax and animated backgrounds | PASS |
| M12 | Smooth scrolling, off for reduced motion | PASS |
| M13 | Floating contact button | PASS |
| M14 | FAQ accordion (click, keyboard, hidden panels) | PASS |
| M15 | Animated mobile navigation | PASS |
| M16 | Pointer effects disabled on touch | PASS |
| M17 | Search / filters / chips / test datasets still work with effects on | PASS |
| M18 | Visible focus on 24 tab stops with effects on | PASS |
| M19 | axe-core with all effects enabled, 0 violations | PASS |
| M20 | No script errors; layout shift < 0.1; only Google Fonts requested | PASS |

**Defects found by these tests and fixed (v1):** the sort drop-down did not re-sort (its events never reached the linked form); an error message collapsed on blur and shifted a click target; the test-dataset banner sat outside a landmark.

**Defects found by the v2 tests and fixed:** the floating button was outside any landmark (axe `region`); the static marquee under reduced motion could overflow its strip on narrow screens (contrast failure); the service-details page shifted layout by 0.64 CLS while data rendered, and the services page by 0.13 when summary chips filled in (space is now reserved; both now under 0.1); a decorative dot sat on top of headline text on tablets (now hidden below 1100 px). Several test faults (wrong element measured, timing hooks) were also corrected - those were mistakes in the tests, not in the site, and no threshold was loosened to get a pass.

### Test hooks

Add `?dataset=empty`, `?dataset=invalid` or `?dataset=missing` to a page URL to load synthetic test inputs from `data/test/` (or a non-existent file). A banner is always shown while a test dataset is active.

## Limitations

- Automated checks cover Chrome only (desktop, plus an emulated touch phone). No Safari, Firefox or real-device testing and **no screen-reader run** (NVDA, VoiceOver) was done; automated tools find only part of all accessibility problems.
- Headless tests prove the mechanisms (classes, CSS variables, computed styles, positions, timings), not how the motion *feels*. Please judge pacing in a real browser.
- Google Fonts were unreachable in the test sandbox, so layout shift from font swapping was not measured. The deliberate error-notice states (`?dataset=empty|invalid`) shift more than 0.1 because a message is inserted above the content.
- Smooth wheel scrolling deliberately ignores trackpads and precision wheels, so it only shows with a classic notched mouse wheel.
- No licensed photography: hero / card imagery is original SVG.
- The practice data has one slot per service and no descriptions; the contact form is a demonstration; search is a substring match.

## GitHub Pages

Everything uses relative paths and there is no build step. Push the folder to a repository, then Settings > Pages > "Deploy from a branch" > `main` / root. (`data/services.js` is committed, so Python is not needed to publish.)

## Repository layout

```
index.html  services.html  service-details.html  about.html  contact.html
css/style.css  css/effects.css    js/script.js  js/effects.js    images/ (SVG artwork)
data/                  practice-data.csv  data-dictionary.csv  mock-input.json  services.js  test/
scripts/build_data.py  tests/run_validation.py  tests/motion_tests.py  tests/vendor/axe.min.js (axe-core, MPL-2.0)
validation/            validation-template.csv  validation-results.csv  evidence/
```
