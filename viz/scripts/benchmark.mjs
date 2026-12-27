import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import createLuaViz from "../public/wasm/luaviz.js";

const stepsTarget = 10_000;
const checkpointInterval = 64;
const maxCheckpoints = 8;
const code = `local total = 0
for i = 1, 5000 do
  total = total + i
end
return total`;
const module = await createLuaViz({ locateFile: (path) => resolve("public/wasm", path) });
if (module._viz_init() !== 0) throw new Error("Lua runtime initialization failed");
const bytes = new TextEncoder().encode(code);
const pointer = module._malloc(bytes.length + 1);
module.stringToUTF8(code, pointer, bytes.length + 1);
const compileStart = performance.now();
const loadStatus = module._viz_load(pointer, bytes.length);
module._free(pointer);
const compileMs = performance.now() - compileStart;
if (loadStatus !== 0) throw new Error(`Lua fixture compile failed: ${loadStatus}`);
const baselineSnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
if (baselineSnapshot.step !== 0) throw new Error("Expected a post-compile baseline at step 0");
const baselineMemory = module.HEAPU8.slice();

let step = 0;
const checkpoints = new Map();
const stepStart = performance.now();
let status = 1;
let actionCount = 0;
let peakCheckpointBytes = 0;
let evictionCount = 0;
while (status === 1 && step < stepsTarget) {
  actionCount++;
  status = module._viz_step();
  if (status !== 1) break;
  step++;
  if (step % checkpointInterval === 0) {
    checkpoints.set(step, module.HEAPU8.slice());
    peakCheckpointBytes = Math.max(peakCheckpointBytes,
      [...checkpoints.values()].reduce((sum, memory) => sum + memory.byteLength, 0));
    while (checkpoints.size > maxCheckpoints) {
      const oldest = checkpoints.keys().next().value;
      checkpoints.delete(oldest);
      evictionCount++;
    }
  }
}
const stepMs = performance.now() - stepStart;
const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
const checkpointBytes = [...checkpoints.values()].reduce((sum, memory) => sum + memory.byteLength, 0);
const runtimeHookCount = module._viz_get_runtime_hook_total();

function restoreMemory(memory) {
  const heap = module.HEAPU8;
  if (memory.length > heap.length)
    throw new Error("Saved memory image is larger than the live WASM heap");
  heap.set(memory);
  if (heap.length > memory.length) heap.fill(0, memory.length);
}

function replayFrom(memory, startStep, targetStep) {
  restoreMemory(memory);
  let replayStatus = 1;
  for (let current = startStep; current < targetStep && replayStatus === 1; current++)
    replayStatus = module._viz_step();
  if (JSON.parse(module.UTF8ToString(module._viz_get_snapshot())).step !== targetStep)
    throw new Error(`Replay did not reach step ${targetStep}`);
}

function medianMs(runs) {
  const sorted = [...runs].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const retainedSteps = [...checkpoints.keys()];
const firstRetainedStep = retainedSteps[0] ?? step;
const targetCandidates = [
  { label: "inside-near", step: Math.max(firstRetainedStep, step - 64) },
  { label: "inside-middle", step: Math.max(firstRetainedStep, step - 4 * checkpointInterval) },
  { label: "inside-oldest", step: firstRetainedStep },
  { label: "outside-near", step: Math.max(1, firstRetainedStep - 1) },
  { label: "outside-middle", step: Math.max(1, firstRetainedStep - 128) },
  { label: "outside-baseline", step: Math.max(1, firstRetainedStep - 256) },
];
const reverseTargets = [];
for (const candidate of targetCandidates) {
  if (reverseTargets.some((item) => item.targetStep === candidate.step)) continue;
  const insideWindow = candidate.step >= firstRetainedStep;
  const eligible = retainedSteps.filter((saved) => saved <= candidate.step);
  const fromStep = insideWindow && eligible.length ? eligible.at(-1) : 0;
  const memory = fromStep === 0 ? baselineMemory : checkpoints.get(fromStep);
  const runs = [];
  let stateEquivalent = true;
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    replayFrom(memory, fromStep, candidate.step);
    runs.push(performance.now() - start);
    const actual = JSON.stringify(JSON.parse(module.UTF8ToString(module._viz_get_snapshot())));
    restoreMemory(baselineMemory);
    replayFrom(baselineMemory, 0, candidate.step);
    const expected = JSON.stringify(JSON.parse(module.UTF8ToString(module._viz_get_snapshot())));
    stateEquivalent &&= actual === expected;
  }
  reverseTargets.push({
    label: candidate.label,
    window: insideWindow ? "inside-retained" : "outside-retained",
    targetStep: candidate.step,
    checkpointStep: fromStep,
    replayDistance: candidate.step - fromStep,
    repetitions: runs.length,
    medianMs: Number(medianMs(runs).toFixed(3)),
    rangeMs: [Number(Math.min(...runs).toFixed(3)), Number(Math.max(...runs).toFixed(3))],
    stateEquivalent,
  });
  if (!stateEquivalent) throw new Error(`Reverse replay state mismatch at step ${candidate.step}`);
}
const primaryReverse = reverseTargets.find((target) => target.window === "inside-retained");
const primaryOutside = reverseTargets.find((target) => target.window === "outside-retained");

const result = {
  luaVersion: "5.5.1",
  measuredAt: new Date().toISOString(),
  fixture: "numeric for-loop 1..5000",
  conditions: { fixture: "numeric for-loop 1..5000", traceEnabled: true, checkpointsEnabled: true },
  compileMs: Number(compileMs.toFixed(3)),
  stepsExecuted: step,
  actionCount,
  runtimeHookCount,
  stepMs: Number(stepMs.toFixed(3)),
  msPerStep: Number((stepMs / Math.max(1, step)).toFixed(4)),
  vmStepsPerSecond: Math.round(step / Math.max(0.001, stepMs / 1000)),
  checkpointInterval,
  maxCheckpoints,
  checkpointsRetained: checkpoints.size,
  checkpointBytes,
  checkpointBaselineBytes: baselineMemory.byteLength,
  checkpointRetainedBytes: checkpointBytes,
  checkpointPeakBytes: peakCheckpointBytes,
  checkpointMaxRetainedCount: maxCheckpoints,
  checkpointEvictionCount: evictionCount,
  heapBytes: baselineMemory.length,
  reverseTargets,
  reverseTargetStep: primaryReverse.targetStep,
  reverseCheckpointStep: primaryReverse.checkpointStep,
  replaySteps: primaryReverse.replayDistance,
  reverseSeekMedianMs: primaryReverse.medianMs,
  reverseSeekMaxMs: primaryReverse.rangeMs[1],
  reverseSeekOutsideWindowTarget: primaryOutside.targetStep,
  reverseSeekOutsideWindowReplaySteps: primaryOutside.replayDistance,
  reverseSeekOutsideWindowMs: primaryOutside.medianMs,
  reverseSeekOutsideWindowMaxMs: primaryOutside.rangeMs[1],
  completed: status === 0,
  finalStep: snapshot.step,
  finalStackValues: snapshot.stack.map((slot) => slot.value).filter((value) => value !== "nil"),
  webAssemblyBytes: baselineMemory.length,
};
await writeFile("benchmarks.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (step < stepsTarget) throw new Error(`Benchmark stopped after ${step} steps with status ${status}`);
if (!(result.msPerStep < 10)) throw new Error(`Step latency exceeded budget: ${result.msPerStep} ms/step`);
if (!(result.reverseSeekOutsideWindowMs > 0)) throw new Error("Outside-window replay measurement is missing.");
