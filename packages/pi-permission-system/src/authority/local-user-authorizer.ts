import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type {
  PermissionPromptDecision,
  RequestPermissionOptions,
} from "#src/authority/permission-dialog";
import { createDeniedPermissionDecision } from "#src/authority/permission-dialog";
import type {
  PermissionPromptUi,
  PromptPreferences,
  requestPermissionDecision,
} from "#src/authority/permission-prompt-component";
import type { GlobalApprovalWriteResult } from "#src/config-store";
import { buildForwardedScopeLabels } from "#src/pattern-suggest";
import {
  emitUiPromptEvent,
  type PermissionEventBus,
} from "#src/permission-events";
import { buildUiPrompt } from "#src/permission-ui-prompt";
import type { TerminalAuthorizer } from "./authorizer";
import type { PromptPermissionDetails } from "./permission-prompter";

/** Dependencies required by {@link LocalUserAuthorizer}. */
export interface LocalUserAuthorizerDeps {
  /** The active session's UI surface (select/input plus the inline `custom` dialog). */
  ui: PermissionPromptUi;
  /** The session run mode; the dispatcher renders the inline dialog only in `"tui"`. */
  mode: ExtensionContext["mode"];
  /** Event bus used for the `permissions:ui_prompt` broadcast. */
  events: PermissionEventBus;
  /** Read live at prompt time so a settings-modal toggle takes effect on the next prompt. */
  getPromptPreferences: () => PromptPreferences;
  /** Injected for testability; production callers pass the real function. */
  requestPermissionDecision: typeof requestPermissionDecision;
  /** Global config target shown before persistence. */
  globalConfigPath?: string;
  /** Trusted serving-process writer; child processes never receive this callback. */
  persistGlobalApproval?: (approval: {
    surface: string;
    patterns: readonly string[];
  }) => { ok: true; path: string } | { ok: false; path: string; error: string };
}

/**
 * Authorizer for a session with an active UI: prompt the human here.
 *
 * Emits the `permissions:ui_prompt` broadcast (moved here from
 * `PermissionPrompter`'s `ctx.hasUI` arm) before showing the dialog, so
 * observers know a decision is imminent. This is the single emit site: a
 * forwarded ask carries its provenance on `details.forwarding`, which this
 * class renders (populated `forwarding` context + "(Subagent)" title) so the
 * broadcast stays non-degraded (#292) without a second emission path.
 */
export class LocalUserAuthorizer implements TerminalAuthorizer {
  constructor(private readonly deps: LocalUserAuthorizerDeps) {}

  async authorize(
    details: PromptPermissionDetails,
  ): Promise<PermissionPromptDecision> {
    const uiPrompt = buildUiPrompt(details);
    emitUiPromptEvent(this.deps.events, uiPrompt);
    const decision = await this.deps.requestPermissionDecision(
      {
        mode: this.deps.mode,
        ui: this.deps.ui,
        doublePressToConfirm:
          this.deps.getPromptPreferences().doublePressToConfirm,
      },
      details.forwarding
        ? "Permission Required (Subagent)"
        : "Permission Required",
      details.message,
      buildRequestOptions(details, this.deps.globalConfigPath ?? "unavailable"),
    );
    if (decision.state !== "approved_for_all_sessions") {
      return decision;
    }
    if (!details.sessionApproval) {
      return createDeniedPermissionDecision(
        "Global approval was not persisted because no exact pattern was available.",
      );
    }
    let persisted: GlobalApprovalWriteResult;
    try {
      persisted = this.deps.persistGlobalApproval?.(
        details.sessionApproval,
      ) ?? {
        ok: false,
        path: this.deps.globalConfigPath ?? "unavailable",
        error: "Global approval persistence is unavailable.",
      };
    } catch (error) {
      persisted = {
        ok: false,
        path: this.deps.globalConfigPath ?? "unavailable",
        error: error instanceof Error ? error.message : String(error),
      };
    }
    return persisted.ok
      ? decision
      : createDeniedPermissionDecision(
          `Global approval was not persisted at '${persisted.path}': ${persisted.error}`,
        );
  }
}

/**
 * A forwarded ask carrying a session-approval suggestion offers the scope
 * choice (subagent vs whole session); any other ask keeps its single
 * "for this session" option (custom label when the gate supplied one).
 */
function buildRequestOptions(
  details: PromptPermissionDetails,
  globalConfigPath: string,
): RequestPermissionOptions | undefined {
  const approval = details.sessionApproval;
  const pattern = approval?.patterns[0];
  const base =
    details.forwarding && approval && pattern
      ? {
          sessionScope: buildForwardedScopeLabels(
            details.forwarding.requesterAgentName,
            approval.surface,
            pattern,
          ),
        }
      : details.sessionLabel
        ? { sessionLabel: details.sessionLabel }
        : {};
  if (!approval || approval.patterns.length === 0) {
    return Object.keys(base).length > 0 ? base : undefined;
  }
  const patterns = approval.patterns.join(", ");
  const requester = details.forwarding
    ? `\nRequester: ${details.forwarding.requesterAgentName ?? "unknown"} (${details.forwarding.requesterSessionId ?? "unknown session"})`
    : "";
  return {
    ...base,
    allSessionsLabel: `Always allow in all sessions — ${approval.surface} "${patterns}"`,
    allSessionsConfirmation: {
      title: "Persist global permission",
      message: [
        `Surface: ${approval.surface}`,
        `Patterns: ${patterns}`,
        `Config: ${globalConfigPath}${requester}`,
      ].join("\n"),
      confirmLabel: "Confirm global approval",
    },
  };
}
