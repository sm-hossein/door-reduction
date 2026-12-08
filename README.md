# Door Reduction

Door Reduction calculates manufacturing dimensions, components, options, build notes, and clearance adjustments for security doors and gates. It is a Node.js conversion of a legacy Microsoft Access/VBA application and includes both a local API and Zoho CRM/widget integration.

## What this repository contains

- The calculation engine used to convert opening measurements and product rules into build dimensions.
- Clearance checks for existing knobs and deadbolts.
- CSV-backed data access for local development and testing.
- A Zoho CRM data provider for production order-item, product, component, and photo data.
- Zoho widgets for entering reduction measurements and viewing or exporting results.
- PDF reduction-sheet generation with component tables, notes, and production QA fields.
- The original Access/VBA modules for comparison with the Node.js implementation.

## Requirements

- Node.js 18 or newer
- npm

## Installation

```bash
npm install
```

## Running locally

Start the API server:

```bash
npm start
```

The service listens on `http://localhost:3001` by default and serves static files from `public/`.

For development with automatic restart:

```bash
npm run dev
```

## Local API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/` | Service health response |
| `GET` | `/api/door/jobs` | Lists locally available door jobs |
| `GET` | `/api/door/:jobNumber` | Returns a door and its associated product |
| `GET` | `/api/door/:jobNumber/sides` | Returns the applicable sides for a door |

The local API reads the CSV fixtures in `data/`. The Zoho runtime instead retrieves live CRM records through `src/zohoDataProvider.cjs`.

## Testing

Run the Node test suite with:

```bash
npm test
```

The regression suite currently focuses on standard glass sizing for single, French, and patio configurations, including paired operator-door boundary cases.

PDF regression tests also exercise both widgets with single-sided, paired, and
overflowing reports. They verify three complete sets in order: Production Copy,
Quality Control Copy, and File Copy. Only the heading differs; side numbering,
continuation pages, manufacturing content, and QA fields are preserved.
Set `PDF_REVIEW_OUTPUT` to a local directory when running `npm test` to save the
synthetic PDF fixtures for visual review. Tests use the same pinned `pdf-lib`
version as the widgets and do not contact CRM.

## Input-widget keyboard behavior

The Door Reduction input widget uses searchable comboboxes for its single-value
picklists and provides search inside the Options multi-picklist. Arrow keys move
through results, Enter selects, and Escape closes an open list. Search filters
existing CRM choices only; it never creates a new picklist value. Existing CRM
values remain visible when current field metadata does not contain them.

Outside an open picklist, Enter advances through visible editable single-line
controls and Shift+Enter moves backward. Read-only, disabled, and hidden fields
are skipped, textareas keep normal multiline Enter behavior, and the last field
advances to Reduce without activating it. CRM-derived read-only values use a
distinct grey high-contrast appearance, remain selectable for copying, and are
removed from the keyboard tab sequence. Focusing a prefilled picklist does not
open or change it; users type, click, or use an arrow key to open choices. An
empty Options search has no highlighted result, so Enter cannot accidentally
select the first option. If a typed single-picklist search has no matches, Enter
keeps focus in that field and displays an inline error; Escape cancels the search
and restores the previously selected value.

## Calculation flow

1. A data provider loads the door, product, component, option, and reference data.
2. `src/init.js` normalizes that data into a calculation context.
3. `src/calculations.js`, `src/components.js`, and `src/clearanceCheck.js` calculate sizes, components, notes, and clearance requirements.
4. `src/calcDoorOutput.js` produces the result consumed by the widgets and PDF generator.

The legacy VBA modules are retained in `legacy-access-vba/` to make parity checks and migration debugging possible. The local Access database itself is intentionally ignored because it is a large, environment-specific artifact.

## Shared local reduction model

The local SQLite model is product-neutral at its storage and provider boundary. It stores
configured product inputs, Product Definitions, optional Product Definition Positions, Product
Definition Components, Components, reference tables, calculation results, and comparisons.
`createSharedReductionModel()` exposes those concepts without Door terminology.

The existing Node.js Door calculator is unchanged. `createDoorReductionProvider()` is the thin
compatibility adapter that translates the shared model back to its established `getDoorById`,
side, and Door Type provider calls. New product families should use the shared interface instead
of adding their vocabulary to the shared storage schema. The next intended adapter is Classic
Awning; most Classic definitions can begin flat and do not require positioned children.

