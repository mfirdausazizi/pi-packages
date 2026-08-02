---
status: accepted
date: 2026-08-02
---

# 0010 — Permission logs are mode-restricted and centrally redacted

## Status

Accepted.
This revision supersedes the original key-name-only boundary recorded on 2026-07-25.

## Context

The permission review log is enabled by default and records gate decisions with request context.
The debug stream carries comparable payload when `debugLog` is on.
Those fields can include complete bash commands or flattened tool previews, so owner-only file modes alone do not protect against copied logs or pasted excerpts.

The original decision masked only values bound to sensitive key names.
The safety-controls UX work added durable global approvals and richer explanation fields, making one consistent disk-write redaction policy preferable to scattered call-site redactors.

## Decision

### Owner-only modes

Both JSONL logs are created `0600` and the logs directory is `0700`.
Permission-forwarding request and response files and their directories use the same owner-only policy.
Existing log files are tightened on the next write.

### One central redaction boundary

`redactedJsonStringify` in `src/log-redaction.ts` is the single serialization boundary for both durable permission logs.
It masks:

1. non-null values bound to sensitive key names such as `authorization`, `token`, `secret`, `password`, `credential`, `cookie`, `api_key`, `access_key`, or `private_key`;
2. any string field containing a narrow credential grammar, including authorization headers, bearer/basic credentials, password/token/secret/API/access-key assignments or command-line flags, private-key blocks, environment assignments for common credential variables, or URLs with embedded credentials.

A matched value is replaced with `[redacted]`.
For an opaque string such as a bash command, the complete field is masked rather than partially copied.
This policy therefore covers review, debug, forwarded-permission, and extension-specific log events without requiring each call site to remember a separate redactor.

`serializeRedactedToolInputPreview` remains necessary because it flattens structured tool input before the final details record reaches the writer.
The same central serializer is used there, so sensitive keys and secret-shaped string values follow the same policy.

### Prompts and forwarding remain unredacted

Permission prompts and permission-forwarding request/response payloads remain unredacted.
The trusted approver must see the real operation to make a decision, and the forwarding files exist so the serving UI can render that operation.
They are protected with owner-only filesystem modes instead.

### Detection stays narrow

The package does not use entropy scoring or a broad provider-prefix list.
Those heuristics produced substantial false positives in the measured review-log corpus and have an unstable maintenance boundary.
The accepted patterns are grammar-anchored credential forms with a clear remediation path.

## Consequences

- Obvious credentials embedded in commands or flattened previews no longer persist in full.
- Benign commands containing words such as `token` without assignment or flag grammar remain visible.
- A benign string that exactly resembles credential grammar can be fully redacted; this is an accepted privacy-first false positive.
- Unknown secret formats without a sensitive key or recognized grammar may still be logged.
  Operators must continue treating permission logs as sensitive artifacts when sharing them.
- Redaction is centralized at disk serialization, so new review/debug call sites inherit it automatically.
- Redaction failures never alter authorization and never bypass the fail-closed tool-call boundary.
- POSIX owner-only modes remain best-effort on Windows, where NTFS ACL inheritance is authoritative.

## Alternatives considered

### Key-name-only masking

Rejected as the complete policy because flattened command strings have no key structure below the `command` or `toolInputPreview` field.
It remains part of the combined policy for structured values.

### Entropy or provider-prefix secret detection

Rejected because measured false positives were high and the rule set would require continuous provider-specific maintenance.

### Raw payload logging opt-in

Rejected because reviewability of block/ask/allow decisions remains a package priority.
The accepted compromise keeps non-sensitive operation context while masking narrow credential shapes.
