# Task 4 — demo and QA checklist

This is a checklist, not a completed browser report. Only mark each item after observing it.

| Check | Expected result | Status |
|---|---|---|
| Desktop at 1280px | Six pages readable; no horizontal overflow; navigation works | Pending browser |
| Mobile at 320px and 375px | All pages fit; menu and filters open/close; controls can be tapped | Pending browser |
| Tablet at 768px | Grid and booking summary adapt without clipping | Pending browser |
| Keyboard only | Tab/Shift+Tab outlines, skip link, Enter on FAQ/menu, Escape closes mobile menu; errors focused | Pending browser |
| Smooth scrolling and reduced motion | Native smooth anchor/back-to-top scrolling; no scroll capture; OS reduced motion disables animation | Pending browser |
| Services normal | Exactly 24 services; search SERVICE-0001, reset, sort and open detail | Pending browser; local HTTP verified |
| Valid booking | Future date, listed time, fictional contact fields; 201, demo confirmation and receipt lookup | Pending browser; HTTP and DOM harness verified |
| Missing/invalid booking | Required fields and past date rejected; no misleading success | Pending browser; logic/DOM verified |
| Failed request | Services > Test mock API responses > API error; clear error and no false results; Normal restores list | Pending browser; HTTP and DOM harness verified |
| Failed booking | Booking > Booking error; fictional form entries retained; no false confirmation | Pending browser; HTTP and DOM harness verified |
| Actual network interruption | Abort /api/services or use browser offline, restore connection then Retry | Pending browser |
| Hosted preview | /api/health returns JSON; /api/services returns 24; booking and detail work | Pending actual deployment |

Open Developer Tools (F12) and use Device Toolbar for the mobile/tablet widths. Test reduced motion via DevTools Rendering or operating system. Use fictional data only. Record actual screenshots or use the browser QA script. Do not upload password, token, real customer or personal details.

When deployment works, add the actual preview/production URL and date, and the test observations, to your submission. The internship requires demo + QA, at least three expected/observed cases, and a description of assumptions/limitations. The local tests included in this project are evidence for the API and build; mobile and keyboard need real browser evidence.
