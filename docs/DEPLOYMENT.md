# Chrome Web Store CI/CD Deployment Guide

Complete deployment and operations manual for **Indian Stock Tracker - Live NSE/BSE Prices** (`vaibhavsabhani/Stock--tracker`, Chrome Web Store Item ID `ikgbkamnflhhgfpnbgfolampapofikod`).

---

## 1. Architecture Summary

This pipeline uses **read-only local Git validation + GitHub Actions `workflow_dispatch` + Chrome Web Store API V2 + Google Cloud Workload Identity Federation**.

- **Zero automated Git writes:** Neither local scripts nor GitHub Actions ever execute `git add`, `git commit`, `git push`, `git tag`, `git merge`, `git checkout`, `git switch`, `git reset`, or `git stash`.
- **Both Browser UI and Terminal CLI supported:** You can trigger `release.yml` and `cws-status.yml` directly from the GitHub website without `gh` CLI authentication, or from a personal terminal via `npm run release:*`.
- **No Git tags required:** Workflows trigger manually (`workflow_dispatch`) on authorized branches (`main`, `feature/cicd`) and pin the exact commit SHA across every job.
- **Branch-aware dynamic versioning:** Multiple branches may hold stale local `manifest.json` versions. On normal runs, CI queries Chrome Web Store `:fetchStatus`, computes a strictly higher next version, updates temporary runner workspace files only, runs checks + offline tests, builds the ZIP, preserves the ZIP + metadata artifact **before** any remote upload, and submits with `DEFAULT_PUBLISH`.
- **Safe defaults & reconciliation:**
  - Normal pushes & PRs trigger `.github/workflows/ci.yml` only (validate + offline test + ZIP artifact; **never** publish).
  - Active reviews (`PENDING_REVIEW`, `UNDER_REVIEW`, `STAGED`, `IN_PROGRESS`) block uploads and are **never** cancelled automatically.
  - Failed post-upload deployments recover via `recovery_run_id`, reconciling live CWS status against preserved release metadata and artifact SHA-256 without recalculating versions.

---

## 2. External Google Cloud & GitHub Configuration Reference

### Google Cloud Configuration
- **Project ID:** `indian-stock-tracker-517506`
- **Project Number:** `225920723490`
- **Enabled APIs:** `chromewebstore.googleapis.com`, `iam.googleapis.com`, `iamcredentials.googleapis.com`, `sts.googleapis.com`, `cloudresourcemanager.googleapis.com`
- **Service Account:** `chrome-web-store-publisher@indian-stock-tracker-517506.iam.gserviceaccount.com`
- **Workload Identity Pool ID:** `github-actions`
- **OIDC Provider ID:** `github`
- **OIDC Issuer:** `https://token.actions.githubusercontent.com`
- **WIF Provider Resource:** `projects/225920723490/locations/global/workloadIdentityPools/github-actions/providers/github`
- **Attribute Mapping:** `attribute.repository_id = assertion.repository_id` (plus repository/ref attributes)
- **CEL Security Condition:**
  ```cel
  assertion.repository == 'vaibhavsabhani/Stock--tracker' &&
  assertion.ref in ['refs/heads/main', 'refs/heads/feature/cicd'] &&
  assertion.event_name == 'workflow_dispatch' &&
  assertion.workflow_ref in [
    'vaibhavsabhani/Stock--tracker/.github/workflows/release.yml@' + assertion.ref,
    'vaibhavsabhani/Stock--tracker/.github/workflows/cws-status.yml@' + assertion.ref
  ]
  ```
- **Impersonation:** Service account impersonation (`roles/iam.workloadIdentityUser`) bound to the repository's `attribute.repository_id`.

### GitHub Secrets & Variables
All four production repository secrets are configured under **Repository -> Settings -> Secrets and variables -> Actions**:

| Secret Name | Purpose |
| :--- | :--- |
| `CWS_WIF_PROVIDER` | `projects/225920723490/locations/global/workloadIdentityPools/github-actions/providers/github` |
| `CWS_SERVICE_ACCOUNT_EMAIL` | `chrome-web-store-publisher@indian-stock-tracker-517506.iam.gserviceaccount.com` |
| `CWS_PUBLISHER_ID` | Chrome Web Store Developer Publisher UUID |
| `CWS_ITEM_ID` | `ikgbkamnflhhgfpnbgfolampapofikod` |

Optional Repository Variable:
- `CWS_ALLOWED_BRANCHES`: Comma-separated authorized branch list (defaults to `main,feature/cicd`). Note: any added branch must also be permitted in the GCP WIF CEL condition and GitHub `chrome-web-store` environment rules.

---

## 3. GitHub Environment & Default Branch Requirement

1. **Default branch requirement (`main`):**
   - GitHub Actions requires `.github/workflows/release.yml` and `.github/workflows/cws-status.yml` to exist on the repository's default branch (`main`) before `workflow_dispatch` appears in the UI or succeeds via `gh workflow run --ref <branch>`.
2. **Environment branch policy (`chrome-web-store`):**
   - Both `cws-status.yml` and `release.yml` reference `environment: chrome-web-store`.
   - If you configure deployment branch restrictions under **Settings -> Environments -> `chrome-web-store`**, include both `main` and `feature/cicd`.

---

## 4. Releasing from the GitHub Website (Method A — No `gh` CLI Required)

Ideal when releasing from any machine without authenticating GitHub CLI:

