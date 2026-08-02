import { createJsonSafeReplacer } from "./json-safe-stringify";

/**
 * Central redaction policy for durable permission logs.
 *
 * Sensitive-key masking remains the first line of defense. String values are
 * also masked when they contain a narrow, grammar-anchored credential shape so
 * bash commands and flattened tool previews cannot persist obvious secrets.
 */

export const REDACTED_PLACEHOLDER = "[redacted]";

const SENSITIVE_KEY_PATTERN =
  /authorization|api[-_]?key|access[-_]?key|secret|token|password|passwd|credential|cookie|private[-_]?key/i;

const SENSITIVE_VALUE_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\b(?:authorization|proxy-authorization)\s*:\s*(?:bearer|basic)\s+\S+/i,
  /\b(?:password|passwd|pwd|token|secret|api[_-]?key|access[_-]?key)\s*[=:]\s*[^\s]+/i,
  /(?:^|\s)(?:--password|--token|--secret|--api-key)(?:=|\s+)\S+/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/]+:[^\s@]+@/i,
  /\b(?:AWS_SECRET_ACCESS_KEY|GITHUB_TOKEN|GH_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY)=\S+/i,
] as const;

/** True when a log key names a credential-bearing value. */
export function isSensitiveLogKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

/** True when an opaque string contains a narrow secret-bearing grammar. */
export function containsSensitiveLogValue(value: string): boolean {
  return SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * `safeJsonStringify` with sensitive-keyed values masked.
 *
 * Masking runs inside the replacer, so the structure beneath a sensitive key
 * is never visited and the traversal's existing cycle guard is reused — one
 * walk, not two. A `null` or `undefined` value is left alone so an absent
 * field does not read as a suppressed one.
 */
export function redactedJsonStringify(value: unknown): string | undefined {
  return JSON.stringify(
    value,
    createJsonSafeReplacer((key, currentValue) =>
      currentValue != null &&
      (isSensitiveLogKey(key) ||
        (typeof currentValue === "string" &&
          containsSensitiveLogValue(currentValue)))
        ? REDACTED_PLACEHOLDER
        : currentValue,
    ),
  );
}
