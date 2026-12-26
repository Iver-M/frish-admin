# FRISH Admin Repository Instructions

## Starting a task

- Start every new branch with the `start-task` skill
  (`.claude/skills/start-task/`). It asks a few questions, proposes a lane of
  skills from `docs/planning/development-skill-flow.md`, and waits for a yes
  before creating the branch or writing code.
- Without that skill, follow the same guide and ask for the same yes.

## Branches

- Every change goes through a branch and a pull request. Never commit or push
  directly to `main`.
- Branch from current `main`. Use a descriptive name with a change-type prefix:
  `feature/`, `fix/`, `refactor/`, `docs/` or `chore/`. Never use a tool name
  such as `codex/`.
- Leave uncommitted work, stashes and other worktrees as you found them. Use a
  new worktree when the checkout is busy.
- Delete a branch after its pull request is merged, once you have confirmed
  that it has no unmerged commits or uncommitted work.

## Pull requests

- Agents never merge. Jared reviews and merges pull requests.
- Ask before committing, pushing a branch or opening a pull request.
- List the changed files, the checks you ran, the checks you skipped and any
  deferred work.
- Do not add AI co-author lines or credits to commits or pull requests.
- This repository is public. Keep keys, `.env` values, account emails, real
  case data and details of security weaknesses out of files, commits, pull
  requests and screenshots. Tell Jared about a weakness privately.

## Checks

- Run `npm test` and `npm run build`. For shared contract changes, also run
  `npm run test:contract` and `npm run contract:peer:verify`, which needs the
  FRISH repository at `../FRISH`.
- CI (`.github/workflows/ci.yml`) runs `npm test` and `npm run build` on pull
  requests to `main` and on pushes to `main`. Run them locally first. The peer
  check is local only, because it needs the private FRISH repository.
- There is no lint script or type check. Do not report one as run.
- Known results, including a line-ending false alarm in the peer check, are in
  the guide's "Known check results" section.

## Shared backend

- The portal uses the same Firebase project as the Consumer and Inspector apps.
  `npm run dev` with a filled `.env.local` connects to it. Ask before doing
  anything that writes to it.
- The FRISH repository holds the source of the Firestore and Storage rules
  (`backend/rules/`), the Cloud Functions (`backend/functions/`) and the shared
  contract (`shared/contracts/`).
- `firestore.rules` and `storage.rules` here are copies and can be out of date.
  Never edit them by hand.
- Stop and tell Jared when a task needs a change in FRISH or Inspector.

## Deployments

- No agent deploys Hosting, rules, indexes or functions unless Jared asks for
  that specific deployment. Approval covers that one deployment only.
- Never deploy rules or indexes from this repository. They deploy from FRISH.
  This overrides the deploy commands in `README.md` and `FIREBASE_SETUP.md`.

## Terminology

- Freshness labels are Fresh / Moderately Fresh / Not Fresh.
- "Spoiled" remains in the places below. Ask before changing any of them,
  because saved records and the other apps may depend on it.
  - `src/utils/scanRecord.js` and `src/pages/admin/dashboard/Dashboard.jsx`
    treat an incoming `spoiled` value as Not Fresh.
  - `src/services/consumerAuthorityPolicy.js` has the violation category
    `spoiled_fish`, shown as "Spoiled fish".
  - `contracts/shared-report-contract/` and `firestore.rules` use the report
    reasons `spoiled_at_scan` and `spoiled_after_purchase`.
  - Sample data in `src/data/` and fixtures in `test/` also use the word.
