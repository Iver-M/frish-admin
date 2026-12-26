# LGU report visibility plan

**Goal:** The LGU Market Admin sees an Inspector report only after BFAR-NCR
forwards it.

**Cause:** `LGU_STATUSES` in `src/pages/admin/reports/lguReports.js` fills the
status filter and also decided which reports the LGU may see. Adding
`under-review` for Consumer cases with an LGU decision also let in Inspector
reports under BFAR review, which use the same status value.

**Approach:** Give report visibility its own list of statuses. Keep
`LGU_STATUSES` for the filter only.

## What each role sees

No collection, field or saved value changes. The portal still reads `reports`
and `authorityLguCaseViews` as before.

| Record and status | LGU Market Admin | BFAR-NCR Admin |
|---|---|---|
| Inspector report: submitted, under review, needs revision, assigned, in progress | Hidden (under review was shown before) | Shown, unchanged |
| Inspector report: forwarded to LGU, under LGU action, resolved | Shown, unchanged | Shown, unchanged |
| Consumer case: LGU decision recorded | Shown as "Decision sent to BFAR", unchanged | Shown, unchanged |

## Steps

- [x] Add a failing test in `test/lguReports.test.js` for a report under BFAR
  review, in the list and through `isLguReportVisible`, which also guards the
  report page.
- [x] Add the visibility list and use it in `isLguReportVisible`.
- [x] Test every report status and another market's report for the LGU, and the
  Consumer case with an LGU decision.
- [x] Run `npm test` and `npm run build`. Check the LGU list in
  `scripts/previewConsumerReports.mjs` at 1440 px and 390 px.

## Out of scope

- Changes in the FRISH repository.
- The three BFAR report tabs, rejected Consumer concerns and the older
  `/consumer-intake` and `/authority-cases` pages.
