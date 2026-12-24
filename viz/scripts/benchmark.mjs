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
while (status === 1 && step < stepsTarget) {
  status = module._viz_step();
  if (status !== 1) break;
  step++;
  if (step % checkpointInterval === 0) {
    checkpoints.set(step, module.HEAPU8.slice());
    while (checkpoints.size > maxCheckpoints) {
      const oldest = checkpoints.keys().next().value;
      checkpoints.delete(oldest);
    }
  }
}
const stepMs = performance.now() - stepStart;
const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
const checkpointBytes = [...checkpoints.values()].reduce((sum, memory) => sum + memory.byteLength, 0);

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
  return sorted[Math.floor(sorted.length / 2)];
}

// Inside retained window: restore the nearest saved checkpoint and replay the tail.
const reverseTarget = Math.max(0, step - 150);
let checkpointStep = 0;
for (const candidate of checkpoints.keys()) {
  if (candidate <= reverseTarget && candidate > checkpointStep) checkpointStep = candidate;
}
const reverseRuns = [];
for (let run = 0; run < 5; run++) {
  const start = performance.now();
  const memory = checkpoints.get(checkpointStep);
  if (memory) restoreMemory(memory);
  replayFrom(memory ?? baselineMemory, checkpointStep, reverseTarget);
  reverseRuns.push(performance.now() - start);
}

// Outside retained window: the requested target predates every retained
// checkpoint, so replay must start from the post-compile baseline.
const outsideTarget = Math.max(1, step - maxCheckpoints * checkpointInterval - 200);
const outsideRuns = [];
for (let run = 0; run < 3; run++) {
  const start = performance.now();
  replayFrom(baselineMemory, 0, outsideTarget);
  outsideRuns.push(performance.now() - start);
}

const result = {
  luaVersion: "5.5.1",
  measuredAt: new Date().toISOString(),
  fixture: "numeric for-loop 1..5000",
  compileMs: Number(compileMs.toFixed(3)),
  stepsExecuted: step,
  stepMs: Number(stepMs.toFixed(3)),
  msPerStep: Number((stepMs / Math.max(1, step)).toFixed(4)),
  vmStepsPerSecond: Math.round(step / Math.max(0.001, stepMs / 1000)),
  checkpointInterval,
  maxCheckpoints,
  checkpointsRetained: checkpoints.size,
  checkpointBytes,
  heapBytes: baselineMemory.length,
  reverseTargetStep: reverseTarget,
  reverseCheckpointStep: checkpointStep,
  replaySteps: reverseTarget - checkpointStep,
  reverseSeekMedianMs: Number(medianMs(reverseRuns).toFixed(3)),
  reverseSeekMaxMs: Number(Math.max(...reverseRuns).toFixed(3)),
  reverseSeekOutsideWindowTarget: outsideTarget,
  reverseSeekOutsideWindowReplaySteps: outsideTarget,
  reverseSeekOutsideWindowMs: Number(medianMs(outsideRuns).toFixed(3)),
  reverseSeekOutsideWindowMaxMs: Number(Math.max(...outsideRuns).toFixed(3)),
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
