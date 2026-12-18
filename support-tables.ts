// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Rewrites the element support section of README.md from ELEMENTS: node support-tables.ts

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { supportTables } from './src/elements.ts';

const BEGIN = '<!-- support:begin -->';
const END = '<!-- support:end -->';

/** The README with the support section from ELEMENTS. */
export function withSupportTables(readme: string): string {
  const a = readme.indexOf(BEGIN);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README.md: no ${BEGIN} … ${END} section`);
  return readme.slice(0, a + BEGIN.length) + '\n\n' + supportTables() + '\n' + readme.slice(b);
}

export const README = fileURLToPath(new URL('./README.md', import.meta.url));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(README, withSupportTables(readFileSync(README, 'utf8')));
}
