# Servora — Task 04: Test and deploy

Servora is a fictional service booking website for the SWYNEX Web Development Internship. This release builds on Tasks 1–3, keeps the navy/cream/coral theme and all six pages, and prepares a static frontend plus a Node.js mock API for Vercel.

## Local preview

Requires Node.js 24 (the deployment runtime). No runtime dependencies, database, API keys or external AI service.

```powershell
npm start
```

Open **http://127.0.0.1:8000/**. Stop the server with Ctrl+C. Do not use VS Code Live Server or open an HTML file directly: the website needs its mock API.

## Improvements

- Native smooth scrolling for anchor navigation and the Back to top button; browser wheel, keyboard and touch scrolling remain native.
- Short, once-per-view fade/slide entrances, gentle artwork animation, card/button hover feedback, a scroll progress bar and an animated navigation underline.
- Removed the artificial loading curtain, custom cursor, magnetic buttons, wheel interception and endlessly moving marquee. The motion is decorative, not a functional dependency.
- Respects the operating system's reduced-motion preference, including when it changes. Keyboard focus cancels entrance animations on the active control.
- Original service search, filters, sorting, service details, mobile menu, FAQ, simulated booking validation, confirmation and API failure handling remain in place.

## Deploy to Vercel (owner performs this step)

No deployment or GitHub push has been performed as part of preparing this ZIP.

1. Extract the ZIP, then open the inner `servora-service-booking-main` folder (the folder containing `package.json` and `vercel.json`).
2. Run the local preview and QA checks below. Review the project before publishing.
3. Either push this project to your existing repository and import that repository in Vercel, **or** deploy from the extracted folder with Vercel CLI without using GitHub. Choose only the account/project you intend to use.
4. Choose framework **Other**. The included `vercel.json` defines the build command (`npm run build`), output directory (`dist`), Node function and API rewrites. Keep the project root at the folder containing that config. Node runtime: 24.x. Environment variables: none.
5. Deploy a preview first. Visit the generated deployment URL and append `/api/health`. Expect JSON with `status: "ok"`, `mode: "mock"` and `synthetic: true`. Open `/api/services` and verify 24 records.
6. Perform the browser QA on the preview URL as well. Promote or deploy to production only after the results are satisfactory. Record the actual URL and actual test evidence.

A Vercel configuration and locally executed function tests are supplied, but **actual cloud deployment and preview verification are pending**.

Official deployment references: https://vercel.com/docs/functions/runtimes/node-js and https://vercel.com/docs/project-configuration/vercel-json

### How hosting works

`npm run build` publishes only the six HTML pages plus CSS, client JS and images in `dist/`. The original inputs, docs, tests and server source are not copied into the public static output. The `api/index.mjs` Vercel web function imports the same request handler used by `npm start`; the rewrites preserve the frontend's same-origin `/api/*` requests. The function includes the generated synthetic JSON fixtures.

| Method | API route | Purpose |
|---|---|---|
| GET | /api/health | Check mock API |
| GET | /api/services | Get 24 supplied services |
| GET | /api/services/:id | Get a service |
| POST | /api/bookings | Validate and return a synthetic receipt |
| GET | /api/bookings/:id | Decode the demo reference |

Assumption introduced in Task 4: dates and times are interpreted using India Standard Time (Asia/Kolkata) on both server and browser, rather than the machine's local timezone. The supplied time values and service data are unchanged; currency remains unspecified.

Since Vercel functions can restart or run on different instances, Task 3's in-memory receipt map is replaced by a self-contained reference containing a UUID, supplied service ID suffix and demo date. A fresh function can decode it from the same fictional dataset. **This is not an authenticated receipt, persistent booking database, or proof of an actual booking**: a syntactically valid fabricated demo token can be decoded. This is appropriate only for this simulated exercise. There are no real reservations, emails, payments, availability guarantees or stored personal records. The booking API accepts only service ID, date and slot, never names or emails.

## Inputs and provenance

`data/task4-original/` contains the supplied Task 4 checklist and four supplied CSV/JSON files, preserved unchanged. The four data files exactly match their Task 3 equivalents. The separate Task 4 brief and learning guide were not supplied; the received Task 4 checklist and dashboard were used for the requirements. The working API JSON remains `data/task3-working/services.json`. It matches the supplied practice data and retains all 24 records and five original fields. `invalid.json` contains intentionally invalid synthetic examples for validation. Earlier task files, docs and historic evidence are preserved.

## Validation — actual local results

Run from the project root:

```powershell
npm test
npm run test:logic
npm run test:deploy
npm run build
```

| Check | Observed |
|---|---|
| Actual local HTTP and frontend DOM-contract regression tests | 23/23 passed |
| Booking logic regression tests | 11/11 passed |
| Build and direct Vercel web-handler checks | 6/6 passed |
| Static links and unique HTML IDs | 6/6 pages passed |
| Real browser mobile, keyboard, layout, motion and network retry | Pending: browser executable unavailable here |
| Live Vercel preview | Pending owner deployment |

Recorded expected/observed results and logs are in `validation/task4/`, including `validation-results.csv`, `test-log.txt`, `deployment-validation-results.csv`, `deployment-test-log.txt`, `static-check-log.txt` and `logic/`. Data validation includes normal, missing/empty and constraint-violation cases. The handler passed a mock booking lookup using a fresh function instance. A local handler test is not the same as a real Vercel deployment, and the DOM harness does not render CSS or prove keyboard accessibility.

## Browser QA — run before submitting

With `npm start` running, in a second terminal:

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/task4_browser_tests.py
```

To check the deployed preview:

```powershell
python tests/task4_browser_tests.py https://YOUR-PREVIEW-URL.vercel.app/
```

The script writes measured browser results and screenshots into `validation/task4/`. Run and inspect them; never mark an unobserved test as passed. See [manual QA and deployment checklist](docs/task4-qa.md).

## Previous task baselines

- [Task 2 baseline and Task 1 report](docs/task2-baseline.md)
- [Task 3 baseline](docs/task3-baseline.md) (historical local-only design and results)
