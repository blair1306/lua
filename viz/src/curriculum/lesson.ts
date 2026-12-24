import type { LuaProto, LuaSnapshot } from "../worker/protocol";
import { decodeInstruction, type Opcode } from "../engine/opcodes";

export type LessonAction =
  | { kind: "read" }
  | {
      kind: "reach-opcode";
      opcode: string;
      expectedReads?: Array<{ register: "A" | "B" | "C"; tag: string; value: string | number | boolean }>;
      expectedNextOpcode?: string;
    }
  | { kind: "step-once"; expectedValue?: string | number | boolean; expectedTag?: string; expectedSuccessorDelta?: number; skippedOpcode?: string }
  | { kind: "complete" };

export type LessonVerification = {
  status: number;
  includes?: Array<string | number | boolean>;
  typedIncludes?: Array<{ tag: string; value: string | number | boolean }>;
  resultCount?: number;
  objectPlaceholder?: boolean;
  includesText?: string;
};

export type ReferenceLessonStop = {
  id: string;
  step: number;
  title: string;
  file: string;
  line: number;
  question: string;
  body: string;
  hint: string;
  action: LessonAction;
  evidenceLabel?: string;
  verify?: LessonVerification;
  /** Present when the stop can only be read because the browser runtime lacks the facility. */
  sourceOnlyReason?: string;
  /** Fixture loaded before this stop's execution action. */
  fixture?: string;
  /** Human-readable fixture/investigation label shown beside progress. */
  fixtureLabel?: string;
  investigationId?: string;
  investigationTitle?: string;
};

export type LessonRunContext = {
  addPc?: number;
  addStep?: number;
  addBaseSlot?: number;
  addRegisterA?: number;
  addProto?: number;
  addTargetAddress?: number;
  addTargetBefore?: { tag: string; value: string | number | boolean };
  addOperands?: Array<{ register: string; tag: string; value: string | number | boolean; address: number }>;
  addSkippedOpcode?: string;
};

