#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Command line of the converter (Node only; the library, index.ts, has no Node imports).

import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cgmToSvg, isBinaryCgm, listElements } from './index.ts';
import type { CgmOptions } from './index.ts';

export const USAGE = `mitim-xml-cgm <file.cgm | folder>... [options]

  -o, --out <dir>         output folder (default: beside each CGM)
  -r, --recursive         also the CGMs in subfolders of a folder (under --out in the same subfolders)
  --size <mm>             size of the longer side of pictures with abstract scaling (default: 200)
  --id-prefix <text>      prefix of every SVG id and CSS class
  --max-pixels <n>        the most cells of one raster image (default: 16777216)
  --link-schemes <list>   URI schemes of hotspot links written as SVG links (default: http,https,mailto,ftp)
  --hotspots              also <name>.hotspots.json: the hotspots of each picture
  --list                  list the elements of each CGM instead of converting
  -q, --quiet             no warnings

A folder means its *.cgm files. Writes <name>.svg, or <name>-1.svg, <name>-2.svg, … for a metafile of several
pictures. Exit code 1 when a file cannot be read as a binary CGM.`;

/** The CGM files of a folder (*.cgm, any case), sorted; with subfolders when recursive. Paths relative to the folder. */
function cgmFiles(dir: string, recursive: boolean, sub = ''): string[] {
  const files: string[] = [];
  for (const e of readdirSync(path.join(dir, sub), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = path.join(sub, e.name);
    if (e.isDirectory()) {
      if (recursive) files.push(...cgmFiles(dir, true, rel));
    } else if (/\.cgm$/i.test(e.name)) files.push(rel);
  }
  return files;
}

type Io = { out: (line: string) => void; err: (line: string) => void };

/** Runs the command line; the exit code. */
export function cli(argv: string[], io: Io = { out: console.log, err: console.error }): number {
  const args: string[] = [];
  let out: string | undefined;
  const options: CgmOptions = {};
  let recursive = false;
  let hotspots = false;
  let list = false;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a}: value missing`);
      return v;
    };
    if (a === '-o' || a === '--out') out = value();
    else if (a === '-r' || a === '--recursive') recursive = true;
    else if (a === '--size') {
      options.size = Number(value());
      if (!(options.size > 0)) throw new Error('--size: a positive number of mm');
    } else if (a === '--max-pixels') {
      options.maxPixels = Number(value());
      if (!(options.maxPixels > 0)) throw new Error('--max-pixels: a positive number');
    } else if (a === '--link-schemes') options.linkSchemes = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--id-prefix') options.idPrefix = value();
    else if (a === '--hotspots') hotspots = true;
    else if (a === '--list') list = true;
    else if (a === '-q' || a === '--quiet') quiet = true;
    else if (a === '-h' || a === '--help') {
      io.out(USAGE);
      return 0;
    } else if (a.startsWith('-')) throw new Error(`${a}: unknown option\n\n${USAGE}`);
    else args.push(a);
  }
  if (!args.length) {
    io.err(USAGE);
    return 2;
  }
  // each file and the folder its SVG goes to
  const files: { file: string; dir: string }[] = [];
  for (const a of args) {
    if (statSync(a, { throwIfNoEntry: false })?.isDirectory()) {
      const found = cgmFiles(a, recursive);
      if (!found.length) io.err(`${a}: no CGM files`);
      for (const rel of found) files.push({ file: path.join(a, rel), dir: path.join(out ?? a, path.dirname(rel)) });
    } else files.push({ file: a, dir: out ?? path.dirname(a) });
  }
  let code = 0;
  for (const { file, dir } of files) {
    const bytes = new Uint8Array(readFileSync(file));
    if (!isBinaryCgm(bytes)) {
      io.err(`${file}: not a binary CGM`);
      code = 1;
      continue;
    }
    if (list) {
      io.out(`${file}:`);
      for (const e of listElements(bytes)) io.out(`  ${e.cls}/${e.id} ${e.name} [${e.bytes}]${e.text !== undefined ? ` ${JSON.stringify(e.text)}` : ''}`);
      continue;
    }
    const r = cgmToSvg(bytes, options);
    if (!quiet) for (const w of r.warnings) io.err(`${file}: ${w.replace(/^CGM: /, '')}`);
    if (!r.pictures.length) {
      io.err(`${file}: no picture`);
      code = 1;
      continue;
    }
    mkdirSync(dir, { recursive: true });
    const base = path.join(dir, path.basename(file).replace(/\.[^.]+$/, ''));
    r.pictures.forEach((p, i) => {
      const name = r.pictures.length > 1 ? `${base}-${i + 1}` : base;
      writeFileSync(`${name}.svg`, p.svg);
      io.out(`${name}.svg`);
      if (hotspots) {
        writeFileSync(`${name}.hotspots.json`, JSON.stringify(p.hotspots, null, 2) + '\n');
        io.out(`${name}.hotspots.json`);
      }
    });
  }
  return code;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = cli(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 2;
  }
}
