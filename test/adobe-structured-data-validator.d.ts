// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// @adobe/structured-data-validator ships no types: the part the tests use,
// from its src/index.js (default export) and src/validator.js.
declare module '@adobe/structured-data-validator' {
  export interface ValidationIssue {
    issueMessage: string;
    severity: 'ERROR' | 'WARNING';
    fieldNames: string[];
    rootType: string;
    dataFormat: string;
  }

  /** Items by root type, per format, as `@marbec/web-auto-extractor` returns them. */
  export type ExtractedData = Partial<Record<'jsonld' | 'microdata' | 'rdfa', Record<string, unknown[]>>>;

  export default class Validator {
    /** Without a Schema.org vocabulary, only the Google rich result rules run. */
    constructor(schemaOrgJson?: unknown);
    validate(data: ExtractedData): Promise<ValidationIssue[]>;
  }
}
