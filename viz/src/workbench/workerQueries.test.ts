import { describe, expect, it } from "vitest";
import {
  createSequentialRequestIds,
  createWorkerQueryTracker,
  WorkerQueryTracker,
  type QueryResponseShape,
} from "./workerQueries";

type Request = { type: string; value?: number };
type Response = QueryResponseShape & { payload?: string };

const reply = (requestId: number, type = "HISTORY", extra: Partial<Response> = {}): Response => ({
  requestId,
  type,
  ...extra,
});

describe("worker query registration and correlation", () => {
  it("registers, correlates by id and response type, and resolves its promise", async () => {
    const tracker = new WorkerQueryTracker<Request, Response>({
      generateRequestId: createSequentialRequestIds(10),
    });
    const query = tracker.register({
      kind: "QUERY_HISTORY",
      key: "history:changes:0",
      request: { type: "QUERY_HISTORY", value: 1 },
    });
    expect(query.ok).toBe(true);
    if (!query.ok) return;
    expect(query.requestId).toBe(10);
    expect(query.responseType).toBe("HISTORY");
    expect(query.request).toEqual({ type: "QUERY_HISTORY", value: 1 });
    expect(tracker.settle(reply(11))).toMatchObject({ status: "ignored", reason: "unknown-request" });
    expect(tracker.settle(reply(10, "HISTORY", { payload: "ok" }))).toMatchObject({
      status: "settled",
      outcome: { ok: true, requestId: 10, value: { requestId: 10, type: "HISTORY", payload: "ok" } },
    });
    await expect(query.promise).resolves.toMatchObject({ ok: true, key: "history:changes:0" });
    expect(tracker.stats()).toMatchObject({ pending: 0, totalSucceeded: 1 });
  });

  it("fails a matching request on wrong type or generation and cleans it up", async () => {
    const tracker = createWorkerQueryTracker<Request, Response>({ loadGeneration: 4 });
    const wrongType = tracker.register({
      kind: "QUERY_HISTORY", key: "wrong-type", requestId: 1, loadGeneration: 4,
    });
    const wrongGeneration = tracker.register({
      kind: "QUERY_HISTORY", key: "wrong-generation", requestId: 2, loadGeneration: 4,
    });
    expect(wrongType.ok && tracker.settle(reply(1, "THREADS"))).toMatchObject({
      status: "settled", outcome: { ok: false, reason: "response-type-mismatch", expectedType: "HISTORY" },
    });
    expect(wrongGeneration.ok && tracker.settle(reply(2, "HISTORY", { loadGeneration: 5 }))).toMatchObject({
      status: "settled", outcome: { ok: false, reason: "load-generation-mismatch" },
    });
    if (wrongType.ok) await expect(wrongType.promise).resolves.toMatchObject({ ok: false });
    if (wrongGeneration.ok) await expect(wrongGeneration.promise).resolves.toMatchObject({ ok: false });
    expect(tracker.stats().pending).toBe(0);
  });

  it("rejects stale registrations and ignores responses without usable ids", () => {
    const tracker = createWorkerQueryTracker({ epoch: 2, loadGeneration: 3 });
    expect(tracker.register({ kind: "K", key: "old-epoch", requestId: 1, epoch: 1 })).toMatchObject({
      ok: false, reason: "stale-epoch",
    });
    expect(tracker.register({ kind: "K", key: "old-generation", requestId: 2, loadGeneration: 2 })).toMatchObject({
      ok: false, reason: "stale-load-generation",
    });
    expect(tracker.settle({ type: "X" })).toMatchObject({ status: "ignored", reason: "missing-request-id" });
  });
});

