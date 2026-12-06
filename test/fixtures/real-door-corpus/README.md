# Real Door reduction regression corpus

This corpus contains real, sanitized Door inputs and authoritative Node.js outputs. It does not
contain synthesized or dimension-perturbed cases.

## Sources

- `crm-baselines.json`: 203 Door/Security Gate cases read from Zoho CRM `Order_Items` on
  2026-12-02. Each already had both `Reduction_Fields` and a saved `Reduction_Result`. The saved
  result is production evidence; it is not regenerated or silently treated as an Access result.
- `legacy-access-snapshot.json.gz`: 5,000 calculable inputs selected deterministically and in a
  type-balanced round-robin from the repository's `data/Door.csv` legacy Access export, with only
  the required shared products, components, mappings, and static tables.
- `legacy-access-baselines.json.gz`: full expected results generated from those 5,000 inputs by
  the authoritative Node.js backend.
- `manifest.json`: provenance, source counts, selected type distribution, known rejected legacy
  rows, artifact sizes, and SHA-256 checksums.

CRM record IDs, historical Door IDs, job/order numbers, names, free-text notes, and dates are not
committed. Stable corpus aliases such as `CRM-0001` and `ACCESS-00001` are used instead. Product
and component engineering identifiers remain because they are required to reproduce calculation
behavior.

Regenerate the legacy-export artifacts with `npm run corpus:door`. Verify checksums and recalculate
all 5,000 legacy cases with `npm run corpus:door:verify`. Regeneration does not access CRM; CRM
baselines require an explicit read-only capture from the connected organization.
