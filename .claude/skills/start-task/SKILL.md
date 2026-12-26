---
name: start-task
description: Kick off a FRISH Admin portal task before any code is written. Use when starting a new branch, feature, bug fix, data, role or sign-in change, shared contract change, refactor, UI polish, small fix, docs change or spike, or when the user types /start-task. Asks questions, proposes the lane and its skills from the development skill flow, and waits for a yes.
---

# start-task

The lanes, their skills, the limits on those skills and the finish steps live in
[`docs/planning/development-skill-flow.md`](../../../docs/planning/development-skill-flow.md).
That guide is the single source of truth. Read it in full before step 1.

## 1. Ask

Ask 3 to 5 numbered questions in one message, each with your recommended
answer under it. "You pick" accepts the recommendation. For the guide's smallest
lane, one question is enough. Look up facts in the code yourself, and
ask only what the request and the code leave open:

- the outcome, and how the user will know it is done
- what is out of scope or deferred
- which role it affects: BFAR-NCR Admin, LGU Market Admin or both
- whether it changes access, sign-in or what the portal reads from or writes
  to Firebase
- whether the Consumer or Inspector app depends on what changes

Done when every question has an answer. Ask one follow-up round only if an
answer opens a new question.

## 2. Propose the lane

Reply with:

- the lane or combined lanes, and the branch name with its prefix
- every skill in order, then the finish steps, as a numbered list
- which optional skills apply, each with a one-line reason
- any skill not installed in this session, marked "by hand"
- any part that belongs in the FRISH or Inspector repository. If there is one,
  stop until the user decides how to handle it

Ask the user to confirm or change it. Done when the user says yes.

## 3. Create the branch

Branch from current `main` as the guide's Start section describes. If the
checkout has uncommitted work or sits on another branch, leave it as it is and
ask whether to use a new git worktree. Done when the new branch is checked out
and its upstream is not `main`.

## 4. Run the lane

Invoke each skill of the confirmed list in order, in this session, within the
guide's limits. Before each one, say which step it is ("Step 2 of 6:
writing-plans"). Write all code yourself. Start a subagent only for a case in
the guide's Subagents section, and name it in the step line. If the user said
`no subagents`, start none. If the plan changes, update the list and say so.

Done when the lane's last skill has finished.

## 5. Finish

Run the finish steps from the guide. Ask before pushing the branch or opening
the pull request. Stop once the pull request is open: Jared merges, and any
deployment is a separate request.
