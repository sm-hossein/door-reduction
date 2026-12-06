# Reduction validation corpus

`Door.validated.csv` is the reference corpus for future Door and Gate reduction-model
equivalence checks. It contains the historical inputs whose original CSV-backed Node.js
reduction completed successfully and whose SQLite parent/child-model output matched exactly.

The original `data/Door.csv` remains the unchanged historical record. Do not replace it with
this curated file.

Regenerate the corpus after completing a full historical comparison:

```text
npm run corpus:validation:build
```

The command currently selects `MATCH` rows from comparison run 7. Update the run argument in
`package.json` deliberately when establishing a newer reviewed reference corpus. The manifest
records source/output hashes, row counts, comparison run, catalog run, and the inclusion rule.

Validate the curated corpus with:

```text
npm run reduction:sqlite:validate-reference
```

The accepted reference result is 43,278 matches, zero mismatches, and zero errors.

## Parent-model coverage supplement

`Door.model-coverage.csv` adds one synthetic, sanitized Single-door input for each local parent
model that has no input in the historical reference corpus. It supplements rather than modifies
the historical evidence. Regenerate and verify it with:

```text
npm run corpus:model-coverage:build
npm run corpus:model-coverage:verify
```

The manifest records the catalog run, generated model names, combined parent coverage, and file
hash. Verification requires every generated case to complete and match exactly between the
original CSV-backed engine and the SQLite composed-model provider where the legacy Product CSV
contains that model. CRM-captured models absent from the legacy Product CSV are recorded as
SQLite-only cases and must complete successfully through the composed-model provider.
