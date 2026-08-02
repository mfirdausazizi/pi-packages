import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { getGlobalConfigPath, getProjectConfigPath } from "#src/config-paths";
import { ConfigStore } from "#src/config-store";
import { PermissionManager } from "#src/permission-manager";
import { SessionApproval } from "#src/session-approval";

describe("global approval integration", () => {
  it("allows only the approved pattern while project deny remains authoritative", () => {
    const root = mkdtempSync(join(tmpdir(), "pi-permission-global-"));
    const agentDir = join(root, "agent");
    const projectDir = join(root, "project");
    const globalPath = getGlobalConfigPath(agentDir);
    const projectPath = getProjectConfigPath(projectDir);
    try {
      mkdirSync(dirname(globalPath), { recursive: true });
      mkdirSync(dirname(projectPath), { recursive: true });
      writeFileSync(
        globalPath,
        JSON.stringify({ permission: { bash: { "*": "ask" } } }),
      );
      writeFileSync(
        projectPath,
        JSON.stringify({
          permission: { bash: { "npm run deploy*": "deny" } },
        }),
      );
      const manager = new PermissionManager({ agentDir });
      manager.configureForCwd(projectDir);
      const store = new ConfigStore({
        agentDir,
        policyPaths: manager,
        logger: { debug() {}, review() {} },
      });

      expect(
        store.allowGlobally(SessionApproval.single("bash", "npm run build*")),
      ).toEqual({ ok: true, path: globalPath });
      manager.configureForCwd(projectDir);

      expect(
        manager.check({
          kind: "tool",
          surface: "bash",
          input: { command: "npm run build" },
        }),
      ).toMatchObject({ state: "allow", origin: "global" });
      expect(
        manager.check({
          kind: "tool",
          surface: "bash",
          input: { command: "npm run test" },
        }),
      ).toMatchObject({ state: "ask", origin: "global" });
      expect(
        manager.check({
          kind: "tool",
          surface: "bash",
          input: { command: "npm run deploy" },
        }),
      ).toMatchObject({ state: "deny", origin: "project" });

      const persisted = JSON.parse(readFileSync(globalPath, "utf8")) as {
        permission: { bash: Record<string, string> };
      };
      expect(persisted.permission.bash).toEqual({
        "*": "ask",
        "npm run build*": "allow",
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
