import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function upstreamPath(relativePath: string): string {
  return path.join(upstreamRoot, ...relativePath.split("/"));
}

function readUpstream(relativePath: string): string {
  return fs.readFileSync(upstreamPath(relativePath), "utf8");
}

async function importGuard(): Promise<Record<string, unknown>> {
  const relativePath = "server/src/embedded-guard.ts";
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
}

const secret = new Uint8Array(32).fill(0x5a);
const validRequest = {
  authorization: undefined,
  contentLength: 18,
  contentType: "application/json",
  guardSessionMarker: Buffer.from(secret).toString("base64url"),
  host: "127.0.0.1:43123",
  method: "POST",
  origin: "githave://paperclip",
  surface: "http",
} as const;

describe("GitHave embedded Guard", () => {
  it("validates Host, Origin, Content-Type, body size, and authentication before parsing", async () => {
    const guardModule = await importGuard();
    const createEmbeddedGuardValidator = guardModule.createEmbeddedGuardValidator as (input: {
      allowedHosts: readonly string[];
      allowedOrigins: readonly string[];
      guardSecret: Uint8Array;
      maxBodyBytes: number;
      verifyAgentToken: (token: string) => boolean;
      verifyBoardToken: (token: string) => boolean;
    }) => (request: Record<string, unknown>) => { ok: boolean; code?: string; principal?: string };
    const validate = createEmbeddedGuardValidator({
      allowedHosts: ["127.0.0.1:43123"],
      allowedOrigins: ["githave://paperclip"],
      guardSecret: secret,
      maxBodyBytes: 64,
      verifyAgentToken: (token) => token === "agent-token",
      verifyBoardToken: (token) => token === "board-token",
    });

    expect(validate(validRequest)).toEqual({ ok: true, principal: "githave-session" });
    expect(validate({ ...validRequest, guardSessionMarker: undefined, authorization: "Board board-token" }))
      .toEqual({ ok: true, principal: "board" });
    expect(validate({ ...validRequest, guardSessionMarker: undefined, authorization: "Bearer agent-token" }))
      .toEqual({ ok: true, principal: "agent" });

    const rejected = [
      [{ ...validRequest, host: "localhost:43123" }, "invalid_host"],
      [{ ...validRequest, origin: "https://attacker.invalid" }, "invalid_origin"],
      [{ ...validRequest, contentType: "text/plain" }, "invalid_content_type"],
      [{ ...validRequest, contentLength: 65 }, "body_too_large"],
      [{ ...validRequest, contentLength: -1 }, "invalid_content_length"],
      [{ ...validRequest, guardSessionMarker: "wrong" }, "unauthorized"],
      [
        { ...validRequest, authorization: "Bearer invalid-agent-token" },
        "invalid_bearer",
      ],
    ] as const;
    for (const [request, code] of rejected) {
      expect(validate(request), code).toMatchObject({ ok: false, code });
    }

    expect(
      validate({
        ...validRequest,
        authorization: "Bearer invalid-agent-token",
        guardSessionMarker: Buffer.from(secret).toString("base64url"),
      }),
      "an invalid Bearer must never fall back to local_trusted or a session marker",
    ).toMatchObject({ ok: false, code: "invalid_bearer" });
  });

  it("uses the same pure validator before the HTTP parser and both raw upgrade handlers", async () => {
    const guardModule = await importGuard();
    expect(guardModule.EMBEDDED_GUARD_SURFACES).toEqual([
      "http",
      "company-live-upgrade",
      "terminal-upgrade",
    ]);

    const appSource = readUpstream("server/src/app.ts");
    const liveSource = readUpstream("server/src/realtime/live-events-ws.ts");
    const terminalSource = readUpstream("server/src/realtime/environment-custom-image-terminal-ws.ts");
    const indexSource = readUpstream("server/src/index.ts");

    expect(appSource).toContain("embeddedGuard.httpMiddleware");
    expect(appSource.indexOf("embeddedGuard.httpMiddleware")).toBeLessThan(
      appSource.indexOf("express.json("),
    );
    expect(liveSource).toContain('embeddedGuard.validateRawUpgrade("company-live-upgrade"');
    expect(liveSource.indexOf('embeddedGuard.validateRawUpgrade("company-live-upgrade"')).toBeLessThan(
      liveSource.indexOf("authorizeUpgrade("),
    );
    expect(terminalSource).toContain('embeddedGuard.validateRawUpgrade("terminal-upgrade"');
    expect(terminalSource.indexOf('embeddedGuard.validateRawUpgrade("terminal-upgrade"')).toBeLessThan(
      terminalSource.indexOf("wss.handleUpgrade("),
    );
    expect(indexSource).toContain("embeddedGuard,");
    expect(indexSource).toContain("setupLiveEventsWebSocketServer(server");
    expect(indexSource).toContain("setupEnvironmentCustomImageTerminalWebSocketServer(server");
  });

  it("returns only readiness, version, and protocol from embedded health", async () => {
    const guardModule = await importGuard();
    const createEmbeddedHealthPayload = guardModule.createEmbeddedHealthPayload as (input: {
      protocol: number;
      readiness: string;
      version: string;
    }) => Record<string, unknown>;

    expect(
      createEmbeddedHealthPayload({
        protocol: 1,
        readiness: "ready",
        version: "2.7.0",
      }),
    ).toEqual({ protocol: 1, readiness: "ready", version: "2.7.0" });

    const healthSource = readUpstream("server/src/routes/health.ts");
    expect(healthSource).toContain("createEmbeddedHealthPayload(");
    expect(healthSource).toContain("embeddedGuardHealth");
  });
});

