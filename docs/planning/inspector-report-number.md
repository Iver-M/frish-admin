# Inspector report number plan

**Goal:** The portal shows the same report number as the inspector's phone.

**Cause:** The Inspector app saves its number, such as `RPT-20260105-0001`, as
the document ID and in `reportId`. The portal reads only `reportCode`. When that
is missing, it makes a 4-digit number from the document ID, and a BFAR save then
stores that number in `reportCode`.

**Approach:** `getReportCode` in `src/utils/reportCode.js` decides the number for
every page. It uses the first match:

1. A document ID in the phone's format. It comes first because it is unique.
2. A `reportId` in the phone's format.
3. The saved `reportCode`.
4. The 4-digit number made from the document ID.

## What changes

| Place | Before | After |
|---|---|---|
| Pages, exports, new notifications and new audit entries | Saved or 4-digit number | Phone's number |
| `reportCode` on a BFAR save, none saved yet | 4-digit number | Phone's number |
| `reportCode` on a BFAR save, one already saved | Unchanged | Unchanged |
| BFAR and LGU report search | Number shown | Number shown, or the saved old number |

No role gains or loses access. The Firestore rules, the shared contract and the
Inspector app do not change.

## Limits

- Saved notifications and audit entries keep the old number.
- Two reports can share an old 4-digit number. Search shows both.
- Reports without a number in the phone's format keep the number they have now.
  The phone shows their document ID instead.

## Steps

- [x] Add tests in `test/inspectorReportNumber.test.js`, each failing before its
  fix, for a new phone report, a handled report with a saved 4-digit number, an
  older report with a random ID, and two reports from the same day.
- [x] Change `getReportCode`.
- [x] Keep a saved `reportCode` in `ReportDetail.jsx`.
- [x] Search the saved `reportCode` in `Reports.jsx` and `lguReports.js`.
- [x] Run `npm test`, `npm run test:contract`, `npm run contract:peer:verify` and
  `npm run build`, and check the pages in a browser with made-up data.