describe("worker query invalidation and bounded retry", () => {
  it("invalidates a selected epoch and older generations, resolving every waiter", async () => {
    const tracker = createWorkerQueryTracker<Request, Response>({ epoch: 1, loadGeneration: 2 });
    const byEpoch = tracker.register({ kind: "K", key: "epoch", requestId: 1, epoch: 1 });
    const byGeneration = tracker.register({ kind: "K", key: "generation", requestId: 2, epoch: 2, loadGeneration: 2 });
    expect(tracker.invalidateEpoch(1)).toMatchObject({ pending: 1, keys: ["epoch"] });
    expect(tracker.invalidateGeneration(3)).toMatchObject({ pending: 1, keys: ["generation"] });
    if (byEpoch.ok) await expect(byEpoch.promise).resolves.toMatchObject({ ok: false, reason: "epoch-invalidated" });
    if (byGeneration.ok) await expect(byGeneration.promise).resolves.toMatchObject({
      ok: false, reason: "generation-invalidated",
    });
    expect(tracker.stats().pending).toBe(0);
  });

  it("schedules retryable overflow with capped backoff and issues a fresh id only when due", async () => {
    let now = 100;
    const tracker = createWorkerQueryTracker<Request, Response>({
      generateRequestId: createSequentialRequestIds(20),
      now: () => now,
      retry: { maxRetries: 3, maxQueueSize: 1, baseDelayMs: 10, maxDelayMs: 15 },
    });
    const first = tracker.register({ kind: "QUERY_HISTORY", key: "retry", request: { type: "QUERY_HISTORY" } });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const overflow = tracker.settle(reply(first.requestId, "ERROR", {
      code: "QUERY_QUEUE_FULL", retryable: true,
    }));
    expect(overflow).toMatchObject({
      status: "settled",
      outcome: { ok: false, reason: "queue-full", retryScheduled: true, retryAfterMs: 10, retryAttempt: 1 },
      retry: { key: "retry", attempt: 1, delayMs: 10, notBefore: 110 },
    });
    await expect(first.promise).resolves.toMatchObject({ ok: false, reason: "queue-full" });
    expect(tracker.takeRetry("retry", { now: 109 })).toMatchObject({ ok: false, reason: "not-due", retryAfterMs: 1 });
    now = 110;
    const retried = tracker.takeRetry("retry", { now, requestId: 99 });
    expect(retried).toMatchObject({ ok: true, requestId: 99, attempt: 1, retryEntry: { delayMs: 10 } });
    expect(tracker.stats()).toMatchObject({ retryQueue: 0, totalRetriesIssued: 1 });
  });

  it("bounds retry queue and pending keys, rejects duplicates, and leaves no waiter hanging", async () => {
    const tracker = createWorkerQueryTracker<Request, Response>({
      maxPending: 1,
      retry: { maxRetries: 2, maxQueueSize: 1, baseDelayMs: 5, maxDelayMs: 8 },
    });
    const active = tracker.register({ kind: "K", key: "active", requestId: 1 });
    expect(tracker.register({ kind: "K", key: "active", requestId: 2 })).toMatchObject({
      ok: false, reason: "duplicate-key",
    });
    expect(tracker.register({ kind: "K", key: "full", requestId: 3 })).toMatchObject({
      ok: false, reason: "tracker-full",
    });
    const queued = tracker.scheduleRetry({ kind: "K", key: "queued", request: { type: "K" }, now: 0 });
    expect(queued).toMatchObject({ ok: true, created: true });
    const fullQueue = tracker.scheduleRetry({ kind: "K", key: "other", now: 0 });
    expect(fullQueue).toMatchObject({ ok: false, reason: "retry-queue-full" });
    expect(tracker.invalidate(1)).toMatchObject({
      pending: 1,
      retriesRemoved: 1,
      keys: expect.arrayContaining(["active", "queued"]),
    });
    if (active.ok) await expect(active.promise).resolves.toMatchObject({ ok: false, reason: "epoch-invalidated" });
    expect(tracker.stats()).toMatchObject({ pending: 0, activeKeys: 0, retryQueue: 0 });
    expect(tracker.cancelAll()).toMatchObject({ pending: 0, retriesRemoved: 0 });
  });
});
