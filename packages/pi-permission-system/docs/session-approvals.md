# Session and All-Sessions Approvals

When any permission resolves to `ask`, the permission dialog offers five options:

```text
Yes | Yes, for this session | Always allow in all sessions | No | No, provide reason
```

Every prompt shows deterministic `What`, `Why`, and `Scope` facts before the original request details.
A best-effort `Hint` may appear when the process-local `pi-security-hints` service is available, but hint failure never changes the permission decision.

Selecting **Yes, for this session** approves the current request and records the displayed wildcard pattern as an in-memory session rule.
Subsequent requests that match the pattern skip the prompt for the remainder of the session.
Session approvals are never persisted to disk and are cleared on `session_shutdown`.

Selecting **Always allow in all sessions** requires a separate persistence confirmation showing the permission surface, exact pattern or patterns, global config path, and requesting subagent when forwarded.
After confirmation, the permission system atomically writes the displayed pattern as `allow` in `~/.pi/agent/extensions/pi-permission-system/config.json` and reloads the active policy before allowing the pending request.
Multi-pattern approvals are written together or not at all.
A write or reload failure denies the pending request.
An invalid existing global config is never overwritten.

The persistent rule uses the same displayed pattern suggested for a session approval.
It does not override a higher-precedence project hard deny.
Headless children never write the global config themselves; a forwarded request is persisted only by the serving process with the trusted UI.

With `yoloMode: true`, `ask` results auto-allow without opening this prompt.
Explicit `deny` rules remain non-overridable and must be changed in policy.

## Suggested Patterns

The suggested pattern is surface-specific:

| Surface                         | Example request              | Suggested approval pattern |
| ------------------------------- | ---------------------------- | -------------------------- |
| bash                            | `git status --short`         | `git status *`             |
| mcp (qualified)                 | `exa:search`                 | `exa:*`                    |
| mcp (munged)                    | `exa_search`                 | `exa_*`                    |
| skill                           | `librarian`                  | `librarian`                |
| path                            | `src/.env`                   | `src/*`                    |
| tool with path (read, write, …) | `read` for `src/foo.ts`      | `src/*`                    |
| tool catch-all                  | `read` (no extractable path) | `*`                        |
| external_directory              | `/other/project/src/foo.ts`  | `/other/project/src/*`     |

## Bash Arity Table

Bash pattern suggestions use a curated arity dictionary (`src/bash-arity.ts`) to determine how many tokens define the human-understandable subcommand.
Longest matching prefix wins, so `npm run` (arity 3) takes precedence over `npm` (arity 2).
Unknown commands default to arity 1 (first word only).

| Example command       | Arity entry matched  | Suggested pattern     |
| --------------------- | -------------------- | --------------------- |
| `git checkout main`   | `git` → 2            | `git checkout *`      |
| `npm run dev`         | `npm run` → 3        | `npm run dev*`        |
| `npm install lodash`  | `npm` → 2            | `npm install *`       |
| `docker compose up`   | `docker compose` → 3 | `docker compose up *` |
| `rm -rf node_modules` | `rm` → 1             | `rm *`                |
| `mytool --verbose`    | (unknown) → 1        | `mytool *`            |

The arity table covers common CLI tools including git, npm/pnpm/yarn/bun, docker, cargo, go, kubectl, gh, and others.
To add an entry, open `src/bash-arity.ts` and add a key/arity pair to the `ARITY` object.
Put the most specific multi-word prefix first (for example, `"npm run": 3`) before the shorter fallback (`"npm": 2`).

## Review Log Entries

The review log records approval decisions and persistence outcomes:

- `resolution: "approved_for_session"` when the user approves with the session pattern;
- `resolution: "session_approved"` when a later request matches an existing session rule;
- `resolution: "approved_for_all_sessions"` for the trusted UI decision;
- `global_approval.persisted` or `global_approval.persistence_failed` for the atomic global config write;
- `explanationSource` as `deterministic` or `deterministic+ai`;
- the approval surface, redacted pattern summary, persistence target, and forwarded requester when available.

## Permission Prompt Summaries

When a tool permission resolves to `ask`, the prompt is designed to support an informed approval decision:

- `bash` prompts show the command and matched bash pattern when available;
- `mcp` prompts show the derived MCP target and matched rule when available;
- built-in file tools show concise summaries, such as the target path and edit/write line counts, instead of raw multiline JSON;
- unknown or third-party extension tools show a bounded single-line JSON preview of the input so users are not asked to approve a blind tool name.

Example bash approval prompt:

```text
[pi-permission-system]
What: Request bash access for `npm run build`.
Why: Policy resolved bash as action `ask`; matched `npm run build*` from global scope.
Scope: Session or all-sessions approval records bash pattern `npm run build*`.

Request details:
Current agent requested bash command `npm run build`. Allow this command?
```
