#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdir, rm } from 'node:fs/promises';

await mkdir('.tmp', { recursive: true });

const targets = [
  ['test/engine.test.ts', '.tmp/engine.test.mjs'],
  ['test/history.test.ts', '.tmp/history.test.mjs'],
  ['test/numbers.test.ts', '.tmp/numbers.test.mjs'],
  ['test/render.test.tsx', '.tmp/render.test.mjs'],
];

for (const [entry, outfile] of targets) {
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile,
    packages: 'external',
    external: ['node:*'],
    jsx: 'automatic',
    logLevel: 'warning',
  });
}

let failed = false;
for (const [, outfile] of targets) {
  try {
    await import(new URL(`../${outfile}`, import.meta.url).href);
  } catch (error) {
    failed = true;
    console.error(error);
  }
  await rm(outfile, { force: true });
}
if (failed) process.exitCode = 1;