New local databases default to `.shadow/reduction-model.sqlite`. The shared provider can read an
older database without modifying it. A subsequent import or validation write migrates the former
`reduction_inputs`, `results`, and `comparisons` table and column names in place without changing
their JSON payloads. Keep a backup when the private local database is irreplaceable; normal
validation databases remain reproducible and Git-ignored.

RP1-T17 verification ran the curated Door/Gate corpus through this boundary: 43,278 of 43,278
comparisons matched, with zero mismatches and zero errors.

### Classic Awning Product Definition

RP1-T18 adds `RETRACTABLE AWNING - CLASSIC` as the first non-Door Product Definition. It is
intentionally flat: the retained calculator evaluates one complete assembly, and the available
evidence does not establish an independently configurable or reusable child assembly. Its 21
component specifications use stable requirement keys and record required, conditional, optional,
or calculated applicability.

Fifteen local Components are generated from selected identity fields in read-only Zoho CRM
`Products` records: record ID, product name, product category, and description. Pricing, stock,
ownership, customer, and operational fields are neither copied nor required at runtime. The local
Component records retain their source-product evidence but do not query or depend on CRM. Six
requirements without a suitable Product source remain explicitly `unresolved`.

Import the public definition into the default local database:

```text
npm run model:import:classic-awning
```

To include the private, Git-ignored RP1-T14 clean validation dataset, run:

```text
python scripts/import_classic_awning_model.py --database .shadow/reduction-model.sqlite --validation-dataset <path-to-awning-validation-dataset.jsonl> --report reports/classic-awning-model-coverage.json
```

### Classic Awning calculation adapter

RP1-T19 packages the retained production Classic calculator under
`src/legacy/classic-awning/` and exposes it through `createClassicAwningAdapter` and the
product-neutral `createReductionDispatcher`. The legacy formulas remain isolated; the adapter
turns their object output into component rows keyed by the RP1-T18 requirements and retains the
complete legacy output for exact oracle comparison. It does not query CRM or replace the Door
calculation path.

Validate the adapter against the private clean oracle corpus without committing row-level data:

```bash
npm run reduction:classic-awning:validate -- <path-to-awning-validation-dataset.jsonl>
```

The committed aggregate report records 573/573 exact matches, zero mismatches, and zero errors.

The importer admits only inputs whose exact product key is `RETRACTABLE AWNING - CLASSIC`, stores
them as configured-product inputs, and reports the admitted count. The validated RP1-T14 local
dataset contains 573 such cases. This step models applicability and coverage only; it does not run
or replace the Classic calculation formulas.

## Local shadow validation

The shadow harness validates a proposed Product Definition mapping without changing CRM or the
authoritative calculation engine. It captures selected records through the existing local data
provider, calculates a baseline, maps the records into proposed Product Definitions and Product
Definition Components, adapts that model back through the same calculator boundary, and compares
component identity, group, section, quantity, and size.

Door's CRM migration to Product Definitions and Product Definition Components was already
completed. Here, "proposed" refers to a local mapping supplied for comparison; the harness does not
introduce a new Door business schema. It validates local snapshots and adapters around the same
Node.js calculation engine rather than implementing an independent replacement engine.

Python 3 is required only for its standard-library SQLite support. Run the default sanitized local
single-door and French-door examples with:

```bash
npm run shadow:door
```

Choose other local fixture IDs or output locations with:

```bash
node scripts/run-shadow-validation.js --doors=15681,15692 --database=.shadow/reduction-model.sqlite --report=.shadow/latest-report.txt
```

Replay an already sanitized snapshot instead of capturing the bundled CSV fixtures:

```bash
node scripts/run-shadow-validation.js --snapshot=path/to/sanitized-snapshot.json --database=.shadow/reduction-model.sqlite --report=.shadow/latest-report.txt
```

Validate an independently prepared proposed model against that snapshot:

```bash
node scripts/run-shadow-validation.js --snapshot=path/to/sanitized-snapshot.json --model=path/to/proposed-model.json --database=.shadow/reduction-model.sqlite --report=.shadow/latest-report.txt
```

