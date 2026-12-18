// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// CGM (ISO/IEC 8632, binary encoding) to SVG. Self-contained: no imports at all beyond its own files (no Node
// built-ins, no packages), so it runs in Node and browsers and can move to a package or submodule of its own.
// The command line is cli.ts (Node).

export { type CgmConversion, type CgmOptions, cgmToSvg, type Hotspot, type HotspotLink, type HotspotRegion, listElements, type SvgPicture } from './convert.ts';
export { type ElementInfo, elementInfo, ELEMENTS, type Support, supportTables } from './elements.ts';
export { CgmError, commands, type Command } from './binary.ts';

/** Whether bytes start like a binary CGM (BEGIN METAFILE). */
export const isBinaryCgm = (bytes: Uint8Array): boolean => bytes.length >= 2 && ((bytes[0] << 8) | bytes[1]) >> 5 === 1;
