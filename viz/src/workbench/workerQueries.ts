/**
 * Pure request lifecycle bookkeeping for read-only worker queries.
 *
 * This module never posts messages, starts timers, or touches the worker. The
 * caller owns transport and side effects; the tracker owns correlation,
 * invalidation, bounded retries, and diagnostics. Its response shape is
 * structurally compatible with `src/worker/protocol.ts`, so it can be wired in
 * without changing the worker protocol.
 *
 * Typical wiring:
 *
 * ```ts
 * const queries = new WorkerQueryTracker<WorkerRequest, WorkerResponse>({
 *   maxPending: 128,
 *   generateRequestId: createSequentialRequestIds(1),
 * });
 *
 * const pending = queries.register({
 *   kind: "QUERY_HISTORY",
 *   key: `history:changes:${offset}`,
 *   epoch: historyEpochRef.current,
 *   loadGeneration: workerLoadGenerationRef.current,
 *   request: { type: "QUERY_HISTORY", scope: "changes", offset, limit },
 * });
 * if (!pending.ok) { ... }
 * worker.postMessage({ ...pending.request!, requestId: pending.requestId });
 * const outcome = await pending.promise;
 *
 * // On worker messages:
 * const settled = queries.settle(response);
 * if (settled.status === "settled" && !settled.outcome.ok &&
 *     settled.outcome.reason === "queue-full" && settled.retry) {
 *   // Optionally set a caller-owned timer for `settled.retry.notBefore` then
 *   // call queries.takeRetry(settled.retry.key) and post the fresh requestId.
 * }
 *
 * // On LOAD/RESET or history epoch changes:
 * queries.invalidateGeneration(nextLoadGeneration);
 * queries.invalidate(nextHistoryEpoch);
 * ```
 *
 * Every registered promise resolves with a discriminated `QueryOutcome`; it
 * never rejects, so invalidated or superseded waiters cannot leave unhandled
 * promise rejections or hang forever. A failed outcome carries a deterministic
 * `reason` and the pending entry is always removed before the promise settles.
 */

/** Callback used by the tracker to mint a request id when the caller omits one. */
export type GenerateRequestId = (kind: string, key: string) => number;

/** Minimal structural response shape shared by all tracked worker replies. */
export type QueryResponseShape = {
  type?: string;
  requestId?: number;
  loadGeneration?: number;
  code?: string;
  retryable?: boolean;
  message?: string;
};

/** Default worker reply `type` for each query request kind that carries one. */
export const DEFAULT_RESPONSE_TYPE_BY_KIND: Readonly<Record<string, string>> = Object.freeze({
  READ_MEMORY: "MEMORY",
  INSPECT: "INSPECT",
  INSPECT_OBJECT: "OBJECT",
  QUERY_HISTORY: "HISTORY",
  GET_THREADS: "THREADS",
  INSPECT_THREAD: "THREAD_SNAPSHOT",
  INSPECT_GC_LIST: "GC_LIST",
  RESOLVE_INDEX: "INDEX",
  SYMBOLIC_EXEC: "SYMBOLIC",
});

export type QueryFailureReason =
  | "queue-full"
  | "stale-load-generation"
  | "load-generation-mismatch"
  | "response-type-mismatch"
  | "worker-error"
  | "epoch-invalidated"
  | "generation-invalidated"
  | "cancelled"
  | "superseded";

export type QueryFailureOutcome = {
  ok: false;
  requestId: number;
  key: string;
  kind: string;
  /** Zero for the original request; incremented for each fresh retry request. */
  attempt: number;
  epoch: number;
  loadGeneration: number;
  reason: QueryFailureReason;
  message?: string;
  code?: string;
  retryable?: boolean;
  /** Present for retryable `QUERY_QUEUE_FULL` responses. */
  retryScheduled?: boolean;
  retryAfterMs?: number;
  /** One-based attempt number of the queued retry, when scheduled. */
  retryAttempt?: number;
  retryUnavailableReason?:
    | "max-retries"
    | "retry-queue-full"
    | "not-retryable"
    | "retry-not-scheduled";
  expectedType?: string;
  actualType?: string;
};

export type QuerySuccessOutcome<TResponse extends QueryResponseShape> = {
  ok: true;
  requestId: number;
  key: string;
  kind: string;
  attempt: number;
  epoch: number;
  loadGeneration: number;
  value: TResponse;
};

export type QueryOutcome<TResponse extends QueryResponseShape = QueryResponseShape> =
  | QuerySuccessOutcome<TResponse>
  | QueryFailureOutcome;

export type RetryPolicyOptions = {
  /** Retries allowed after the initial request. Default 3. */
  maxRetries?: number;
  /** Maximum queued retry entries across all keys. Default 64. */
  maxQueueSize?: number;
  /** First retry delay, doubled per attempt and capped by `maxDelayMs`. Default 50. */
  baseDelayMs?: number;
  /** Upper bound for retry delay metadata. Default 1000. */
  maxDelayMs?: number;
};

export type WorkerQueryTrackerOptions<TRequest = unknown> = {
  /** Maximum simultaneously pending queries. Default 128. */
  maxPending?: number;
  /** Initial epoch/token used when registrations omit one. Default 0. */
  epoch?: number;
  /** Initial load generation used when registrations omit one. Default 0. */
  loadGeneration?: number;
  /** Injectable request id allocator; required only if callers omit requestId. */
  generateRequestId?: GenerateRequestId;
  /** Injectable clock used only for retry `notBefore` metadata. Default `Date.now`. */
  now?: () => number;
  retry?: RetryPolicyOptions;
  /** Optional override/extension of `DEFAULT_RESPONSE_TYPE_BY_KIND`. */
  responseTypeForKind?: (kind: string) => string | undefined;
  /**
   * How many recently settled request ids to remember so reused ids can be
   * rejected before a late response for the old request mis-correlates with a
   * new one. Default 4096; 0 disables the memory.
   */
  rememberRetiredRequestIds?: number;
};