The proposed-model JSON object requires four arrays: `definitions`, `productDefinitionPositions`,
`productDefinitionComponents`, and `components`. Each definition needs `id`, `sourceId`, `name`, and
`definitionType`. A multi-sided Door uses an assembly Product Definition as the parent and ordered
Product Definition Positions that reference its existing primary or secondary Product Definition
for each side. Each position needs `id`,
`parentProductDefinitionId`, `childProductDefinitionId`, `position`, `role`, `sequence`, and
`quantity`. Each Product Definition Component needs `id`, `productDefinitionId`,
`sourceProductComponentId`, `componentId`, `group`, `section`, `side`, `quantityRule`, and
`measurement`. Invalid or missing references are reported as `INVALID` and produce a non-zero exit.
The runner uses `python3` on Unix and `py -3` on Windows. Set the `PYTHON` environment variable to an
explicit Python 3 executable when neither launcher is available.

The text report lists each Door case, baseline/shadow component counts, component-level differences,
and rules that could not be mapped. Review any `DIFF`, `INVALID`, or unmappable rule before accepting a proposed
definition. A clean run reports `MATCH` for every case and `Unmappable rules: none`; this is validation
evidence only and does not change the existing Node.js engine's authority.

The database and report are local ignored artifacts. The database contains the source snapshot, proposed
definitions, current and shadow results, and explicit comparison rows. Never place credentials,
unsanitized CRM exports, or customer data in committed fixtures. The harness performs no CRM
writes. Multi-sided Door composition is local model structure only; the existing Node.js result
remains authoritative during validation.

### Local model explorer

After creating the local database with `npm run shadow:door`, start the read-only model explorer:

```bash
npm run explorer:door
```

To replace the sample-only view with a read-only Door catalog exported from Zoho CRM, save the
export as `.shadow/crm-door-catalog.json` and run:

```bash
npm run explorer:import
npm run explorer:door
```

The import expects `productDefinitions`, `productDefinitionComponents`, and `components` arrays.
It appends a `crm-catalog` run and never writes to Zoho CRM. The `.shadow` directory remains local
and Git-ignored so the CRM export and generated SQLite database cannot be committed accidentally.

Open the printed local URL. The explorer presents Product Definitions, Product Definition
Positions, Product Definition Components, Components, and validation runs through module-style
list and record views. Product Definition records include related positions and components. The
server binds to `127.0.0.1`, opens SQLite in read-only mode, and provides no editing operations.

On Unix, or when the Windows Python launcher is unavailable, run:

```bash
python3 scripts/model_explorer.py --database .shadow/reduction-model.sqlite
```

## Project structure

| Path | Description |
| --- | --- |
| `src/` | Calculation engine, normalization logic, static tables, and data providers |
| `test/` | Node regression tests |
| `data/` | CSV fixtures used by the local data provider |
| `public/zoho-widget/` | Active Zoho widget applications and browser assets |
| `legacy-access-vba/` | Original Microsoft Access/VBA modules used as the behavioral reference |
| `Door Pictures/` | Product reference images and their extraction/upload records |
| `docs/` | Technical documentation for calculation behavior |
| `scripts/` | Analysis, image extraction/upload, and Zoho OAuth helper scripts |
| `server.js` | Local Express API entry point |
| `DoorReductionBackend.js` | Zoho serverless backend entry point |
| `config.json` | Zoho function routing configuration |

## Zoho integration

`DoorReductionBackend.js` is the Zoho serverless entry point. It accepts an `orderItemsId` (or `doorId`), loads the related CRM data, runs the calculation engine, and returns the reduction result as JSON.

The scripts used for OAuth token exchange and product-photo upload require credentials to be supplied through parameters or environment variables. Credential files, CRM exports, local databases, and temporary extraction output are excluded by `.gitignore` and must not be committed.

## Development notes

- Keep JavaScript calculation changes aligned with the corresponding behavior in `legacy-access-vba/` unless the difference is an intentional bug fix.
- Add regression coverage for changes to measurements, glass classification, clearance checks, or component sizing.
- Treat files under `Door Pictures/` as maintained reference assets. Other generated PDFs, widget build output, and temporary extraction files should remain untracked.
