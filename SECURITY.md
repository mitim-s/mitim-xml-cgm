<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 MITIM Professional Services DOO -->

# Security

## Reporting a vulnerability

Please report security problems by email to [info@mitim-s.com](mailto:info@mitim-s.com), not in public issues. Include the version, a CGM file that shows the problem if you can, and what happens. We answer within a few working days and tell you when a fix is released.

## Supported versions

Security fixes are made for the latest release.

## Converting untrusted CGM files

The converter is written for CGM files from any source:

- It never throws on a damaged or truncated file; it converts what it can read and reports warnings.
- Raster images (cell arrays, pattern tables, tiles, embedded PNGs) with more than `maxPixels` cells (default 16 777 216) are not drawn, and neither are images with less data than they declare, so a small file cannot make it allocate large amounts of memory.
- Hotspot links are written as SVG links only when they have no scheme (relative links, `#id`) or a scheme of `linkSchemes` (default `http`, `https`, `mailto`, `ftp`). Others, such as `javascript:` and `data:`, stay in the hotspot data only.
- Text from the file is escaped in the SVG.

When you show the SVG inside an HTML page, treat it as content from the file's source: prefer an `<img>` element, or keep the defaults above when you insert the SVG markup into the page.