export type RegisterQueryOptions<TRequest = unknown> = {
  kind: string;
  key: string;
  /** Unique id; if omitted, the tracker calls `generateRequestId`. */
  requestId?: number;
  /** Defaults to the tracker's current epoch; may not be below it. */
  epoch?: number;
  /** Defaults to the tracker's current load generation; may not be below it. */
  loadGeneration?: number;
  /** Opaque request payload preserved for retries. */
  request?: TRequest;
  /** Expected success reply `type`; defaults from the query kind mapping. */
  responseType?: string;
  /** Per-query override of the tracker retry limit. */
  maxRetries?: number;
  /** If true, settle an existing query for the same key as `superseded`. */
  replaceExisting?: boolean;
};

export type RegisterFailureReason =
  | "invalid-kind"
  | "invalid-key"
  | "invalid-request-id"
  | "invalid-epoch"
  | "invalid-load-generation"
  | "invalid-max-retries"
  | "missing-request-id-generator"
  | "duplicate-request-id"
  | "retired-request-id"
  | "duplicate-key"
  | "tracker-full"
  | "stale-epoch"
  | "stale-load-generation";

export type RegisterFailure = {
  ok: false;
  reason: RegisterFailureReason;
  message: string;
};

export type RegisterSuccess<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
> = {
  ok: true;
  requestId: number;
  key: string;
  kind: string;
  epoch: number;
  loadGeneration: number;
  responseType?: string;
  /** Zero for an initial request, one or more for retries. */
  attempt: number;
  request: TRequest | undefined;
  promise: Promise<QueryOutcome<TResponse>>;
  /** Settles this query as cancelled if it is still pending. */
  cancel: () => boolean;
};

export type RegisterResult<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
> = RegisterSuccess<TRequest, TResponse> | RegisterFailure;

export type SettleResult<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
> =
  | {
      status: "ignored";
      reason: "missing-request-id" | "invalid-request-id" | "unknown-request";
      requestId?: number;
    }
  | {
      status: "settled";
      requestId: number;
      key: string;
      kind: string;
      outcome: QueryOutcome<TResponse>;
      /** Present when a retryable queue-full response created a retry entry. */
      retry?: RetryQueueEntry<TRequest>;
    };

export type PendingQueryInfo<TRequest = unknown> = {
  requestId: number;
  key: string;
  kind: string;
  epoch: number;
  loadGeneration: number;
  attempt: number;
  maxRetries: number;
  responseType?: string;
  request: TRequest | undefined;
};

export type RetryQueueEntry<TRequest = unknown> = Readonly<{
  key: string;
  kind: string;
  epoch: number;
  loadGeneration: number;
  request: TRequest | undefined;
  responseType?: string;
  /** One-based retry attempt that this entry will issue. */
  attempt: number;
  maxRetries: number;
  delayMs: number;
  /** Caller-clock timestamp before which the retry should not be issued. */
  notBefore: number;
  lastCode?: string;
  lastMessage?: string;
}>;

export type ScheduleRetryOptions<TRequest = unknown> = {
  key: string;
  kind: string;
  request?: TRequest;
  epoch?: number;
  loadGeneration?: number;
  responseType?: string;
  /** Retries already consumed; the queued entry becomes attempt + 1. Default 0. */
  previousAttempts?: number;
  maxRetries?: number;
  lastCode?: string;
  lastMessage?: string;
  now?: number;
};

export type ScheduleRetryResult<TRequest = unknown> =
  | { ok: true; created: boolean; entry: RetryQueueEntry<TRequest> }
  | {
      ok: false;
      reason:
        | "invalid-key"
        | "invalid-kind"
        | "invalid-epoch"
        | "invalid-load-generation"
        | "invalid-retry-options"
        | "stale-epoch"
        | "stale-load-generation"
        | "key-active"
        | "retry-exhausted"
        | "retry-queue-full";
      message: string;
    };

export type TakeRetryOptions = {
  now?: number;
  /** Optional fresh id; otherwise `generateRequestId` is called. */
  requestId?: number;
};

export type TakeRetryFailureReason =
  | "retry-not-found"
  | "not-due"
  | "key-active"
  | RegisterFailureReason;

export type TakeRetryResult<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
> =
  | (RegisterSuccess<TRequest, TResponse> & {
      retryEntry: RetryQueueEntry<TRequest>;
    })
  | {
      ok: false;
      reason: TakeRetryFailureReason;
      message: string;
      retryAfterMs?: number;
      entry?: RetryQueueEntry<TRequest>;
    };

export type InvalidationSummary = {
  pending: number;
  retriesRemoved: number;
  keys: string[];
  epoch: number;
  loadGeneration: number;
};

export type WorkerQueryTrackerStats = {
  pending: number;
  activeKeys: number;
  pendingByKind: Record<string, number>;
  retryQueue: number;
  retryQueueByKind: Record<string, number>;
  epoch: number;
  loadGeneration: number;
  maxPending: number;
  maxRetryQueue: number;
  retiredRequestIds: number;
  totalRegistered: number;
  totalRegistrationFailures: number;
  totalSettled: number;
  totalSucceeded: number;
  totalFailed: number;
  totalIgnored: number;
  totalInvalidatedByEpoch: number;
  totalInvalidatedByGeneration: number;
  totalCancelled: number;
  totalSuperseded: number;
  totalOverflows: number;
  totalRetriesScheduled: number;
  totalRetriesIssued: number;
  totalRetriesExhausted: number;
  totalRetriesDropped: number;
  totalRetriesRejected: number;
};

