# Real Door Product Definition model validation

Run date: 2026-12-02

## Result

- Overall status: **INVALID**
- Legacy Access-export cases executed: 5000
- Matching cases: 5000
- Current component rows: 118434
- Mapped-model component rows: 118434
- Component differences: 0
- Unmappable rules: 3

| Door type | Cases | Matches | Differences |
|---|---:|---:|---:|
| 1 Gate | 338 | 338 | 0 |
| 1 SideLite | 6 | 6 | 0 |
| 2 Gate | 705 | 705 | 0 |
| 2 SideLite | 2 | 2 | 0 |
| French | 1569 | 1569 | 0 |
| Patio | 811 | 811 | 0 |
| Single | 1569 | 1569 | 0 |

## Unmappable source rules

- invalid-required-field: collection=productDefinitionComponents, index=697, field=section
- invalid-required-field: collection=productDefinitionComponents, index=697, field=quantityRule
- invalid-required-field: collection=productDefinitionComponents, index=697, field=measurement

The current source row at Product Component index 697 is Product Component `3233` for Product `V206`, Component `0`. It has blank section, quantity, and measurement values. One selected Single-door case references `V206`. The model correctly refuses to call this a valid mapping even though the remaining calculated rows show zero component differences.

## CRM baseline boundary

203 sanitized CRM cases with saved production Node.js outputs are committed for future replay. They were not counted as mapped-model passes in this run because the capture contains Order Item inputs and saved outputs, not a complete point-in-time CRM Product Definition/component catalog.

## Interpretation

The Door migration to CRM Product Definitions and Product Definition Components was already
completed. This validation does not propose another Door schema migration. The "mapped model" in
this report is a local, read-only snapshot and adapter for the existing definition structure.

The shadow model maps Product Definitions and Product Definition Components back through the same authoritative Node.js calculator boundary. A MATCH demonstrates that the mapped data model preserves component identity, group, section, quantity, and dimensions for this corpus. It is not evidence that an independent replacement calculation engine agrees with Node.js.

## Reproduction

```bash
npm run corpus:door:verify
npm run corpus:door:model
```
