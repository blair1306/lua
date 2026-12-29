import { describe, expect, it } from "vitest";
import type { LuaTransition } from "../worker/protocol";
import { deriveComparativeOutcome, type CapturedLuaTransition } from "./comparativeOutcome";

function transition(changes: LuaTransition["changes"] = [], changesTruncated = false): LuaTransition {
  return {
    id: "t1", step: 1, fromStep: 0, toStep: 1, kind: "instruction", status: 0,
    thread: null, frameAddress: null, activation: null, proto: null, pc: null,
    word: null, opcode: null, line: null, operation: "completed", operands: [],
    branches: [], changes, changesTruncated, eventHooks: [], description: "test",
  };
}

const allocation = (id: string, label: string): LuaTransition["changes"][number] => ({
  id, kind: "allocation", label, subject: id,
});
const record = (actionId: string, value: LuaTransition): CapturedLuaTransition => ({ actionId, transition: value });

describe("deriveComparativeOutcome", () => {
  it.each([
    [[], "zero", "allocation-count:0", 0, []],
    [[allocation("a", "table allocation")], "one", "allocation-count:1", 1, ["table allocation"]],
    [[allocation("a", "table allocation"), allocation("b", "string allocation")], "multiple", "allocation-count:2", 2, ["table allocation", "string allocation"]],
  ] as const)("buckets allocation count from captured changes", (changes, bucket, outcomeId, count, labels) => {
    expect(deriveComparativeOutcome("action", [record("action", transition([...changes]))], true)).toEqual({
      status: "captured", bucket, outcomeId, allocationCount: count,
      allocations: labels.map((label) => ({ step: 1, label })),
      detailLabels: labels,
    });
  });

  it("returns unavailable for incomplete execution", () => {
    expect(deriveComparativeOutcome("a", [record("a", transition())], false)).toEqual({
      status: "unavailable", reason: "incomplete",
    });
  });

  it("returns unavailable if any associated change list is truncated", () => {
    expect(deriveComparativeOutcome("a", [record("a", transition()), record("a", transition([], true))], true)).toEqual({
      status: "unavailable", reason: "truncated",
    });
  });

  it("returns unavailable without evidence", () => {
    expect(deriveComparativeOutcome("a", [], true)).toEqual({ status: "unavailable", reason: "no-evidence" });
  });

  it("uses only transitions carrying the requested action token", () => {
    const result = deriveComparativeOutcome("current", [
      record("stale", transition([allocation("old", "stale allocation")])),
      record("current", transition([allocation("new", "current allocation")])),
    ], true);
    expect(result).toEqual({
      status: "captured", bucket: "one", outcomeId: "allocation-count:1", allocationCount: 1,
      allocations: [{ step: 1, label: "current allocation" }],
      detailLabels: ["current allocation"],
    });
  });
});