export function evaluateLessonEvidence(
  stop: ReferenceLessonStop,
  outcome: string,
  snapshot: LuaSnapshot,
  protoTree: LuaProto[],
  opcodes: Opcode[],
  context: LessonRunContext,
  expectedProtoAddress?: number,
): { ok: boolean; text: string; error?: string } {
  const expectedError = stop.action.kind === "complete" && stop.verify?.status === 2 && outcome === "error";
  if (outcome !== "reached" && !expectedError) {
    const reason = outcome === "complete" ? "the chunk completed before reaching the stop"
      : outcome === "cancelled" ? "execution was cancelled"
      : outcome === "exhausted" ? "the step budget was exhausted"
      : outcome === "error" ? "the Lua runtime raised an error"
      : `execution ended with outcome ${outcome}`;
    return { ok: false, text: "", error: `Stop not reached: ${reason}.` };
  }
  const flatten = (items: LuaProto[]): LuaProto[] => items.flatMap((item) => [item, ...(item.children ? flatten(item.children) : [])]);
  const allProtos = flatten(protoTree);
  const currentFrame = snapshot.callInfos.find((frame) => frame.current && frame.isLua)
    ?? [...snapshot.callInfos].reverse().find((frame) => frame.isLua);
  const baseSlot = currentFrame?.baseSlot ?? 0;
  const slotEntry = (register: number) =>
    snapshot.stack.find((slot) => slot.slot === baseSlot + register);
  const slotValue = (register: number) => slotEntry(register)?.value;

  if (stop.action.kind === "reach-opcode") {
    if (snapshot.status !== 1 || !snapshot.event.valid)
      return { ok: false, text: "", error: `The requested OP_${stop.action.opcode} stop is unavailable: the VM is not paused at a live instruction (status ${snapshot.status}).` };
    const decoded = decodeInstruction(snapshot.event.word, opcodes);
    if (decoded.name !== stop.action.opcode)
      return { ok: false, text: "", error: `Stopped at OP_${decoded.name}, expected OP_${stop.action.opcode}.` };
    const field = (name: string) => decoded.fields.find((item) => item.name === name)?.value;
    const A = field("A") ?? 0;
    const B = field("B") ?? 0;
    const C = field("C") ?? 0;
    const vA = slotValue(A);
    const vB = slotValue(B);
    const vC = slotValue(C);
    const tA = slotEntry(A)?.tag;
    const tB = slotEntry(B)?.tag;
    const tC = slotEntry(C)?.tag;
    const expectedProtoOk = expectedProtoAddress === undefined || snapshot.event.proto === expectedProtoAddress;
    const reads = stop.action.expectedReads ?? [];
    const operandsOk = reads.every((expected) => {
      const entry = slotEntry({ A, B, C }[expected.register]);
      return entry !== undefined && entry.tag === expected.tag && entry.value === expected.value;
    });
    const sourceProto = allProtos.find((item) => item.address === snapshot.event.proto);
    const nextInstruction = sourceProto?.instructions.find((instruction) => instruction.pc === snapshot.event.pc + 1);
    const nextName = nextInstruction ? decodeInstruction(nextInstruction.word, opcodes).name : undefined;
    const nextExpected = !stop.action.expectedNextOpcode || nextName === stop.action.expectedNextOpcode;
    const expected = expectedProtoOk && operandsOk && nextExpected && (currentFrame?.isLua ?? false);
    if (expected) {
      context.addPc = snapshot.event.pc;
      context.addStep = snapshot.step;
      context.addBaseSlot = baseSlot;
      context.addRegisterA = A;
      context.addProto = snapshot.event.proto;
      context.addTargetAddress = slotEntry(A)?.address;
      context.addTargetBefore = { tag: tA ?? "unknown", value: vA ?? "unavailable" };
      context.addOperands = [
        { register: "B", tag: tB ?? "unknown", value: vB ?? "unavailable", address: slotEntry(B)?.address ?? 0 },
        { register: "C", tag: tC ?? "unknown", value: vC ?? "unavailable", address: slotEntry(C)?.address ?? 0 },
      ];
      context.addSkippedOpcode = nextName;
    }
    const mismatch = !expectedProtoOk
      ? `the event belongs to Proto @0x${snapshot.event.proto.toString(16)}, not the compiled main prototype @0x${expectedProtoAddress?.toString(16)}`
      : !(currentFrame?.isLua)
        ? "the selected frame is not a Lua frame"
        : !operandsOk
          ? `exact typed operands differed: expected ${reads.map((entry) => `${entry.register}=${entry.tag} ${entry.value}`).join(", ")}`
          : `the following instruction was OP_${nextName ?? "?"}, expected OP_${stop.action.expectedNextOpcode}`;
    return {
      ok: expected,
      text: `Stopped before OP_${decoded.name} in Proto @0x${snapshot.event.proto.toString(16)} at PC ${snapshot.event.pc} (step ${snapshot.step}, func slot ${currentFrame?.funcSlot ?? "?"}). R${A}=${String(vA)} [${tA}], R${B}=${String(vB)} [${tB}], R${C}=${String(vC)} [${tC}]. Followed by OP_${nextName ?? "?"}.`,
      ...(expected ? {} : { error: `Stop rejected: ${mismatch}.` }),
    };
  }

  if (stop.action.kind === "step-once") {
    if (context.addPc === undefined)
      return { ok: false, text: "", error: "Run to ADD first so the lesson knows the ADD boundary." };
    const destination = context.addRegisterA === undefined ? undefined : slotValue(context.addRegisterA);
    const skippedName = context.addSkippedOpcode;
    const destinationEntry = slotEntry(context.addRegisterA ?? -1);
    const expectedPc = (context.addPc ?? -1) + (stop.action.expectedSuccessorDelta ?? 2);
    const nextPc = snapshot.event.valid ? snapshot.event.pc : -1;
    const sameProto = context.addProto !== undefined && snapshot.event.proto === context.addProto;
    const sameFrameBase = context.addBaseSlot !== undefined && baseSlot === context.addBaseSlot;
    const after = snapshot.event.valid
      ? decodeInstruction(snapshot.event.word, opcodes).name
      : undefined;
    const expectedOpcode = stop.action.skippedOpcode ?? "MMBIN";
    const expectedValue = stop.action.expectedValue ?? 30;
    const expectedTag = stop.action.expectedTag ?? "integer";
    const ok = snapshot.status === 1 && sameProto && sameFrameBase &&
      nextPc === expectedPc &&
      destinationEntry?.value === expectedValue && destinationEntry?.tag === expectedTag &&
      skippedName === expectedOpcode &&
      (after === undefined || after !== expectedOpcode) &&
      destinationEntry?.address === context.addTargetAddress;
    return {
      ok,
      text: `After one VM step (captured at step ${snapshot.step}): next PC ${nextPc}, expected boundary PC + ${stop.action.expectedSuccessorDelta ?? 2} = ${expectedPc}. Same Proto/frame: ${sameProto && sameFrameBase ? "yes" : "no"}. R${context.addRegisterA}=${String(destination)} [${destinationEntry?.tag}]. Word at boundary PC + 1 was OP_${skippedName ?? "?"}; observed next opcode OP_${after ?? "chunk end"}.`,
      ...(ok ? {} : { error: "Observed state did not match the fast path: expected the same Proto/frame/destination address, exact next PC, typed destination value, and the verified skipped instruction to differ from the observed successor." }),
    };
  }

  if (stop.action.kind === "complete") {
    const resultSlots = snapshot.status === 0 && snapshot.result?.count >= 0
      ? snapshot.stack.filter((slot) =>
        slot.slot >= snapshot.result.startSlot &&
        slot.slot < snapshot.result.startSlot + snapshot.result.count)
      : [];
    const values = snapshot.status === 0
      ? resultSlots.map((slot) => slot.value)
      : snapshot.stack.filter((slot) => slot.value !== "nil").map((slot) => slot.value);
    const text = snapshot.status === 0
      ? `Chunk completed with status ${snapshot.status} at step ${snapshot.step}. Result interval: ${resultSlots.length} value${resultSlots.length === 1 ? "" : "s"} (${values.length ? values.map((value) => JSON.stringify(value)).join(", ") : "(none)"}).`
      : `Chunk completed with status ${snapshot.status} at step ${snapshot.step}. Observed error value: ${values.length ? values.map((value) => JSON.stringify(value)).join(", ") : "(none)"}.`;
    if (stop.verify) {
      const statusOk = snapshot.status === stop.verify.status;
      const countOk = stop.verify.resultCount === undefined ||
        (snapshot.status === 0 && snapshot.result?.count === stop.verify.resultCount);
      const includesOk = (stop.verify.includes ?? []).every((expected) => values.includes(expected));
      const typedOk = (stop.verify.typedIncludes ?? []).every((expected) =>
        resultSlots.some((slot) => slot.tag === expected.tag && slot.value === expected.value));
      const objectOk = !stop.verify.objectPlaceholder ||
        values.some((value) => typeof value === "string" && value.startsWith("@0x"));
      const textOk = !stop.verify.includesText ||
        values.some((value) => String(value).includes(stop.verify?.includesText ?? ""));
      const ok = statusOk && countOk && includesOk && typedOk && objectOk && textOk;
      return {
        ok,
        text,
        ...(ok ? {} : { error: `Chunk outcome did not match the declared result interval: status ${stop.verify.status}${stop.verify.resultCount !== undefined ? `, ${stop.verify.resultCount} result(s)` : ""}${stop.verify.includes?.length ? `, values ${stop.verify.includes.join(", ")}` : ""}${stop.verify.includesText ? `, text "${stop.verify.includesText}"` : ""}.` }),
      };
    }
    const ok = snapshot.status === 0 && snapshot.result?.count === 1 &&
      resultSlots[0]?.tag === "integer" && resultSlots[0]?.value === 30;
    return {
      ok,
      text,
      ...(ok ? {} : { error: "The chunk did not return exactly one integer result 30 from the result interval." }),
    };
  }

  return { ok: true, text: "Read source stop." };
}

