# Development skill flow

Which Claude Code skills to run on each branch of the FRISH Admin portal, from
creating the branch to the merged pull request. Adapted from the FRISH
Inspector guide.

The visual map of this flow is in
[`development-skill-flow.html`](development-skill-flow.html).
Open it in a browser.

## Scope

- One branch, one pull request, one review pass. One agent writes the code.
  Subagents only read. See [Subagents](#subagents).
- Repository rules in [`AGENTS.md`](../../AGENTS.md) still apply: branch from
  current `main`, never commit to `main`, and agents never merge.
- Deploying is not a lane or a finish step. See the Deployments section of
  `AGENTS.md`.
- The skills are installed on each developer's machine. They are not part of
  the repository. See [Setup](#setup).

## Overview

```mermaid
flowchart LR
  S["Start<br/>branch from main"] --> T{"Branch type"}
  T --> F["New feature"]
  T --> B["Bug or error"]
  T --> DR["Data, roles and sign-in"]
  T --> C["Shared contract"]
  T --> R["Refactor"]
  T --> U["UI polish"]
  T --> SF["Small fix"]
  T --> D["Docs only"]
  T --> SP["Spike"]
  F & B & DR & C & R & U & SF & D --> V["Verify"]
  C -. "FRISH or Inspector must change" .-> ST["Stop and tell Jared"]
  SP -. "only if kept" .-> F
  V --> CR["One code review<br/>(not Small fix or Docs only)"]
  CR --> PR["Open PR"]
  PR --> TL["Jared reviews"]
  TL -- "changes requested" --> T
  TL --> M["Merged: delete branch"]
```

## How to run a skill

Start every task with `/start-task` and one sentence about the task. The skill
asks a few questions, proposes the lane and its skills from this guide, and
runs them once you confirm.

To run one skill on its own, start a message with its command, then describe
the task:

```text
/superpowers:systematic-debugging the Escalated Reports list stays empty for the LGU admin
```

## Start: every branch

```powershell
git switch main
git pull
git switch -c feature/<name>
```

Use `feature/`, `fix/`, `refactor/`, `docs/` or `chore/`. Never `codex/`.
If you do not know the code you are about to change, run `/pstack:how` first.

If the checkout has uncommitted work, leave it alone and use a new worktree:

```powershell
git fetch origin
git worktree add --no-track -b feature/<name> ../FRISH-ADMIN-<name> origin/main
```

Keep the worktree beside the `FRISH` folder, because `contract:peer:verify`
looks for `../FRISH`. Run `npm ci` in it before the checks.

## Lanes

Pick the lane that matches the work and run its skills in order. Skills marked
*optional* run only when the note applies.

| If the change… | Lane |
|---|---|
| adds something the portal cannot do yet | New feature |
| fixes something broken, crashing or wrong | Bug or error |
| touches Firebase reads or writes, BFAR or LGU access, sign-in, case privacy, evidence photos or the audit trail | Data, roles and sign-in |
| touches `contracts/`, or anything the Consumer or Inspector app also depends on | Shared contract |
| keeps behavior the same but improves the code | Refactor |
| changes only how a screen looks | UI polish |
| is one file with an obvious cause | Small fix |
| changes only Markdown files | Docs only |
| tries an idea you may throw away | Spike |

If the Data or Shared contract row matches as well as another row, combine the
lanes: run the other lane's skills and keep every required step of both.

### New feature

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/superpowers:brainstorming` | Settle what the feature does and which role uses it |
| Plan | `/superpowers:writing-plans` | Write the steps to `docs/planning/` |
| Design | `/mattpocock-skills:codebase-design` | *Optional:* new modules or interfaces |
| Design | `/mattpocock-skills:domain-modeling` | *Optional:* new case states, roles, report statuses or terms |
| Build | `/superpowers:executing-plans` | Build the plan step by step in one session. See [Limits on skills](#limits-on-skills) |
| Build | `/mattpocock-skills:tdd` | *Optional:* logic in `src/services/` or `src/utils/`. Agree where to test first |
| Build | `/impeccable` | *Optional:* new screens. Then do the [browser checks](#browser-checks) |
| Build | `/dataviz` | *Optional:* dashboard charts only |

### Bug or error

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/superpowers:systematic-debugging` | Find the root cause before changing code |
| Design | `/pstack:why` | *Optional:* check whether the odd code is on purpose |
| Build | `/pstack:tdd` | Write a failing test, then fix it. If a test is impractical, report the check used instead |

### Data, roles and sign-in

The `/security-audit` step in the finish is required for this lane.

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/superpowers:brainstorming` | *Optional:* when who can see or change data changes |
| Plan | `/superpowers:writing-plans` | List the collections, fields and roles that change |
| Design | `/mattpocock-skills:domain-modeling` | *Optional:* case states, roles and report statuses |
| Build | `/mattpocock-skills:tdd` | Test allowed and refused access for both BFAR-NCR Admin and LGU Market Admin, with faked Firebase, as `test/authorityCaseSubscription.test.js` does |

Hiding a link or a route is not access control. The Firestore rules and the
Cloud Functions decide what each role can reach, and their source is in the
FRISH repository. If the task needs a change there, stop and tell Jared.

### Shared contract

Covers `contracts/`, and code here that copies a decision made in FRISH:

- case states and actions in `src/services/consumerAuthorityPolicy.js`
- the evidence status list in `src/services/authorityEvidenceService.js`
- request and response checks in `src/services/authorityTransitionClient.js`
  and `src/services/authorityIntakeClient.js`
- the Inspector report, scan and feedback fields read in `src/utils/`
- the rules and index copies in this repository

`contract:peer:verify` compares only `fixtures.json` and `validator.cjs`.
Compare the rest with FRISH by hand.

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/pstack:how` | Find what the other apps rely on |
| Plan | `/superpowers:writing-plans` | List each repository that must change, and the order |
| Plan | **Stop check** | If FRISH or Inspector must change too, stop and tell Jared. That part gets its own branch there |
| Design | `/mattpocock-skills:domain-modeling` | *Optional:* case states and report statuses |
| Build | `/mattpocock-skills:tdd` | Test accepted and rejected shapes |
| Build | `npm run test:contract` | Must pass |
| Build | `npm run contract:peer:verify` | Must pass. See [Known check results](#known-check-results) |

### Refactor

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/pstack:how` | Map how the code works today |
| Plan | `/superpowers:writing-plans` | Small steps that each keep the tests green |
| Design | `/mattpocock-skills:codebase-design` | Deeper modules, fewer layers |
| Build | `/mattpocock-skills:tdd` | *Optional:* when the code has no tests. Cover current behavior before changing it |
| Build | `/superpowers:executing-plans` | Run the tests after every step |
| Build | `/simplify` | Remove what the refactor left behind |

### UI polish

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/impeccable critique` | Review the screen |
| Build | `/impeccable polish` | Fix what the critique found |
| Build | `/dataviz` | *Optional:* dashboard charts only |
| Build | [Browser checks](#browser-checks) | Before and after, at desktop and narrow widths |

### Small fix

One file and an obvious cause. Never for data, roles, sign-in, contracts or
rules. If any of that stops being true, switch to the lane that fits. This lane
skips the code review in the finish.

| Stage | Skill | Purpose |
|---|---|---|
| Build | Make the fix | The smallest change that solves it |
| Build | Read the diff | Confirm that nothing else changed |

### Docs only

This lane skips the code review in the finish.

| Stage | Skill | Purpose |
|---|---|---|
| Build | Edit the docs | Check every command against `package.json` |
| Build | `/mattpocock-skills:writing-for-agents` | *Optional:* when editing `AGENTS.md` or skills |
| Build | `git diff --check` | Catch whitespace errors |

### Spike

No pull request unless you keep the result. If you keep it, start again in the
New feature lane. Use made-up data, never the shared Firebase project.

| Stage | Skill | Purpose |
|---|---|---|
| Plan | `/mattpocock-skills:research` | *Optional:* read primary sources first |
| Design | `/mattpocock-skills:prototype` | A throwaway build that answers one question |

## Finish: every branch

| Step | Skill | When |
|---|---|---|
| Verify | `/superpowers:verification-before-completion` | Always. Run `npm test` and `npm run build`. Add the lane's own checks, and [browser checks](#browser-checks) if a screen changed |
| Review | `/code-review medium` | Always, except Small fix and Docs only. One pass |
| Security | `/security-audit` | Always in the Data, roles and sign-in lane, and whenever another lane changes access or Firebase data. Ask it to security-review the branch |
| PR body | `/mattpocock-skills:pr` | Always. Add changed files, checks run, checks skipped and deferred work, which its template leaves out |
| Wording | `/humanizer:humanizer` | Always. Plain, factual PR text |
| Open | `git push`, then `gh pr create` | Ask first. Jared reviews and merges |
| Feedback | `/superpowers:receiving-code-review` | When changes are requested. Go back to the lane's Build stage, then run the finish again |
| Clean up | Delete the branch | After the merge, following the `AGENTS.md` checks |

The repository is public. Keep keys, `.env` values, account emails, real case
data and details of security weaknesses out of commits, pull requests and
screenshots. Report a weakness to Jared privately.

### Browser checks

Look at each changed screen at about 1440 px and 390 px wide, as every role that
can open it.

- `npm run dev` with a filled `.env.local` connects to the shared Firebase
  project. Signing in is the user's step. Ask before pressing anything that
  saves, forwards, assigns or closes a record.
- `node scripts/previewConsumerReports.mjs` shows the Consumer screens and the
  LGU escalated queue at http://127.0.0.1:5176 with made-up data and no
  Firebase. It prints its scenarios. LGU case details use the emulator layout,
  not the reduced cloud-test one. When a screen imports something new from a
  service the script replaces, add it to
  `scripts/fixtures/consumerAuthorityPreview.js`; no test catches a missing one.
- If a screen cannot be opened safely, say so in the pull request.

### Known check results

Measured on `main` at `5dcdd92` on 2026-12-26, except where a row names another
commit. Update this section when a result changes.

| Check | Result |
|---|---|
| `npm test` | 117 of 117 pass |
| `npm run test:contract` | 6 of 6 pass |
| `npm run build` | Passes, with a warning about a chunk over 500 kB |
| `npm run contract:peer:verify` | Passes for `fixtures.json` and `validator.cjs`. Measured at `9715e44` on 2026-12-26, after FRISH PR 104 merged |

CI runs `npm test` and `npm run build` on each pull request to `main` and each
push to `main`. It does not run `contract:peer:verify` or deploy anything. There
is no lint script or type check.

`contract:peer:verify` compares files byte by byte. Both repositories now keep
these files with LF line endings through `.gitattributes`. A checkout made
before that rule can still hold CRLF copies and report false drift. When the
check reports drift, compare the committed files:

```powershell
git -C ../FRISH fetch origin
git rev-parse HEAD:contracts/shared-report-contract/validator.cjs
git -C ../FRISH rev-parse origin/main:shared/contracts/shared-report-contract/validator.cjs
```

Repeat for `fixtures.json`. Matching IDs mean only the line endings differ:
record both results in the pull request. Different IDs mean real drift: stop
and tell Jared.

When only the line endings differ, fix the checkout that has CRLF. Confirm with
`git status` that the two files have no local edits, then delete them and
restore them with `git restore`. A plain `git checkout --` skips files that Git
sees as unchanged, so delete them first.

## Test-driven development

Each lane names its own TDD skill. That skill replaces
`superpowers:test-driven-development`, including where another superpowers
skill asks for it.

| Skill | Lanes | Why |
|---|---|---|
| `/mattpocock-skills:tdd` | New feature, Data, Shared contract, Refactor | Agrees with you where to test, then works one test at a time |
| `/pstack:tdd` | Bug or error | Adds a regression test when one is cheap. Otherwise it uses the closest practical check |

Tests use Node's built-in runner, with no browser or React test library.

## Limits on skills

Some skills do more than this flow needs. These limits win over the skill's own
text.

| Skill | Limit here |
|---|---|
| `superpowers:brainstorming`, `superpowers:writing-plans` | Save to `docs/planning/`, not `docs/superpowers/`. Choose inline execution |
| `superpowers:executing-plans` | Use the lane's TDD skill. Stop after the last task: skip its final reviewer and its branch-finishing menu, because the finish covers both |
| `mattpocock-skills:research` | Its background agent only reports back. The main session writes the notes |
| `impeccable critique` | Its two helper agents only read |

## Subagents

One agent writes the code for a branch, in one session. A subagent starts with
no context and returns a summary, so it is worth the cost only when it reads
and reports back.

| Allowed | Ask like this |
|---|---|
| Searching many files | "Use an Explore subagent to find every place that writes an audit entry" |
| Reading long output | "Have a subagent read the build log and report the root error" |
| Two unrelated suspects for one bug | "Investigate the sign-in side and the case-list side in parallel, read-only" |
| One fresh review of a risky PR | `/superpowers:requesting-code-review`, which sends one reviewer |
| Helpers that a lane's skill starts | `/pstack:how`, `/impeccable critique`, `/mattpocock-skills:research`, `/mattpocock-skills:grilling`, `/simplify` |

Keep these in the main session: writing or editing files, pushing, opening a
pull request, and anything that writes to a Firebase project.

Add `no subagents` to a prompt to keep everything in one session. The pstack
startup hook can otherwise start helpers for work that touches several files.

## Anytime

| Skill | Use |
|---|---|
| `/pstack:how`, `/pstack:why` | Understand code before you change it |
| `/mattpocock-skills:grilling` | Have a plan questioned before you build it |
| `/pstack:what-did-i-get-done` | Write a progress update for the team |
| `/security-audit` | Security questions, such as what an LGU admin can read |

## Skills to skip

| Skill | Reason |
|---|---|
| `superpowers:test-driven-development` | Each lane names its own TDD skill |
| `superpowers:subagent-driven-development`, `superpowers:dispatching-parallel-agents`, `pstack:swarm` | Multi-agent |
| `pstack:thermos`, `pstack:thermo-nuclear-review`, `pstack:thermo-nuclear-code-quality-review`, `pstack:interrogate`, `pstack:arena` | Multi-agent |
| `mattpocock-skills:code-review` | Starts two reviewers. `/code-review medium` covers it |
| `/code-review` at max or ultra | Many reviewer agents |
| `security-audit` full audit | 50 or more agents and over an hour |
| `pstack:typescript-best-practices` | The portal has no TypeScript |
| `frontend-design`, `design-taste-frontend` | Aim for a distinctive new look or a company website. An existing dashboard needs consistency, which `impeccable` covers |
| `superpowers:finishing-a-development-branch` | Offers a local merge to `main` |
| `mattpocock-skills:diagnosing-bugs` | Duplicate of `superpowers:systematic-debugging` |
| `/ship`, `/steward` | Watch pull requests automatically for days |

## Setup

Each developer installs the skills in Claude Code on their own machine:

| Skills | Source |
|---|---|
| `superpowers:*` | Claude Code official plugin directory (`superpowers` plugin) |
| `pstack:*` | Plugin marketplace `michael-denyer/pstack-claude` |
| `mattpocock-skills:*` | Plugin marketplace `mattpocock/skills` |
| `impeccable` | The impeccable skill, installed under `~/.claude/skills/` |
| `security-audit` | [`cloudflare/security-audit-skill`](https://github.com/cloudflare/security-audit-skill), copied to `~/.claude/skills/security-audit` |
| `humanizer:humanizer` | The `humanizer` plugin |
| `/code-review`, `/simplify`, `/dataviz` | Built into Claude Code |

If a skill is missing, follow the same step by hand and note the gap in the
pull request.