1. Ensure your desired changes are manually committed and pushed to `main` or `feature/cicd`.
2. Open `https://github.com/vaibhavsabhani/Stock--tracker/actions`.
3. Select **Chrome Web Store Release** (`release.yml`) in the left sidebar.
4. Click **Run workflow**.
5. Choose the **Branch** (`main` or `feature/cicd`).
6. Select `release_type`: `patch`, `minor`, or `major`.
7. Leave **`expected_sha`** blank and **`recovery_run_id`** blank.
8. Click **Run workflow**.
   - GitHub Actions automatically pins the exact `github.sha` across every job (`verify_branch_and_commit` -> `prepare_and_package` -> `publish_to_chrome_web_store`).

### Checking Status from the GitHub Website (Read-Only)
1. Open `https://github.com/vaibhavsabhani/Stock--tracker/actions`.
2. Select **Chrome Web Store Status** (`cws-status.yml`).
3. Click **Run workflow**, select `main` or `feature/cicd`, and click **Run workflow**.
4. Inspect the workflow **Run Summary** for live `publishedItemRevisionStatus`, `submittedItemRevisionStatus`, and `lastAsyncUploadState`.

---

## 5. Releasing from a Personal Terminal (Method B — `gh` CLI)

Optional for personally authenticated computers (`gh auth login`):

```bash
# 1. Run local readiness verification (no Git writes, no version edits, no publish)
npm run release:check

# 2. Manually commit & push your changes
git add <files>
git commit -m "feat: describe your change"
git push origin <branch>

# 3. Trigger branch-aware read-only CWS status check
npm run release:status

# 4. Trigger release on current authorized branch (passes --ref <branch> & expected_sha=<HEAD>)
npm run release:patch   # or release:minor / release:major
```

### Command Reference

| Command | Behavior |
| :--- | :--- |
| `npm run check` | Validates MV3 `manifest.json`, CWS metadata lengths, version parity with `package.json`, required assets, and JS syntax. |
| `npm run test:offline` | Runs all deterministic offline unit tests (`node --test`). |
| `npm run build:zip` | Rejects symlinks/sensitive files, zips `manifest.json`, `icons/`, `src/` cleanly into `dist/`, verifies allowlist & SHA-256. |
| `npm run release:check` | Runs `check`, `test:offline`, and `build:zip` safely with zero version/Git/remote side effects. |
| `npm run release:status` | Runs read-only `cws-client.js status` locally if `CWS_ACCESS_TOKEN` is exported, otherwise detects current authorized branch and dispatches `cws-status.yml --ref <branch>`. |
| `npm run release:patch` | Verifies clean pushed branch + `gh` auth and dispatches `release.yml --ref <branch> -f release_type=patch -f expected_sha=<HEAD>`. |
| `npm run release:minor` | Same as `release:patch` with `release_type=minor`. |
| `npm run release:major` | Same as `release:patch` with `release_type=major`. |

---

## 6. Failed Deployment Recovery Procedure

`release.yml` splits packaging and publishing into separate jobs:
1. `prepare_and_package` calculates the next version, tests, builds the ZIP, writes `dist/release-metadata.json`, and preserves **`cws-release-package-<run_id>`** **before** any remote upload runs.
2. `publish_to_chrome_web_store` downloads that exact preserved package, verifies `commitSha`, `itemId`, `publisherId`, manifest version, and `zipSha256`, reconciles remote `:fetchStatus`, and executes `:upload` / `:publish`, saving **`cws-release-outcome-<run_id>`**.

### How Retries Work Safely
- **Do NOT use "Re-run all jobs":** `prepare_and_package` intentionally blocks `run_attempt > 1` so version recalculation can never drift after a partial attempt.
- **If failure occurred inside `publish_to_chrome_web_store`:**
  1. First run **Chrome Web Store Status** (`cws-status.yml`) or `npm run release:status` to inspect live store state.
  2. Trigger **Chrome Web Store Release** (`release.yml`) from the **same branch** at the **same commit**, setting **`recovery_run_id`** to the failed workflow's numeric Run ID (or use **Re-run failed jobs** if only `publish_to_chrome_web_store` failed).
  3. The reconciliation engine (`reconcileRemoteWithMetadata`) enforces strict Chrome Web Store V2 safety rules:
     - **Already Published (`PUBLISHED`) or Already Pending Review (`PENDING_REVIEW`/`UNDER_REVIEW` matching `version`):** Reports completion cleanly and exits `0` without uploading.
     - **Another Release Pending Review / Staged / Taken Down:** Stops immediately; never cancels active reviews or overwrites staged releases.
     - **Confirmed Upload (`uploadOutcome=SUCCEEDED`), Pre-Publish Failure (`publishOutcome` `NOT_STARTED` or `FAILED`), and Remote `lastAsyncUploadState=SUCCEEDED` with no version conflict:** Submits the already-uploaded package via `:publish` (`DEFAULT_PUBLISH`) without re-uploading.
     - **Ambiguous Network Failure (`AMBIGUOUS_NETWORK_ERROR`, `TIMED_OUT_POLLING`) or Unconfirmed Draft (`ITEM_STATE_UNSPECIFIED` without `SUCCEEDED` `lastAsyncUploadState` or conflicting `submittedVersions`):** Because `:fetchStatus` does not expose ZIP checksums or guarantee exposing all drafts, CI stops and prints explicit manual inspection instructions (`zipName`, `zipSha256`, Dashboard URL) rather than guessing or overwriting an ambiguous draft.