export const referenceLessonFixture = `local a = 10
local b = 20
local c = a + b
return c`;

/** Chapter 06 reference walkthrough. Reading stops move only the source
 *  cursor; execution stops require evidence captured from the real runtime. */
export const referenceLessonStops: ReferenceLessonStop[] = [
  {
    id: "lex-plus",
    step: 1,
    title: "Read the plus token and its operator mapping",
    file: "lparser.c",
    line: 1325,
    question: "How does the character '+' become a binary operator?",
    body: "llex.c classifies single-character characters as tokens; lparser.c maps '+' to OPR_ADD. No arithmetic happens yet—this is still syntax.",
    hint: "Start in llex.c around the single-character token branch, then follow getbinopr in lparser.c.",
    action: { kind: "read" },
  },
  {
    id: "emit-add",
    step: 2,
    title: "Find where arithmetic bytecode and the fallback are emitted",
    file: "lcode.c",
    line: 1515,
    question: "Why are two instructions emitted for one addition?",
    body: "finishbinexpval emits OP_ADD followed by OP_MMBIN. The VM will skip the fallback on a fast numeric hit or fall through to it when a metamethod is needed.",
    hint: "Look at finishbinexpval in lcode.c and search for OP_MMBIN in the finished Proto.",
    action: { kind: "read" },
  },
  {
    id: "dispatch",
    step: 3,
    title: "Enter luaV_execute and locate OP_ADD",
    file: "lvm.c",
    line: 1204,
    question: "How does the VM choose what to do for an instruction?",
    body: "luaV_execute fetches the instruction word, decodes Op and operands through lopcodes.h macros, then dispatches to vmcase(OP_ADD). The Proto is the data the generic loop interprets.",
    hint: "Read vmfetch/vmdispatch near luaV_execute, then jump to vmcase(OP_ADD) around lvm.c:1512.",
    action: { kind: "read" },
  },
  {
    id: "run-to-add",
    step: 4,
    title: "Run to ADD and inspect operands before the write",
    file: "lvm.c",
    line: 1512,
    question: "What are the values in the registers read by ADD, and what will be written?",
    body: "The VM should stop before executing ADD with the two integer operands already loaded. Decode A, B and C and inspect the current frame registers—observed values come from the runtime, not from the source example alone.",
    hint: "Run the fixture, stop at OP_ADD, then inspect RA/RB/RC and the stack values.",
    action: {
      kind: "reach-opcode",
      opcode: "ADD",
      expectedReads: [
        { register: "B", tag: "integer", value: 10 },
        { register: "C", tag: "integer", value: 20 },
      ],
      expectedNextOpcode: "MMBIN",
    },
    evidenceLabel: "Reached OP_ADD",
  },
  {
    id: "read-macro",
    step: 5,
    title: "Expand op_arith and check the integer guard",
    file: "lvm.c",
    line: 1010,
    question: "Which condition takes the fast path, and what happens when it fails?",
    body: "op_arith fetches vRB and vRC and calls op_arith_aux. If both values are integers, l_addi computes the result, setivalue writes it, and pc++ skips the next instruction. Otherwise execution falls through to the metamethod fallback.",
    hint: "Click the macro symbols to preview their definitions and expansions, then read op_arith_aux at lvm.c:998.",
    action: { kind: "read" },
  },
  {
    id: "step-add",
    step: 6,
    title: "Execute ADD once and compare destination and successor PC",
    file: "lvm.c",
    line: 1002,
    question: "Did the fast path run, and why is the next PC not the instruction immediately after ADD?",
    body: "After one verified VM step, the destination register should hold integer 30 and the next PC should be ADD PC + 2 because pc++ skips OP_MMBIN. The skipped word must be verified as OP_MMBIN in the same Proto.",
    hint: "Use the separate Run step action, then compare the destination slot and successor PC.",
    action: { kind: "step-once", expectedValue: 30, expectedTag: "integer", expectedSuccessorDelta: 2, skippedOpcode: "MMBIN" },
    evidenceLabel: "Verified ADD fast path",
  },
  {
    id: "complete-return",
    step: 7,
    title: "Follow the return path and reverse to ADD",
    file: "ldo.c",
    line: 607,
    question: "How does the computed value leave luaV_execute and become the chunk result?",
    body: "Continue to completion and inspect the returned value. Then reverse replay to the ADD boundary to confirm the state can be reconstructed at the same dynamic instruction.",
    hint: "Use Run to completion, compare the return value, then use Reverse to ADD boundary.",
    action: { kind: "complete" },
    verify: { status: 0, includes: [30], resultCount: 1, typedIncludes: [{ tag: "integer", value: 30 }] },
    evidenceLabel: "Verified returned value",
  },
];
