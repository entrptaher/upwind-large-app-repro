// Run with Node 24 using "node upwind-native-repro.mjs". No dependencies.
// Reduced examples of two operations in the Upwind native Node adapter.
// These demonstrate the failure modes in isolation. They do not import Upwind.
// Observed in a766cab05. Also seen in 768a50f95.
import assert from "node:assert/strict";

console.log(process.version, process.platform, process.arch);

// packages/adapter/src/native/emit.ts, filesUnder()
// Simulate the paths returned by a single subdirectory. V8's argument
// ceiling varies with the platform and how deep the caller is on the stack.
const children = Array.from({ length: 132672 }, (_, i) => 'chunks/' + i + '.js');
try {
  const files = [];
  files.push(...children);
  console.log('Spread succeeded on this runtime for', files.length, 'paths');
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
  console.log('Spread failed for', children.length, 'paths', error.message);
}
const files = [];
for (const child of children) files.push(child);
assert.deepEqual(files, children);
console.log('Iteration kept every path in order');

// packages/adapter/src/native/files.ts, nativeDestinations()
// A Node app can generate Worker code as text without importing it.
const pattern = /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)?['"]cloudflare:/u;
const cases = [
  ['line comment', '// import "cloudflare:workers";', false],
  ['block comment', '/* import "cloudflare:workers"; */', false],
  ['generated source', 'const source = `import { DurableObject } from "cloudflare:workers";`;', false],
  ['static import', 'import { DurableObject } from "cloudflare:workers";', true],
  ['dynamic import', 'const m = import("cloudflare:workers");', true],
  ['require', 'const m = require("cloudflare:workers");', true],
  ['real import inside interpolation', 'const s = `result ${import("cloudflare:workers")}`;', true],
  ['comment and real import', '// import "cloudflare:workers";\nimport "cloudflare:workers";', true],
];
console.table(cases.map(([example, code, expectedRejection]) => ({
  example,
  expectedRejection,
  regexRejection: pattern.test(code),
})));
