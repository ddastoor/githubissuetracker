# GitHub Issue Workflow (`open` → `in progress` → `completed`)

GitHub Issues natively provides two core issue states (`open` and `closed`, with close reasons `completed` and `not_planned`). To give coding agents and personal backlog tracking a clear Jira-style **"In Progress"** stage directly on GitHub Issues without requiring external boards, this project uses a lightweight label convention:

## Lifecycle Convention

1. **Triage / Backlog (`open`)**:
   - New bugs, features, and tasks are created as `open` issues with an optional native GitHub **Issue Type** (`Bug`, `Feature`, `Task`, or custom account/org types).
2. **Active Work (`in progress` label)**:
   - When starting implementation on an issue (manually via the **Mark In Progress** button in Issue Details, or by a coding agent via `gh issue edit <N> --add-label "in progress"`), apply the **`in progress`** label (`#fbca04`, description: `"Actively being worked on"`).
   - All currently active issues can be viewed at a glance using the **In Progress** status tab on either **All Issues (`/issues`)** or any single-repository Issues screen.
3. **Completed / Solved (`closed` as `completed`)**:
   - Once the change is tested, built, released on `main`, and verified:
     1. Remove the **`in progress`** label.
     2. Post a brief resolution summary comment referencing the commit hash and release version (or include `Closes #<N>` in the release commit).
     3. Close the issue with reason **`completed`** (`gh issue close <N> --reason completed`).
   - All solved/closed issues remain browsable anytime under the **Closed** and **All** status tabs across both **All Issues (`/issues`)** and per-repository issue lists, showing **`Completed`** vs **`Not planned`** resolution pills and closed timestamps.