type PendingRecord<TRequest, TResponse extends QueryResponseShape> = {
  requestId: number;
  key: string;
  kind: string;
  epoch: number;
  loadGeneration: number;
  request: TRequest | undefined;
  responseType?: string;
  attempt: number;
  maxRetries: number;
  resolve: (outcome: QueryOutcome<TResponse>) => void;
};

type Counters = {
  totalRegistered: number;
  totalRegistrationFailures: number;
  totalSettled: number;
  totalSucceeded: number;
  totalFailed: number;
  totalIgnored: number;
  totalInvalidatedByEpoch: number;
  totalInvalidatedByGeneration: number;
  totalCancelled: number;
  totalSuperseded: number;
  totalOverflows: number;
  totalRetriesScheduled: number;
  totalRetriesIssued: number;
  totalRetriesExhausted: number;
  totalRetriesDropped: number;
  totalRetriesRejected: number;
};

type InternalRegisterOptions = {
  attempt?: number;
  consumingRetry?: boolean;
};

function requireInteger(value: number, min: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer >= ${min}`);
  }
  return value;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isValidRequestId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function computeRetryDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exponent = Math.max(0, Math.min(30, attempt - 1));
  return Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
}

/**
 * Convenience allocator for callers that do not already own a request id
 * sequence. It is monotonic and does not make wire calls.
 */
export function createSequentialRequestIds(start = 1): () => number {
  let next = requireInteger(start, 0, "start");
  return () => {
    const value = next;
    if (!Number.isSafeInteger(next + 1)) {
      throw new RangeError("request id sequence exhausted");
    }
    next += 1;
    return value;
  };
}

export function createWorkerQueryTracker<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
>(
  options: WorkerQueryTrackerOptions<TRequest> = {},
): WorkerQueryTracker<TRequest, TResponse> {
  return new WorkerQueryTracker<TRequest, TResponse>(options);
}

/**
 * Correlates worker query responses with pending requests and owns bounded
 * retry metadata. All methods are synchronous except that pending callers await
 * the returned promise. No internal timers or asynchronous work are started.
 */
export class WorkerQueryTracker<
  TRequest = unknown,
  TResponse extends QueryResponseShape = QueryResponseShape,
> {
  private readonly maxPending: number;
  private readonly now: () => number;
  private readonly generateRequestId?: GenerateRequestId;
  private readonly responseTypeForKind?: (kind: string) => string | undefined;
  private readonly retryPolicy: Required<RetryPolicyOptions>;
  private readonly rememberRetiredRequestIds: number;

  private readonly pending = new Map<number, PendingRecord<TRequest, TResponse>>();
  private readonly activeKeys = new Map<string, number>();
  private readonly retryQueue = new Map<string, RetryQueueEntry<TRequest>>();
  private readonly retiredIds = new Set<number>();
  private readonly retiredOrder: number[] = [];

  private _epoch: number;
  private _loadGeneration: number;
  private readonly counters: Counters = {
    totalRegistered: 0,
    totalRegistrationFailures: 0,
    totalSettled: 0,
    totalSucceeded: 0,
    totalFailed: 0,
    totalIgnored: 0,
    totalInvalidatedByEpoch: 0,
    totalInvalidatedByGeneration: 0,
    totalCancelled: 0,
    totalSuperseded: 0,
    totalOverflows: 0,
    totalRetriesScheduled: 0,
    totalRetriesIssued: 0,
    totalRetriesExhausted: 0,
    totalRetriesDropped: 0,
    totalRetriesRejected: 0,
  };

  constructor(options: WorkerQueryTrackerOptions<TRequest> = {}) {
    this.maxPending = requireInteger(options.maxPending ?? 128, 1, "maxPending");
    this._epoch = requireInteger(options.epoch ?? 0, 0, "epoch");
    this._loadGeneration = requireInteger(options.loadGeneration ?? 0, 0, "loadGeneration");
    this.rememberRetiredRequestIds = requireInteger(
      options.rememberRetiredRequestIds ?? 4096,
      0,
      "rememberRetiredRequestIds",
    );
    this.generateRequestId = options.generateRequestId;
    this.responseTypeForKind = options.responseTypeForKind;
    this.now = options.now ?? (() => Date.now());

    const retry = options.retry ?? {};
    const baseDelayMs = retry.baseDelayMs ?? 50;
    const maxDelayMs = retry.maxDelayMs ?? 1000;
    if (typeof baseDelayMs !== "number" || !Number.isFinite(baseDelayMs) || baseDelayMs < 0) {
      throw new RangeError("retry.baseDelayMs must be a finite number >= 0");
    }
    if (typeof maxDelayMs !== "number" || !Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
      throw new RangeError("retry.maxDelayMs must be a finite number >= 0");
    }
    this.retryPolicy = {
      maxRetries: requireInteger(retry.maxRetries ?? 3, 0, "retry.maxRetries"),
      maxQueueSize: requireInteger(retry.maxQueueSize ?? 64, 0, "retry.maxQueueSize"),
      baseDelayMs,
      maxDelayMs,
    };
  }

  get epoch(): number {
    return this._epoch;
  }

  get loadGeneration(): number {
    return this._loadGeneration;
  }

  /**
   * Registers a pending query. Fails synchronously without changing state if
   * the key is already active, the id is duplicated/retired, the tracker is at
   * capacity, or metadata is stale.
   */
  register(options: RegisterQueryOptions<TRequest>): RegisterResult<TRequest, TResponse> {
    return this.registerInternal(options, {});
  }

  private registerInternal(
    options: RegisterQueryOptions<TRequest>,
    internal: InternalRegisterOptions,
  ): RegisterResult<TRequest, TResponse> {
    const fail = (reason: RegisterFailureReason, message: string): RegisterFailure => {
      this.counters.totalRegistrationFailures += 1;
      return { ok: false, reason, message };
    };

    if (!isNonEmptyString(options.kind)) {
      return fail("invalid-kind", "Query kind must be a non-empty string.");
    }
    if (!isNonEmptyString(options.key)) {
      return fail("invalid-key", "Query key must be a non-empty string.");
    }

    const epoch = options.epoch ?? this._epoch;
    if (!Number.isSafeInteger(epoch) || epoch < 0) {
      return fail("invalid-epoch", "Epoch must be a non-negative integer.");
    }
    if (epoch < this._epoch) {
      return fail(
        "stale-epoch",
        `Epoch ${epoch} is older than current epoch ${this._epoch}.`,
      );
    }

    const loadGeneration = options.loadGeneration ?? this._loadGeneration;
    if (!Number.isSafeInteger(loadGeneration) || loadGeneration < 0) {
      return fail("invalid-load-generation", "loadGeneration must be a non-negative integer.");
    }
    if (loadGeneration < this._loadGeneration) {
      return fail(
        "stale-load-generation",
        `Load generation ${loadGeneration} is older than current generation ${this._loadGeneration}.`,
      );
    }

    const maxRetries = options.maxRetries ?? this.retryPolicy.maxRetries;
    if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
      return fail("invalid-max-retries", "maxRetries must be a non-negative integer.");
    }

    let requestId = options.requestId;
    if (requestId === undefined) {
      if (!this.generateRequestId) {
        return fail(
          "missing-request-id-generator",
          "No requestId was supplied and no generateRequestId callback is configured.",
        );
      }
      try {
        requestId = this.generateRequestId(options.kind, options.key);
      } catch (error) {
        return fail(
          "invalid-request-id",
          `generateRequestId failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (!isValidRequestId(requestId)) {
      return fail("invalid-request-id", "requestId must be a non-negative safe integer.");
    }
    if (this.pending.has(requestId)) {
      return fail("duplicate-request-id", `Request id ${requestId} is already pending.`);
    }
    if (this.isRetired(requestId)) {
      return fail("retired-request-id", `Request id ${requestId} was already used.`);
    }

    const existingForId = this.activeKeys.get(options.key);
    if (existingForId !== undefined && !options.replaceExisting) {
      return fail(
        "duplicate-key",
        `Query key "${options.key}" already has pending request ${existingForId}.`,
      );
    }
    const willFreeKey = options.replaceExisting === true && existingForId !== undefined;
    if (this.pending.size >= this.maxPending && !willFreeKey) {
      return fail("tracker-full", `At most ${this.maxPending} queries may be pending at once.`);
    }

    const attempt = internal.attempt ?? 0;
    const responseType = this.resolveResponseType(options.kind, options.responseType);

    if (willFreeKey) {
      const existing = this.pending.get(existingForId);
      if (existing) {
        const outcome = this.buildFailure(
          existing,
          "superseded",
          `Superseded by a new query for key "${options.key}".`,
        );
        this.completePending(existing, outcome);
      }
    }

    if (this.retryQueue.has(options.key)) {
      this.retryQueue.delete(options.key);
      if (!internal.consumingRetry) this.counters.totalRetriesDropped += 1;
    }

    let resolve!: (outcome: QueryOutcome<TResponse>) => void;
    const promise = new Promise<QueryOutcome<TResponse>>((resolver) => {
      resolve = resolver;
    });
    const record: PendingRecord<TRequest, TResponse> = {
      requestId,
      key: options.key,
      kind: options.kind,
      epoch,
      loadGeneration,
      request: options.request,
      responseType,
      attempt,
      maxRetries,
      resolve,
    };
    this.pending.set(requestId, record);
    this.activeKeys.set(options.key, requestId);
    this.counters.totalRegistered += 1;

    return {
      ok: true,
      requestId,
      key: options.key,
      kind: options.kind,
      epoch,
      loadGeneration,
      ...(responseType !== undefined ? { responseType } : {}),
      attempt,
      request: options.request,
      promise,
      cancel: () => this.cancel(requestId),
    };
  }

  /**
   * Correlates a worker response by `requestId` and settles the matching query.
   * Unknown, missing-id, stale-generation, and mismatched responses are
   * rejected deterministically: unknown responses are ignored without touching
   * pending state, while a response matching a pending id but carrying wrong
   * metadata fails that waiter and cleans it up.
   */
  settle(response: TResponse): SettleResult<TRequest, TResponse> {
    const requestId = response.requestId;
    if (requestId === undefined) {
      this.counters.totalIgnored += 1;
      return { status: "ignored", reason: "missing-request-id" };
    }
    if (!isValidRequestId(requestId)) {
      this.counters.totalIgnored += 1;
      return {
        status: "ignored",
        reason: "invalid-request-id",
        ...(typeof requestId === "number" ? { requestId } : {}),
      };
    }
    const pending = this.pending.get(requestId);
    if (!pending) {
      this.counters.totalIgnored += 1;
      return { status: "ignored", reason: "unknown-request", requestId };
    }

    const type = typeof response.type === "string" ? response.type : undefined;
    const responseGeneration =
      typeof response.loadGeneration === "number" ? response.loadGeneration : undefined;

    if (responseGeneration !== undefined && responseGeneration < pending.loadGeneration) {
      return this.settleFailure(pending, "stale-load-generation", {
        message: `Response generation ${responseGeneration} is older than request generation ${pending.loadGeneration}.`,
      });
    }
    if (pending.loadGeneration < this._loadGeneration) {
      return this.settleFailure(pending, "stale-load-generation", {
        message: `Request generation ${pending.loadGeneration} is older than current generation ${this._loadGeneration}.`,
      });
    }
    if (response.code === "STALE_LOAD_GENERATION") {
      return this.settleFailure(pending, "stale-load-generation", {
        ...(response.message !== undefined ? { message: response.message } : {}),
        code: response.code,
      });
    }
    if (responseGeneration !== undefined && responseGeneration !== pending.loadGeneration) {
      return this.settleFailure(pending, "load-generation-mismatch", {
        message: `Response generation ${responseGeneration} does not match request generation ${pending.loadGeneration}.`,
      });
    }

    if (type === "ERROR") {
      if (response.code === "QUERY_QUEUE_FULL") {
        return this.settleOverflow(pending, response);
      }
      return this.settleFailure(pending, "worker-error", {
        ...(response.message !== undefined ? { message: response.message } : {}),
        ...(response.code !== undefined ? { code: response.code } : {}),
        retryable: response.retryable === true,
      });
    }

    if (pending.responseType !== undefined && type !== pending.responseType) {
      return this.settleFailure(pending, "response-type-mismatch", {
        message: `Expected response type "${pending.responseType}" but received "${type ?? "<missing>"}".`,
        expectedType: pending.responseType,
        actualType: type ?? "<missing>",
      });
    }

    const outcome: QuerySuccessOutcome<TResponse> = {
      ok: true,
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      attempt: pending.attempt,
      epoch: pending.epoch,
      loadGeneration: pending.loadGeneration,
      value: response,
    };
    this.completePending(pending, outcome);
    return {
      status: "settled",
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      outcome,
    };
  }

  private settleFailure(
    pending: PendingRecord<TRequest, TResponse>,
    reason: QueryFailureReason,
    extra: Partial<
      Omit<
        QueryFailureOutcome,
        | "ok"
        | "requestId"
        | "key"
        | "kind"
        | "attempt"
        | "epoch"
        | "loadGeneration"
        | "reason"
      >
    > = {},
  ): SettleResult<TRequest, TResponse> {
    const outcome = this.buildFailure(pending, reason, extra);
    this.completePending(pending, outcome);
    return {
      status: "settled",
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      outcome,
    };
  }

  private settleOverflow(
    pending: PendingRecord<TRequest, TResponse>,
    response: TResponse,
  ): SettleResult<TRequest, TResponse> {
    const retryable = response.retryable !== false;
    // Detach first so the retry scheduler observes the key as inactive.
    this.detachPending(pending);
    const outcome = this.buildFailure(pending, "queue-full", {
      ...(response.message !== undefined ? { message: response.message } : {}),
      ...(response.code !== undefined ? { code: response.code } : {}),
      retryable,
    });

    let retry: RetryQueueEntry<TRequest> | undefined;
    if (!retryable) {
      outcome.retryScheduled = false;
      outcome.retryUnavailableReason = "not-retryable";
    } else if (pending.attempt >= pending.maxRetries) {
      outcome.retryScheduled = false;
      outcome.retryUnavailableReason = "max-retries";
      this.counters.totalRetriesExhausted += 1;
    } else {
      const scheduled = this.scheduleRetry({
        key: pending.key,
        kind: pending.kind,
        request: pending.request,
        epoch: pending.epoch,
        loadGeneration: pending.loadGeneration,
        responseType: pending.responseType,
        previousAttempts: pending.attempt,
        maxRetries: pending.maxRetries,
        ...(response.code !== undefined ? { lastCode: response.code } : {}),
        ...(response.message !== undefined ? { lastMessage: response.message } : {}),
        now: this.now(),
      });
      if (scheduled.ok) {
        retry = scheduled.entry;
        outcome.retryScheduled = true;
        outcome.retryAfterMs = scheduled.entry.delayMs;
        outcome.retryAttempt = scheduled.entry.attempt;
      } else if (scheduled.reason === "retry-exhausted") {
        outcome.retryScheduled = false;
        outcome.retryUnavailableReason = "max-retries";
      } else if (scheduled.reason === "retry-queue-full") {
        outcome.retryScheduled = false;
        outcome.retryUnavailableReason = "retry-queue-full";
      } else {
        outcome.retryScheduled = false;
        outcome.retryUnavailableReason = "retry-not-scheduled";
      }
    }

    this.recordOutcome(outcome);
    pending.resolve(outcome);
    return {
      status: "settled",
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      outcome,
      ...(retry !== undefined ? { retry } : {}),
    };
  }

  /**
   * Queues a bounded retry entry for `key` without issuing a request. Overflow
   * responses schedule retries automatically; this method is also exposed for
   * callers that report queue-full separately. Repeated calls for the same key
   * return the existing entry and never duplicate or extend the retry chain.
   */
  scheduleRetry(options: ScheduleRetryOptions<TRequest>): ScheduleRetryResult<TRequest> {
    const fail = (
      reason: Exclude<ScheduleRetryResult<TRequest>, { ok: true }>["reason"],
      message: string,
    ): ScheduleRetryResult<TRequest> => {
      if (reason !== "retry-exhausted" && reason !== "invalid-key" && reason !== "invalid-kind") {
        this.counters.totalRetriesRejected += 1;
      }
      return { ok: false, reason, message };
    };

    if (!isNonEmptyString(options.key)) {
      return fail("invalid-key", "Retry key must be a non-empty string.");
    }
    if (!isNonEmptyString(options.kind)) {
      return fail("invalid-kind", "Retry kind must be a non-empty string.");
    }

    const epoch = options.epoch ?? this._epoch;
    if (!Number.isSafeInteger(epoch) || epoch < 0) {
      return fail("invalid-epoch", "Epoch must be a non-negative integer.");
    }
    if (epoch < this._epoch) {
      return fail("stale-epoch", `Epoch ${epoch} is older than current epoch ${this._epoch}.`);
    }
    const loadGeneration = options.loadGeneration ?? this._loadGeneration;
    if (!Number.isSafeInteger(loadGeneration) || loadGeneration < 0) {
      return fail("invalid-load-generation", "loadGeneration must be a non-negative integer.");
    }
    if (loadGeneration < this._loadGeneration) {
      return fail(
        "stale-load-generation",
        `Load generation ${loadGeneration} is older than current generation ${this._loadGeneration}.`,
      );
    }

    const previousAttempts = options.previousAttempts ?? 0;
    if (!Number.isSafeInteger(previousAttempts) || previousAttempts < 0) {
      return fail("invalid-retry-options", "previousAttempts must be a non-negative integer.");
    }
    const maxRetries = options.maxRetries ?? this.retryPolicy.maxRetries;
    if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
      return fail("invalid-retry-options", "maxRetries must be a non-negative integer.");
    }

    const existing = this.retryQueue.get(options.key);
    if (existing) {
      return { ok: true, created: false, entry: existing };
    }
    if (this.activeKeys.has(options.key)) {
      return fail(
        "key-active",
        `Query key "${options.key}" already has an active pending query.`,
      );
    }

    const nextAttempt = previousAttempts + 1;
    if (nextAttempt > maxRetries) {
      this.counters.totalRetriesExhausted += 1;
      return fail(
        "retry-exhausted",
        `Retry ${nextAttempt} exceeds maxRetries ${maxRetries} for key "${options.key}".`,
      );
    }
    if (this.retryQueue.size >= this.retryPolicy.maxQueueSize) {
      return fail(
        "retry-queue-full",
        `Retry queue is limited to ${this.retryPolicy.maxQueueSize} entries.`,
      );
    }

    const now = options.now ?? this.now();
    if (typeof now !== "number" || !Number.isFinite(now)) {
      return fail("invalid-retry-options", "Retry clock value must be a finite number.");
    }
    const delayMs = computeRetryDelay(
      nextAttempt,
      this.retryPolicy.baseDelayMs,
      this.retryPolicy.maxDelayMs,
    );
    const responseType = this.resolveResponseType(options.kind, options.responseType);
    const entry: RetryQueueEntry<TRequest> = Object.freeze({
      key: options.key,
      kind: options.kind,
      epoch,
      loadGeneration,
      request: options.request,
      ...(responseType !== undefined ? { responseType } : {}),
      attempt: nextAttempt,
      maxRetries,
      delayMs,
      notBefore: now + delayMs,
      ...(options.lastCode !== undefined ? { lastCode: options.lastCode } : {}),
      ...(options.lastMessage !== undefined ? { lastMessage: options.lastMessage } : {}),
    });
    this.retryQueue.set(options.key, entry);
    this.counters.totalRetriesScheduled += 1;
    return { ok: true, created: true, entry };
  }

  /**
   * Atomically consumes a due retry entry and registers a fresh pending query
   * with a new request id. No timer is started; callers use `entry.notBefore`
   * (or `dueRetries`) with their own scheduling.
   */
  takeRetry(
    key: string,
    options: TakeRetryOptions = {},
  ): TakeRetryResult<TRequest, TResponse> {
    const entry = this.retryQueue.get(key);
    if (!entry) {
      return { ok: false, reason: "retry-not-found", message: `No queued retry for key "${key}".` };
    }
    const now = options.now ?? this.now();
    if (entry.loadGeneration < this._loadGeneration) {
      this.retryQueue.delete(key);
      this.counters.totalRetriesDropped += 1;
      return {
        ok: false,
        reason: "stale-load-generation",
        message: `Retry generation ${entry.loadGeneration} is older than current generation ${this._loadGeneration}.`,
        entry,
      };
    }
    if (entry.epoch < this._epoch) {
      this.retryQueue.delete(key);
      this.counters.totalRetriesDropped += 1;
      return {
        ok: false,
        reason: "stale-epoch",
        message: `Retry epoch ${entry.epoch} is older than current epoch ${this._epoch}.`,
        entry,
      };
    }
    if (typeof now !== "number" || !Number.isFinite(now) || now < entry.notBefore) {
      const retryAfterMs =
        typeof now === "number" && Number.isFinite(now)
          ? Math.max(0, entry.notBefore - now)
          : entry.notBefore;
      return {
        ok: false,
        reason: "not-due",
        message: `Retry for key "${key}" is not due yet.`,
        retryAfterMs,
        entry,
      };
    }
    if (this.activeKeys.has(key)) {
      return {
        ok: false,
        reason: "key-active",
        message: `Query key "${key}" already has an active pending query.`,
        entry,
      };
    }

    const registration = this.registerInternal(
      {
        kind: entry.kind,
        key: entry.key,
        ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
        epoch: entry.epoch,
        loadGeneration: entry.loadGeneration,
        request: entry.request,
        ...(entry.responseType !== undefined ? { responseType: entry.responseType } : {}),
        maxRetries: entry.maxRetries,
      },
      { attempt: entry.attempt, consumingRetry: true },
    );
    if (!registration.ok) {
      if (registration.reason === "stale-epoch" || registration.reason === "stale-load-generation") {
        if (this.retryQueue.delete(key)) this.counters.totalRetriesDropped += 1;
      }
      return {
        ok: false,
        reason: registration.reason,
        message: registration.message,
        entry,
      };
    }

    this.counters.totalRetriesIssued += 1;
    return { ...registration, retryEntry: entry };
  }

  /** Returns all queued retries whose `notBefore` is at or before `now`. */
  dueRetries(now = this.now()): RetryQueueEntry<TRequest>[] {
    return Array.from(this.retryQueue.values())
      .filter((entry) => entry.notBefore <= now)
      .sort((a, b) => a.notBefore - b.notBefore || a.key.localeCompare(b.key));
  }

  /** Snapshots queued retry metadata in insertion order. */
  retryEntries(): RetryQueueEntry<TRequest>[] {
    return Array.from(this.retryQueue.values());
  }

  retryEntry(key: string): RetryQueueEntry<TRequest> | undefined {
    return this.retryQueue.get(key);
  }

  /** Drops a queued retry without issuing it. */
  discardRetry(key: string): boolean {
    if (!this.retryQueue.delete(key)) return false;
    this.counters.totalRetriesDropped += 1;
    return true;
  }

  /**
   * Advances the epoch (by one when omitted, otherwise to `nextEpoch`) and
   * settles every pending query as `epoch-invalidated`. Queued retries are
   * discarded as well, so no stale waiter or retry can survive the boundary.
   */
  invalidate(nextEpoch?: number): InvalidationSummary {
    const target = requireInteger(nextEpoch ?? this._epoch + 1, 0, "nextEpoch");
    if (target < this._epoch) {
      throw new RangeError(
        `nextEpoch ${target} must not be lower than current epoch ${this._epoch}`,
      );
    }
    this._epoch = target;
    const keys = new Set<string>();
    let settledCount = 0;
    for (const pending of Array.from(this.pending.values())) {
      const outcome = this.buildFailure(
        pending,
        "epoch-invalidated",
        `Invalidated by epoch ${this._epoch}.`,
      );
      if (this.completePending(pending, outcome)) {
        settledCount += 1;
        keys.add(pending.key);
      }
    }
    for (const entry of this.retryQueue.values()) keys.add(entry.key);
    const retriesRemoved = this.removeRetries(() => true);
    return {
      pending: settledCount,
      retriesRemoved,
      keys: Array.from(keys),
      epoch: this._epoch,
      loadGeneration: this._loadGeneration,
    };
  }

  /**
   * Selectively invalidates pending queries and retry entries tagged with
   * `epoch` (default: the tracker's current epoch). Does not change the epoch.
   */
  invalidateEpoch(epoch = this._epoch): InvalidationSummary {
    const target = requireInteger(epoch, 0, "epoch");
    const keys = new Set<string>();
    let settledCount = 0;
    for (const pending of Array.from(this.pending.values())) {
      if (pending.epoch !== target) continue;
      const outcome = this.buildFailure(
        pending,
        "epoch-invalidated",
        `Invalidated by epoch ${target}.`,
      );
      if (this.completePending(pending, outcome)) {
        settledCount += 1;
        keys.add(pending.key);
      }
    }
    const matchingRetries = Array.from(this.retryQueue.values()).filter((entry) => entry.epoch === target);
    for (const entry of matchingRetries) keys.add(entry.key);
    const retriesRemoved = this.removeRetries((entry) => entry.epoch === target);
    return {
      pending: settledCount,
      retriesRemoved,
      keys: Array.from(keys),
      epoch: this._epoch,
      loadGeneration: this._loadGeneration,
    };
  }

  /**
   * Advances to `loadGeneration` and settles pending queries (and discards
   * queued retries) from older generations. Pass `{ includeEqual: true }` to
   * also invalidate queries tagged with `loadGeneration` itself.
   */
  invalidateGeneration(
    loadGeneration: number,
    options: { includeEqual?: boolean } = {},
  ): InvalidationSummary {
    const target = requireInteger(loadGeneration, 0, "loadGeneration");
    const includeEqual = options.includeEqual === true;
    this._loadGeneration = Math.max(this._loadGeneration, target);
    const matches = (generation: number) =>
      generation < loadGeneration || (includeEqual && generation === loadGeneration);

    const keys = new Set<string>();
    let settledCount = 0;
    for (const pending of Array.from(this.pending.values())) {
      if (!matches(pending.loadGeneration)) continue;
      const outcome = this.buildFailure(
        pending,
        "generation-invalidated",
        `Invalidated by load generation ${this._loadGeneration}.`,
      );
      if (this.completePending(pending, outcome)) {
        settledCount += 1;
        keys.add(pending.key);
      }
    }
    const matchingRetries = Array.from(this.retryQueue.values()).filter((entry) => matches(entry.loadGeneration));
    for (const entry of matchingRetries) keys.add(entry.key);
    const retriesRemoved = this.removeRetries((entry) => matches(entry.loadGeneration));
    return {
      pending: settledCount,
      retriesRemoved,
      keys: Array.from(keys),
      epoch: this._epoch,
      loadGeneration: this._loadGeneration,
    };
  }

  /** Settles one pending query as cancelled, if it is still pending. */
  cancel(requestId: number): boolean {
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    const outcome = this.buildFailure(pending, "cancelled", "Query was cancelled.");
    return this.completePending(pending, outcome);
  }

  /**
   * Cancels the active query for `key` and drops any queued retry for it.
   * Returns true when either existed.
   */
  cancelKey(key: string, reason: "cancelled" | "superseded" = "cancelled"): boolean {
    let changed = false;
    const requestId = this.activeKeys.get(key);
    if (requestId !== undefined) {
      const pending = this.pending.get(requestId);
      if (pending) {
        const outcome = this.buildFailure(
          pending,
          reason,
          reason === "superseded" ? "Query was superseded." : "Query was cancelled.",
        );
        if (this.completePending(pending, outcome)) changed = true;
      }
    }
    if (this.retryQueue.delete(key)) {
      this.counters.totalRetriesDropped += 1;
      changed = true;
    }
    return changed;
  }

  /** Settles every pending query and clears the retry queue. */
  cancelAll(reason: "cancelled" | "superseded" = "cancelled"): InvalidationSummary {
    const keys = new Set<string>();
    let settledCount = 0;
    for (const pending of Array.from(this.pending.values())) {
      const outcome = this.buildFailure(
        pending,
        reason,
        reason === "superseded" ? "Query was superseded." : "Query was cancelled.",
      );
      if (this.completePending(pending, outcome)) {
        settledCount += 1;
        keys.add(pending.key);
      }
    }
    const retriesRemoved = this.removeRetries(() => true);
    return {
      pending: settledCount,
      retriesRemoved,
      keys: Array.from(keys),
      epoch: this._epoch,
      loadGeneration: this._loadGeneration,
    };
  }

  getPending(requestId: number): PendingQueryInfo<TRequest> | undefined {
    const pending = this.pending.get(requestId);
    return pending ? this.snapshotPending(pending) : undefined;
  }

  hasPendingKey(key: string): boolean {
    return this.activeKeys.has(key);
  }

  pendingQueries(): PendingQueryInfo<TRequest>[] {
    return Array.from(this.pending.values(), (pending) => this.snapshotPending(pending));
  }

  /** Live counts and monotonic lifecycle counters for diagnostics/tests. */
  stats(): WorkerQueryTrackerStats {
    const pendingByKind: Record<string, number> = {};
    for (const pending of this.pending.values()) {
      pendingByKind[pending.kind] = (pendingByKind[pending.kind] ?? 0) + 1;
    }
    const retryQueueByKind: Record<string, number> = {};
    for (const entry of this.retryQueue.values()) {
      retryQueueByKind[entry.kind] = (retryQueueByKind[entry.kind] ?? 0) + 1;
    }
    return {
      pending: this.pending.size,
      activeKeys: this.activeKeys.size,
      pendingByKind,
      retryQueue: this.retryQueue.size,
      retryQueueByKind,
      epoch: this._epoch,
      loadGeneration: this._loadGeneration,
      maxPending: this.maxPending,
      maxRetryQueue: this.retryPolicy.maxQueueSize,
      retiredRequestIds: this.retiredIds.size,
      ...this.counters,
    };
  }

  private resolveResponseType(kind: string, explicit: string | undefined): string | undefined {
    if (explicit !== undefined) return explicit;
    const custom = this.responseTypeForKind?.(kind);
    if (custom !== undefined) return custom;
    return DEFAULT_RESPONSE_TYPE_BY_KIND[kind];
  }

  private buildFailure(
    pending: Pick<
      PendingRecord<TRequest, TResponse>,
      "requestId" | "key" | "kind" | "epoch" | "loadGeneration" | "attempt"
    >,
    reason: QueryFailureReason,
    messageOrExtra:
      | string
      | Partial<
          Omit<
            QueryFailureOutcome,
            | "ok"
            | "requestId"
            | "key"
            | "kind"
            | "attempt"
            | "epoch"
            | "loadGeneration"
            | "reason"
          >
        >,
  ): QueryFailureOutcome {
    const extra = typeof messageOrExtra === "string" ? { message: messageOrExtra } : messageOrExtra;
    return {
      ok: false,
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      attempt: pending.attempt,
      epoch: pending.epoch,
      loadGeneration: pending.loadGeneration,
      reason,
      ...extra,
    };
  }

  private snapshotPending(pending: PendingRecord<TRequest, TResponse>): PendingQueryInfo<TRequest> {
    return {
      requestId: pending.requestId,
      key: pending.key,
      kind: pending.kind,
      epoch: pending.epoch,
      loadGeneration: pending.loadGeneration,
      attempt: pending.attempt,
      maxRetries: pending.maxRetries,
      ...(pending.responseType !== undefined ? { responseType: pending.responseType } : {}),
      request: pending.request,
    };
  }

  private completePending(
    pending: PendingRecord<TRequest, TResponse>,
    outcome: QueryOutcome<TResponse>,
  ): boolean {
    if (this.pending.get(pending.requestId) !== pending) return false;
    this.detachPending(pending);
    this.recordOutcome(outcome);
    pending.resolve(outcome);
    return true;
  }

  private detachPending(pending: PendingRecord<TRequest, TResponse>): void {
    this.pending.delete(pending.requestId);
    if (this.activeKeys.get(pending.key) === pending.requestId) {
      this.activeKeys.delete(pending.key);
    }
    this.markRetired(pending.requestId);
  }

  private recordOutcome(outcome: QueryOutcome<TResponse>): void {
    this.counters.totalSettled += 1;
    if (outcome.ok) {
      this.counters.totalSucceeded += 1;
      return;
    }
    this.counters.totalFailed += 1;
    switch (outcome.reason) {
      case "epoch-invalidated":
        this.counters.totalInvalidatedByEpoch += 1;
        break;
      case "generation-invalidated":
        this.counters.totalInvalidatedByGeneration += 1;
        break;
      case "cancelled":
        this.counters.totalCancelled += 1;
        break;
      case "superseded":
        this.counters.totalSuperseded += 1;
        break;
      case "queue-full":
        this.counters.totalOverflows += 1;
        break;
      default:
        break;
    }
  }

  private removeRetries(predicate: (entry: RetryQueueEntry<TRequest>) => boolean): number {
    let removed = 0;
    for (const [key, entry] of Array.from(this.retryQueue.entries())) {
      if (!predicate(entry)) continue;
      this.retryQueue.delete(key);
      this.counters.totalRetriesDropped += 1;
      removed += 1;
    }
    return removed;
  }

  private markRetired(requestId: number): void {
    if (this.rememberRetiredRequestIds === 0 || this.retiredIds.has(requestId)) return;
    this.retiredIds.add(requestId);
    this.retiredOrder.push(requestId);
    while (this.retiredOrder.length > this.rememberRetiredRequestIds) {
      const oldest = this.retiredOrder.shift();
      if (oldest !== undefined) this.retiredIds.delete(oldest);
    }
  }

  private isRetired(requestId: number): boolean {
    return this.retiredIds.has(requestId);
  }
}
