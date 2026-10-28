# Door Reduction - GitLab to GitHub CI cutover

**Status: preparation only.** GitLab remains the source of truth until the approved cutover on October 30, 2026. Do not merge this Draft PR before that date and the final repository synchronization.

## Repository-specific decisions

- This project is a Node.js ES module API, calculator library and Zoho CRM widget source repository. Its package.json defines `start`, `dev` and `test`; **there is no `build` script**.
- The GitLab repository has **no .gitlab-ci.yml**. This GitHub workflow is the first automated CI for this repository, not a migration of an existing deployment pipeline.
- CI installs dependencies reproducibly with `npm ci` from `package-lock.json`, and runs Node 22/24 unit tests (calculation, form navigation, and synthetic PDF generation).
- JavaScript syntax checks cover the local API, Zoho backend entrypoints, src and widget JS.
- A separate local-only API smoke job starts `node server.js` and checks health, CSV-backed jobs and missing-job 404. It does not contact live Zoho CRM.
- GitHub Actions has `contents: read` only and needs **no Secrets or Variables**.
- CI runs for PRs targeting main, pushes to main, and manual dispatch. No releases, artifacts, SSH, Cloudflare, registry pushes or Zoho deployment actions are included.

## Before cutover

1. Verify current GitLab and GitHub `main` commit SHAs match. Recheck branches, tags and unmerged changes.
2. Keep this PR Draft and unmerged, review the workflow and verify that the CI check passes in GitHub.
3. At approved cutover, final-sync source and then merge this PR. Branch protection / rulesets can require the actual CI check once its name and success behavior are proven.
4. Plan Zoho CRM production widget/function deployment **separately**, based on the true existing deployment path; no automatic deployment has been assumed.

## How to reproduce locally

```bash
npm ci
npm test
node --check server.js
node server.js
# In a second terminal: curl --fail http://127.0.0.1:3001/
```

The tests use synthetic PDF inputs and tracked CSV data. They should not need Zoho credentials.

## Limitations

- This CI does not compare current Node calculations against every behavior in the historical Access/VBA implementation.
- Production Zoho serverless runtime compatibility (including use of `esm` with CommonJS) is not established merely by `node --check` or local Node tests.
- There is no authored packaging/deploy flow in the repository; migration of actual Zoho app installation is a separate task.
