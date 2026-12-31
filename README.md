# Servora — Task 03: Integrate mock API

Servora is a fictional service marketplace built for the SWYNEX Web Development Internship. This version continues the approved Task 02 output (commit `67536e1`), preserving its six pages, original navy/cream/coral design, service search and filters, animations, accessibility controls, and booking form.

## Run locally

**Requirements:** Node.js 18 or newer. No npm dependencies, API keys, database, account, external AI service or paid plan.

```powershell
npm start
```

Open **http://127.0.0.1:8000/** in a browser. Keep the terminal running. Stop with Ctrl+C. In Task 03, use this Node server instead of Live Server or opening the HTML file directly; it serves both the frontend and the API on the same origin. If 8000 is in use, run `$env:PORT="8001"; npm start` and visit port 8001.

## What changed

- The frontend now uses actual asynchronous HTTP `fetch()` calls through `js/api.js` to read services and submit bookings. The catalogue, service detail, and booking pages use the supplied data through the API, not an embedded JavaScript dataset.
- Service pages have loading, empty, invalid-data, missing-data and error states. Demo controls on the Services and Booking pages allow a reviewer to exercise slow or failed requests.
- The booking form still performs client-side validation. A valid form sends only the service ID, date and slot to the server. While pending, the form is locked to prevent repeated submission. Success is displayed only after a valid HTTP booking response. Errors preserve the form and re-enable the submit button.
- A successful simulated booking returns a unique demo reference. The **Check receipt** button retrieves it using its ID.

## API contract

All API JSON responses are synthetic. Error responses contain `error.code`, `error.message` and, when applicable, `error.fields`.

| Method | Route | Success | Purpose |
|---|---|---|---|
| GET | `/api/health` | 200 | Local API status |
| GET | `/api/services` | 200 | Return service array and count |
| GET | `/api/services/:id` | 200 | Return a single service |
| POST | `/api/bookings` | 201 | Create a demo receipt |
| GET | `/api/bookings/:id` | 200 | Retrieve demo receipt |

Example request in PowerShell (the date below is generated seven days from today):

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/services
$booking = @{ service_id="SERVICE-0001"; booking_date=(Get-Date).AddDays(7).ToString("yyyy-MM-dd"); available_slot="11:00" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/bookings -ContentType "application/json" -Body $booking
```

Status codes: 400 missing/invalid input or unsupported scenario, 404 unknown service/receipt, 405 wrong HTTP method, 413 oversized request, 415 incorrect content type, 422 booking constraint violation, and 503 unavailable mock API/dataset. Requests normally wait about 850 ms, or about 3.4 s in slow test mode, to demonstrate loading states.

## Original-to-output workflow

```text
data/task3-original/practice-data.csv  (24 supplied records, unchanged)
             |
             | python scripts/build_api_data.py
             v
data/task3-working/services.json     (separate, generated working copy)
             |
             | server.js — Node.js HTTP mock REST endpoints
             v
js/api.js — Fetch API → js/script.js — validate, render, show response states
```

All seven supplied Task 03 files are preserved in `data/task3-original/`. The four data/validation inputs match Task 02 byte for byte. The generated working JSON exactly matches the supplied mock JSON and retains all five fields. Invalid/missing values are not silently changed. `data/task3-working/invalid.json` contains three supplied records and five explicitly synthetic invalid examples, used only to demonstrate validation. Task 01/02 inputs and evidence remain in their original locations. Rebuild the JSON with `python scripts/build_api_data.py` if needed (Python is not required to run the website).

## Assumptions and limitations

| Field | Documented rule |
|---|---|
| service_id | Text ID, SERVICE- followed by four digits; unique in the catalogue |
| name | Supplied fictional **service** name, non-empty |
| duration_min | Whole minutes, 1–480 |
| price | Non-negative number; currency unspecified |
| available_slot | Supplied 24-hour local time; one per service |
| booking_date | Synthetic added field; valid calendar date, today or later |

The listed slot is treated as simulated daily availability; same-day elapsed time is rejected. The Node server and browser are intended to run on the same local clock. This is a simulation: there is no live availability, payment, real reservation, email delivery, account, or customer database. Only the three non-personal booking fields are accepted by POST; fictional contact name and email remain in the frontend and are cleared after confirmation. The server keeps at most 200 synthetic receipts **in memory**; restarting it clears them. Repeated simulated bookings for a slot are permitted. The server is deliberately local-only, bound to 127.0.0.1; production hosting is outside Task 03.

## Demonstrate response states

Use the built-in expandable test controls, or these routes relative to http://127.0.0.1:8000/:

| Page | Scenario |
|---|---|
| `services.html` | Normal 24 service records |
| `services.html?api=slow` | Delayed service response / loading |
| `services.html?dataset=empty` | Empty list |
| `services.html?dataset=invalid` | Five invalid records reported and excluded |
| `services.html?dataset=missing` | Missing data response |
| `services.html?api=error` | 503 error and Retry action |
| `booking.html?id=SERVICE-0001&booking=slow` | Pending submission / confirmation |
| `booking.html?booking=error` | 503 booking error, no false confirmation |

Test modes are visibly labeled. Use **Normal** or **Use normal API** to return to the regular demo after intentionally simulated failures. For the booking tests, use a future date, the listed time, and fictional name/email only.

## Validation evidence

Run all Task 03 HTTP and DOM-contract tests (no extra libraries):

```powershell
npm test
```

**Observed: 23/23 passed.** The tests use actual local HTTP requests and execute the application's real JavaScript against a minimal DOM contract harness. They cover all 24 supplied data records, normal booking, missing fields, invalid slots/dates, empty/missing datasets, 503 and timeout errors, loading state transitions, duplicate-submit prevention, receipt retrieval, and prevention of personal-data submission. The first three cases correspond directly to the supplied validation template. The runner uses a fixed synthetic clock and shortened server delays to make its evidence reproducible.

- `validation/task3/validation-results.csv` — completed template with expected and observed results and pass/fail.
- `validation/task3/test-log.txt` — recorded test evidence.
- `tests/api_tests.js`, `tests/dom_harness.js` — reproducible HTTP / frontend logic checks.
- `npm run test:logic` — original booking validation regression tests, **11/11 passed**.

**Real browser verification is pending in this environment**: there is no available local Chromium executable. DOM-contract checks do not render the interface or measure visual layout/accessibility. To generate optional real browser screenshots and a separate report, leave `npm start` running and open a second terminal:

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/task3_browser_tests.py
```

The browser script writes `validation/task3/browser-validation-results.csv`, `browser-test-log.txt` and `browser-evidence/`. Only report tests as passed if they actually pass. The earlier Task 01 screenshot evidence remains historical; the earlier Task 02 browser script can be run against the current Node server with its base URL argument, but its current browser results are not claimed here.

## Previous tasks

- [Task 02 baseline documentation and original Task 01 report](docs/task2-baseline.md).
- Task 01: responsive service pages.
- Task 02: booking form and validation.
- Task 03: mock service and booking API integration with loading and error states.
