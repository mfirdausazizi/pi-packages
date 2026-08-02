import type { GateDescriptor } from "#src/handlers/gates/descriptor";
import type { PermissionCheckResult } from "#src/types";

const SOURCE_TAG = "[pi-permission-system]";
const SECURITY_HINT_SERVICE_KEY = Symbol.for("pi-security-hints:service");

interface SecurityHintService {
  generate(request: {
    source: "pi-permission-system";
    what: string;
    why: string;
    operation?: string;
  }): Promise<string | undefined>;
}

export interface PermissionFacts {
  what: string;
  why: string;
  scope: string;
  text: string;
  body: string;
}

export function buildPermissionFacts(
  descriptor: GateDescriptor,
  check: PermissionCheckResult,
): PermissionFacts {
  const what = `Request ${descriptor.decision.surface} access for \`${descriptor.decision.value}\`.`;
  const matched = check.matchedPattern
    ? ` matched pattern \`${check.matchedPattern}\``
    : " used the implicit default rule";
  const customReason = check.reason ? ` Reason: ${check.reason}` : "";
  const why = `Policy resolved ${descriptor.surface} as action \`${check.state}\` from ${check.origin};${matched}.${customReason}`;
  const approval = descriptor.sessionApproval;
  const scope =
    check.state === "deny"
      ? "Hard denies cannot be overridden from this prompt. Edit the higher-precedence policy to change it."
      : approval && approval.patterns.length > 0
        ? `Session/all-sessions approval records ${approval.surface} pattern${approval.patterns.length === 1 ? "" : "s"} ${approval.patterns.map((pattern) => `\`${pattern}\``).join(", ")}.`
        : "Only this request can be approved because no reusable pattern was derived.";
  const body = [`What: ${what}`, `Why: ${why}`, `Scope: ${scope}`].join("\n");
  return {
    what,
    why,
    scope,
    body,
    text: `${SOURCE_TAG}\n${body}`,
  };
}

export async function formatPermissionExplanation(
  descriptor: GateDescriptor,
  check: PermissionCheckResult,
): Promise<string> {
  const facts = buildPermissionFacts(descriptor, check);
  const service = resolveSecurityHintService();
  if (!service) return facts.text;
  try {
    const hint = await service.generate({
      source: "pi-permission-system",
      what: facts.what,
      why: facts.why,
      operation: descriptor.decision.value,
    });
    return hint ? `${facts.text}\nHint: ${hint}` : facts.text;
  } catch {
    return facts.text;
  }
}

function resolveSecurityHintService(): SecurityHintService | undefined {
  const candidate = (globalThis as Record<PropertyKey, unknown>)[
    SECURITY_HINT_SERVICE_KEY
  ];
  if (!candidate || typeof candidate !== "object") return undefined;
  const generate = (candidate as { generate?: unknown }).generate;
  return typeof generate === "function"
    ? (candidate as SecurityHintService)
    : undefined;
}
