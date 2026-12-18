// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// The npm package build: dist/ with JavaScript and .d.ts files (node build.ts; npm run build).

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const dir = import.meta.dirname;
const dist = path.join(dir, 'dist');
rmSync(dist, { recursive: true, force: true });
// typescript/bin/tsc in the nearest node_modules (the package does not export it)
let tsc = '';
for (let d = dir; !tsc; d = path.dirname(d)) {
  if (existsSync(path.join(d, 'node_modules', 'typescript', 'bin', 'tsc'))) tsc = path.join(d, 'node_modules', 'typescript', 'bin', 'tsc');
  else if (path.dirname(d) === d) throw new Error('typescript not installed (npm install)');
}
execFileSync(process.execPath, [tsc, '-p', path.join(dir, 'tsconfig.build.json')], { stdio: 'inherit' });
// vendored JavaScript with its types, as it is
mkdirSync(path.join(dist, 'vendor'), { recursive: true });
for (const f of ['ccitt.js', 'ccitt.d.ts']) copyFileSync(path.join(dir, 'src', 'vendor', f), path.join(dist, 'vendor', f));
