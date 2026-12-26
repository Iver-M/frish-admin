# LGU report query plan

**Goal:** The portal requests forwarded reports only when an LGU Market Admin is
signed in.

**Cause:** The LGU pages filter reports by status after loading them. Firestore
rules do not filter a query, so the query itself has to ask for exactly the
reports the page needs.

**Approach:** Add a status filter to the shared query. The stored spellings come
from the aliases in `src/utils/reportRecord.js`, so the query and the page
filter cannot drift apart.

## What each role reads

| Read | LGU Market Admin | BFAR-NCR Admin |
|---|---|---|
| `reports` list | `status` is a stored spelling of forwarded to LGU, under LGU action or resolved | Every report, unchanged |
| One report | Unchanged. If Firestore refuses it, the page returns to the report list | Unchanged |
| Other collections | `marketId` matches, unchanged | Unchanged |

- The market is not part of the report query, because older mobile reports may
  have no `marketId`. The pages still check it.
- The match is exact. The code history of the portal and the apps shows no saved
  report status with capital letters for these three. A record edited by hand that way would
  not appear.
- The LGU Vendors page and audit trail now count forwarded reports only.

## Steps

- [x] Add failing tests in `test/lguReportQuery.test.js` for the LGU and BFAR
  queries.
- [x] Add the status filter to `src/services/firestoreService.js`.
- [x] Return to the list from `ReportDetail.jsx` when the LGU is refused a report.
- [x] Run the new query on the local emulator against a draft of the
  matching read rule.
- [x] Run `npm test` and `npm run build`, and check the pages in a browser.

## Follow-up

Deploy this portal version first. The matching rule work belongs in the FRISH
repository and has to list the same stored statuses exactly, because Firestore
cannot match a query to a rule that changes the case of a field.
