import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { DocumentsStore } from "../electron/services/documents.mjs";

const options = Object.fromEntries(
  process.argv.slice(2).map((argument) => {
    const match = /^--(documents|minutes|interval|body-kib)=(.+)$/.exec(argument);
    if (!match)
      throw new Error(
        "Usage: node scripts/bench-documents.mjs --documents=10000 --minutes=120 --interval=30 --body-kib=8",
      );
    return [match[1], Number(match[2])];
  }),
);
const count = options.documents ?? 10000;
const minutes = options.minutes ?? 0;
const intervalSeconds = options.interval ?? 30;
const bodyKiB = options["body-kib"] ?? 8;
if (!Number.isSafeInteger(count) || count < 1 || count > 100000)
  throw new Error("Document count must be an integer from 1 to 100000.");
if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440)
  throw new Error("Duration must be between 0 and 1440 minutes.");
if (!Number.isFinite(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 60)
  throw new Error("Sampling interval must be between 1 and 60 seconds.");
if (!Number.isSafeInteger(bodyKiB) || bodyKiB < 1 || bodyKiB > 256)
  throw new Error("Document body size must be an integer from 1 to 256 KiB.");

const directory = await mkdtemp(join(tmpdir(), "helself-documents-bench-"));
const documentsDir = join(directory, "documents");
const documentId = (index) => `doc-bench-${String(index).padStart(6, "0")}`;
const text = "Workspace document performance sample. ".repeat(Math.ceil((bodyKiB * 1024) / 39));
const createdAt = new Date().toISOString();
const timings = [];
const sustainedTimings = [];
const memory = [];
let reads = 0;
let stopped = false;
const stop = () => {
  stopped = true;
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const eventLoop = monitorEventLoopDelay({ resolution: 20 });
const emit = (stage, fields) =>
  console.log(JSON.stringify({ utc: new Date().toISOString(), stage, ...fields }));
const memoryMiB = () => {
  const usage = process.memoryUsage();
  return {
    rss: Number((usage.rss / 1024 ** 2).toFixed(2)),
    heapUsed: Number((usage.heapUsed / 1024 ** 2).toFixed(2)),
    external: Number((usage.external / 1024 ** 2).toFixed(2)),
  };
};
const document = (index, title = `Performance document ${index}`) => ({
  id: documentId(index),
  title,
  content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  bindings: [],
  createdAt,
  updatedAt: createdAt,
});
const metadataLimit = Math.min(count, 6000);
const openStore = () =>
  new DocumentsStore(documentsDir, {
    readMetadataFile: async (...args) => {
      reads++;
      return readFile(...args);
    },
  });

async function sample(store, stage, changed = false) {
  const before = reads;
  const start = performance.now();
  const listing = await store.listMetadata();
  const elapsedMs = Number((performance.now() - start).toFixed(2));
  if (listing.documents.length !== metadataLimit || listing.truncated !== count > metadataLimit)
    throw new Error(
      "Document metadata count or truncation status differs from the stored workload.",
    );
  const current = listing.documents.find((entry) => entry.id === documentId(0));
  if (changed && current?.title !== "Updated performance document")
    throw new Error("The metadata cache did not refresh the changed document.");
  const usage = memoryMiB();
  timings.push(elapsedMs);
  if (stage === "sustained") sustainedTimings.push(elapsedMs);
  memory.push(usage);
  emit(stage, { elapsedMs, fileReads: reads - before, listed: listing.documents.length, ...usage });
}

let benchmarkError = null;
let directoryRemoved = false;
try {
  await mkdir(documentsDir);
  const seedStart = performance.now();
  const batchSize = 32;
  for (let first = 0; first < count; first += batchSize) {
    if (stopped) throw new Error("Benchmark interrupted while generating documents.");
    await Promise.all(
      Array.from({ length: Math.min(batchSize, count - first) }, (_, offset) => {
        const index = first + offset;
        return writeFile(
          join(documentsDir, `${documentId(index)}.json`),
          JSON.stringify(document(index)),
        );
      }),
    );
  }
  emit("seed", {
    documents: count,
    bodyKiB,
    metadataLimit,
    seedMs: Number((performance.now() - seedStart).toFixed(2)),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
  });
  eventLoop.enable();
  let store = openStore();
  await sample(store, "cold");
  await sample(store, "cached");
  await writeFile(
    join(documentsDir, `${documentId(0)}.json`),
    JSON.stringify(document(0, "Updated performance document")),
  );
  await sample(store, "changed", true);
  store = openStore();
  await sample(store, "reopened", true);
  const started = performance.now();
  const deadline = started + minutes * 60000;
  while (!stopped && performance.now() < deadline) {
    await delay(Math.min(intervalSeconds * 1000, Math.max(0, deadline - performance.now())));
    if (!stopped) await sample(store, "sustained", true);
  }
  const sortedSustained = [...sustainedTimings].sort((a, b) => a - b);
  const nearestRank = (percentile) =>
    sortedSustained.length ? sortedSustained[Math.ceil(sortedSustained.length * percentile) - 1] : null;
  emit("summary", {
    documents: count,
    samples: timings.length,
    observedMinutes: Number(((performance.now() - started) / 60000).toFixed(2)),
    interrupted: stopped,
    maxListMs: Math.max(...timings),
    sustainedSamples: sortedSustained.length,
    sustainedP50Ms: nearestRank(0.5),
    sustainedP95Ms: nearestRank(0.95),
    sustainedP99Ms: nearestRank(0.99),
    sustainedMaxListMs: nearestRank(1),
    maxRssMiB: Math.max(...memory.map((entry) => entry.rss)),
    maxHeapUsedMiB: Math.max(...memory.map((entry) => entry.heapUsed)),
    eventLoopP99Ms: Number((eventLoop.percentile(99) / 1e6).toFixed(2)),
    finalMemoryMiB: memoryMiB(),
  });
  if (stopped) process.exitCode = 130;
} catch (error) {
  benchmarkError = error;
} finally {
  eventLoop.disable();
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  const safeTemporaryDirectory =
    dirname(resolve(directory)) === resolve(tmpdir()) &&
    directory.includes("helself-documents-bench-");
  if (!safeTemporaryDirectory) {
    benchmarkError ??= new Error(
      "The benchmark directory is outside its generated temporary workspace.",
    );
  } else {
    try {
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      await access(directory);
      benchmarkError ??= new Error("The generated benchmark workspace remains after cleanup.");
    } catch (error) {
      if (error.code === "ENOENT") directoryRemoved = true;
      else benchmarkError ??= error;
    }
  }
  emit("cleanup", { removed: directoryRemoved });
}
if (benchmarkError) throw benchmarkError;
