# Synthetic Door regression corpus

This directory contains 5,000 deterministic, synthetic Patio-door cases for local regression and
shadow-validation work. The cases reuse the calculation structure of the largest valid local case
(Door `35806`, 65 calculated component rows) but replace its identity and customer-facing text.
They vary opening width, opening height, door width, fractions, hinge, and operator.

- `snapshot.json.gz` contains the sanitized synthetic inputs and shared reference data.
- `expected-results.json.gz` contains the full expected output from the authoritative Node.js engine.
- `manifest.json` records counts, coverage, compressed sizes, and SHA-256 checksums.

Regenerate all artifacts from repository data with:

```bash
npm run corpus:door
```

Verify checksums, synthetic-data guards, all shadow comparisons, and the complete expected output
against the current calculator with:

```bash
npm run corpus:door:verify
```

The generated cases are validation fixtures, not production or CRM records. Do not replace them
with unsanitized exports.
