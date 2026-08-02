import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPermissionFacts,
  formatPermissionExplanation,
} from "#src/permission-explanation";
import { SessionApproval } from "#src/session-approval";
import { makeDescriptor } from "#test/helpers/gate-fixtures";
import { makeCheckResult } from "#test/helpers/handler-fixtures";

const SERVICE_KEY = Symbol.for("pi-security-hints:service");

afterEach(() => {
  Reflect.deleteProperty(globalThis, SERVICE_KEY);
});

describe("permission explanations", () => {
  it.each([
    ["bash", "npm run build", "npm run build*"],
    ["mcp", "linear:create_issue", "linear:*"],
    ["path", "/tmp/report.txt", "/tmp/*"],
    ["skill", "deploy-helper", "deploy-helper"],
    ["read", "read", "*"],
  ])("formats deterministic What/Why/Scope for %s asks", (surface, value, pattern) => {
    const descriptor = makeDescriptor({
      surface,
      decision: { surface, value },
      sessionApproval: SessionApproval.single(surface, pattern),
    });
    const facts = buildPermissionFacts(
      descriptor,
      makeCheckResult({
        state: "ask",
        origin: "global",
        matchedPattern: pattern,
      }),
    );

    expect(facts.text).toContain("[pi-permission-system]");
    expect(facts.text).toContain(
      `What: Request ${surface} access for \`${value}\`.`,
    );
    expect(facts.text).toContain(`matched pattern \`${pattern}\``);
    expect(facts.text).toContain(
      `Session/all-sessions approval records ${surface} pattern \`${pattern}\``,
    );
  });

  it("adds an optional shared AI hint and ignores service failures", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce("This command may publish irreversible changes.")
      .mockRejectedValueOnce(new Error("model offline"));
    (globalThis as Record<PropertyKey, unknown>)[SERVICE_KEY] = { generate };
    const descriptor = makeDescriptor({
      surface: "bash",
      decision: { surface: "bash", value: "git push --force" },
      sessionApproval: SessionApproval.single("bash", "git push*"),
    });
    const check = makeCheckResult({
      state: "ask",
      origin: "project",
      matchedPattern: "git push*",
    });

    await expect(
      formatPermissionExplanation(descriptor, check),
    ).resolves.toContain(
      "Hint: This command may publish irreversible changes.",
    );
    await expect(
      formatPermissionExplanation(descriptor, check),
    ).resolves.not.toContain("Hint:");
  });

  it("marks hard denies as non-overridable", () => {
    const descriptor = makeDescriptor({
      surface: "bash",
      decision: { surface: "bash", value: "rm -rf /" },
    });
    const facts = buildPermissionFacts(
      descriptor,
      makeCheckResult({
        state: "deny",
        origin: "project",
        matchedPattern: "rm *",
        reason: "Production cleanup is forbidden.",
      }),
    );

    expect(facts.text).toContain("action `deny`");
    expect(facts.text).toContain("Production cleanup is forbidden.");
    expect(facts.text).toContain(
      "Hard denies cannot be overridden from this prompt.",
    );
  });
});