describe("Sidecar mutation gate", () => {
  it("rejects new mutating HTTP/raw-WS work before handlers and drains only admitted work", async () => {
    const guardModule = await importGuard();
    const createSidecarMutationGate = guardModule.createSidecarMutationGate as (input: {
      operations: Readonly<Record<string, { sideEffect: "read" | "mutating" }>>;
    }) => {
      close(input: { attemptId: string; barrierId: string }): void;
      run<T>(input: {
        handler: () => Promise<T> | T;
        operationId: string;
        surface: "http" | "company-live-upgrade" | "terminal-upgrade";
      }): Promise<T>;
      waitForDrain(input: { attemptId: string; barrierId: string }): Promise<void>;
    };
    const gate = createSidecarMutationGate({
      operations: {
        "company.get": { sideEffect: "read" },
        "company.update": { sideEffect: "mutating" },
      },
    });

    let releaseFirst!: () => void;
    const firstBarrier = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let admitted = 0;
    const first = gate.run({
      handler: async () => {
        admitted += 1;
        await firstBarrier;
        return "first-complete";
      },
      operationId: "company.update",
      surface: "http",
    });
    await Promise.resolve();
    expect(admitted).toBe(1);

    const barrier = { attemptId: "upgrade-attempt-1", barrierId: "write-fence-1" };
    gate.close(barrier);
    let drained = false;
    const drain = gate.waitForDrain(barrier).then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);

    for (const surface of ["http", "company-live-upgrade", "terminal-upgrade"] as const) {
      let rejectedHandlerCalls = 0;
      await expect(
        gate.run({
          handler: () => {
            rejectedHandlerCalls += 1;
          },
          operationId: "company.update",
          surface,
        }),
      ).rejects.toMatchObject({ code: "MUTATION_GATE_CLOSED" });
      expect(rejectedHandlerCalls, `${surface} must reject before its business handler`).toBe(0);
    }
    expect(admitted, "rejected requests must not enter the in-flight mutation count").toBe(1);
    await expect(
      gate.run({
        handler: () => undefined,
        operationId: "company.delete-by-name-prefix",
        surface: "http",
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_OPERATION" });

    releaseFirst();
    await expect(first).resolves.toBe("first-complete");
    await drain;
    expect(drained).toBe(true);
    await expect(
      gate.waitForDrain({ attemptId: "upgrade-attempt-1", barrierId: "wrong-barrier" }),
    ).rejects.toMatchObject({ code: "MUTATION_BARRIER_MISMATCH" });
  });
});
