import * as NodeServices from "@effect/platform-node/NodeServices";
import { ClaudeSettings, type ServerProvider } from "@t3tools/contracts";
import { vi } from "vite-plus/test";
import * as ClaudeSdk from "@anthropic-ai/claude-agent-sdk";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import {
  buildClaudeCapabilitiesProbeQueryOptions,
  externalClaudeUsageLimitsFromJson,
  probeClaudeWorkspaceSnapshot,
  readExternalClaudeUsageIfUnsupported,
} from "./ClaudeProvider.ts";

vi.mock("@anthropic-ai/claude-agent-sdk", { spy: true });

const hostPath = process.env.PATH;

const decodeClaudeSettings = Schema.decodeEffect(ClaudeSettings);

it("decodes normalized usage supplied by an Anthropic-compatible wrapper", () => {
  assert.deepEqual(
    externalClaudeUsageLimitsFromJson(
      JSON.stringify({
        version: 1,
        windows: [
          {
            id: "kimi_weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 42.5,
            resetsAt: "2026-09-05T13:57:49Z",
            windowDurationMins: 10_080,
          },
        ],
      }),
      "2026-09-04T12:00:00Z",
    ),
    {
      kind: "limits",
      limits: {
        checkedAt: "2026-09-04T12:00:00Z",
        windows: [
          {
            id: "kimi_weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 42.5,
            resetsAt: "2026-09-05T13:57:49Z",
            windowDurationMins: 10_080,
          },
        ],
      },
    },
  );
});

it("lets a wrapper hide a duplicate subscription row", () => {
  assert.deepEqual(
    externalClaudeUsageLimitsFromJson(
      JSON.stringify({ version: 1, hidden: true }),
      "2026-09-04T12:00:00Z",
    ),
    { kind: "hidden" },
  );
});

it("rejects malformed wrapper usage instead of publishing misleading limits", () => {
  assert.equal(
    externalClaudeUsageLimitsFromJson(
      JSON.stringify({
        version: 1,
        windows: [{ id: "bad", kind: "weekly", label: "Weekly", usedPercent: 101 }],
      }),
      "2026-09-04T12:00:00Z",
    ),
    undefined,
  );
  assert.equal(externalClaudeUsageLimitsFromJson("not json", "2026-09-04T12:00:00Z"), undefined);
});

it.effect("asks the wrapper for quotas only when Claude cannot report the account's limits", () =>
  Effect.gen(function* () {
    const wrapperAnswer = { kind: "hidden" } as const;
    const neverAsked = Effect.die("the wrapper must not be asked");
    const apiKeyAccount = {
      subscriptionType: undefined,
      tokenSource: "ANTHROPIC_AUTH_TOKEN",
      apiProvider: "firstParty",
    };
    const subscription = {
      subscriptionType: "max",
      tokenSource: undefined,
      apiProvider: "firstParty",
    };

    assert.deepEqual(
      yield* readExternalClaudeUsageIfUnsupported(
        { ...apiKeyAccount, usage: { rate_limits_available: false, rate_limits: null } },
        Effect.succeed(wrapperAnswer),
      ),
      wrapperAnswer,
    );
    assert.equal(
      yield* readExternalClaudeUsageIfUnsupported(
        { ...apiKeyAccount, usage: { rate_limits_available: true, rate_limits: {} } },
        neverAsked,
      ),
      undefined,
    );
    // A subscription whose usage read failed retries Claude; wrapper rows would hide that.
    assert.equal(yield* readExternalClaudeUsageIfUnsupported(subscription, neverAsked), undefined);
  }),
);

it("drops strict MCP mode, and only that, next to an administrator's managed-mcp.json", () => {
  const options = buildClaudeCapabilitiesProbeQueryOptions({
    executablePath: "/usr/bin/claude",
    abortController: new AbortController(),
    environment: { HOME: "/home/user" },
    cwd: undefined,
    managedMcpConfig: true,
    spawnVia: undefined,
  });

  // Claude exits before initializing when handed --strict-mcp-config here.
  assert.equal(options.strictMcpConfig, undefined);
  assert.deepEqual(options.mcpServers, {});
  assert.equal(options.env?.ENABLE_CLAUDEAI_MCP_SERVERS, "false");
});

it.effect("keeps the machine's slash commands while a workspace probe fails", () =>
  Effect.gen(function* () {
    const query = vi.spyOn(ClaudeSdk, "query").mockImplementation(
      () =>
        ({
          initializationResult: () => Promise.reject(new Error("probe timed out")),
        }) as unknown as ReturnType<typeof ClaudeSdk.query>,
    );
    yield* Effect.addFinalizer(() => Effect.sync(() => query.mockRestore()));
    const fileSystem = yield* FileSystem.FileSystem;
    const workspace = yield* fileSystem.makeTempDirectoryScoped();
    const snapshot = yield* probeClaudeWorkspaceSnapshot(
      yield* decodeClaudeSettings({ binaryPath: "claude" }),
      {
        skills: [],
        slashCommands: [{ name: "compact" }, { name: "code-review" }],
      } as unknown as ServerProvider,
      workspace,
      { PATH: hostPath, HOME: workspace },
    );
    assert.deepEqual(
      snapshot.slashCommands.map((command) => command.name),
      ["compact", "code-review"],
    );
    assert.strictEqual(snapshot.slashCommandsPending, true);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("keeps slash commands whose argument hint Claude Code sends as an array", () =>
  Effect.gen(function* () {
    // Claude Code 2.1.80 sends a plugin's unquoted `argument-hint: [setup|restore|status]` this way.
    const query = vi.spyOn(ClaudeSdk, "query").mockImplementation(
      () =>
        ({
          initializationResult: () =>
            Promise.resolve({
              commands: [
                { name: "review", description: "Review code", argumentHint: "" },
                {
                  name: "mem:backup-setup",
                  description: "Backup",
                  argumentHint: ["setup|restore|status"],
                },
              ],
            }),
          close: () => undefined,
        }) as unknown as ReturnType<typeof ClaudeSdk.query>,
    );
    yield* Effect.addFinalizer(() => Effect.sync(() => query.mockRestore()));
    const fileSystem = yield* FileSystem.FileSystem;
    const workspace = yield* fileSystem.makeTempDirectoryScoped();
    const snapshot = yield* probeClaudeWorkspaceSnapshot(
      yield* decodeClaudeSettings({ binaryPath: "claude" }),
      { skills: [], slashCommands: [] } as unknown as ServerProvider,
      workspace,
      { PATH: hostPath, HOME: workspace },
    );
    assert.deepEqual(
      snapshot.slashCommands.map((command) => command.name),
      ["compact", "review", "mem:backup-setup"],
    );
    assert.strictEqual(snapshot.slashCommandsPending, false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
