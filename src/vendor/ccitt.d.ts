// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Types of ccitt.js (pdf.js CCITTFaxDecoder).

export type CCITTFaxDecoderOptions = {
  /** < 0: T.6 (Group 4); 0: T.4 one-dimensional; > 0: T.4 two-dimensional */
  K: number;
  EndOfLine: boolean;
  EncodedByteAlign: boolean;
  Columns: number;
  Rows: number;
  EndOfBlock: boolean;
  /** 1 bits for black (the default: 0 bits) */
  BlackIs1: boolean;
};

export declare class CCITTFaxDecoder {
  constructor(source: { next(): number }, options?: CCITTFaxDecoderOptions);
  /** the next byte of the decoded rows (8 cells, most significant bit first), or -1 at the end */
  readNextChar(): number;
}
