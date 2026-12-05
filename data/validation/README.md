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
