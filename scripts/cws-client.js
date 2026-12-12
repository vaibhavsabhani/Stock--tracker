import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { verifyExtensionZip } from './build-zip.js';
import {
  calculateNextReleaseVersion,
  compareChromeVersions,
  extractRemoteVersions,
  parseChromeVersion,
  updateWorkspaceVersions,
} from './version-manager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

export const CWS_API_BASE = 'https://chromewebstore.googleapis.com';

export const DEFAULT_STATUS_TIMEOUT_MS = 15_000;
export const DEFAULT_UPLOAD_TIMEOUT_MS = 120_000;
export const DEFAULT_PUBLISH_TIMEOUT_MS = 30_000;
export const DEFAULT_STATUS_MAX_RETRIES = 2;
export const DEFAULT_STATUS_RETRY_DELAY_MS = 1_000;

export const KNOWN_ITEM_STATES = new Set([
  '',
  'ITEM_STATE_UNSPECIFIED',
  'PENDING_REVIEW',
  'UNDER_REVIEW',
  'STAGED',
  'PUBLISHED',
  'PUBLISHED_TO_TESTERS',
  'REJECTED',
  'CANCELLED',
]);

export const KNOWN_UPLOAD_STATES = new Set([
  'UPLOAD_STATE_UNSPECIFIED',
  'SUCCEEDED',
  'IN_PROGRESS',
  'FAILED',
  'NOT_FOUND',
]);

function buildItemPath(publisherId, itemId) {
  const pub = String(publisherId || '').trim();
  const item = String(itemId || '').trim();
  if (!pub || !item) {
    throw new Error('Missing CWS_PUBLISHER_ID or CWS_ITEM_ID.');
  }
  return `publishers/${encodeURIComponent(pub)}/items/${encodeURIComponent(item)}`;
}

function classifyHttpGuidance(status) {
  if (status === 401) {
    return 'Authentication rejected (401). Verify Workload Identity Federation OAuth token and Chrome Web Store scope.';
  }
  if (status === 403) {
    return 'Permission denied (403). Verify the GCP service account is linked in CWS Developer Dashboard and permitted for this publisher/item.';
  }
  if (status === 404) {
    return 'Publisher or item not found (404). Verify CWS_PUBLISHER_ID and CWS_ITEM_ID secrets.';
  }
  if (status === 429) {
    return 'Rate limited by Chrome Web Store API (429). Retry cleanly after backoff.';
  }
  if (status >= 500 && status <= 599) {
    return `Chrome Web Store server error (${status}). Inspect release metadata and CWS status before retrying.`;
  }
  return '';
}

function createApiError(message, details = {}) {
  const err = new Error(message);
  Object.assign(err, details);
  return err;
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs, operationName) {
  const controller = new AbortController();
  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;

  const timerId = setTimeout(() => {
    controller.abort(
      new DOMException(
        `Chrome Web Store V2 ${operationName} timed out after ${timeoutMs}ms`,
        'TimeoutError',
      ),
    );
  }, timeoutMs);

  try {
    return await fetchImpl(url, { ...init, signal });
  } catch (err) {
    const isTimeout =
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      /timed out|timeout|aborted/i.test(String(err?.message || ''));
    if (isTimeout) {
      throw createApiError(
        `Chrome Web Store V2 ${operationName} timed out after ${timeoutMs}ms.`,
        {
          isTimeout: true,
          isRetryable: operationName === 'fetchStatus',
          isNetworkAmbiguous: operationName !== 'fetchStatus',
        },
      );
    }
    throw createApiError(
      `Chrome Web Store V2 ${operationName} transport error: ${err?.message || err}`,
      {
        isTimeout: false,
        isRetryable: operationName === 'fetchStatus',
        isNetworkAmbiguous: operationName !== 'fetchStatus',
      },
    );
  } finally {
    clearTimeout(timerId);
  }
}

async function parseJsonResponse(response, operationName) {
  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsed = { rawBody: rawText };
  }

  if (!response.ok) {
    const status = response.status;
    const apiMessage =
      parsed?.error?.message ||
      parsed?.message ||
      rawText ||
      `HTTP ${status}`;
    const apiStatus = parsed?.error?.status ? ` [${parsed.error.status}]` : '';
    const guidance = classifyHttpGuidance(status);
    const suffix = guidance ? ` — ${guidance}` : '';
    const isTransient = status === 429 || (status >= 500 && status <= 599);
    throw createApiError(
      `Chrome Web Store V2 ${operationName} failed (HTTP ${status}${apiStatus}): ${apiMessage}${suffix}`,
      {
        statusCode: status,
        apiStatus: parsed?.error?.status || null,
        isRetryable: operationName === 'fetchStatus' && isTransient,
        isTimeout: false,
        isNetworkAmbiguous: false,
      },
    );
  }

  return parsed;
}

/**
 * Assesses remote Chrome Web Store fetchStatus payload to ensure a new release is safe.
 * Never cancels any active review. Stops on pending review, staged item, active upload, takedown, or unknown state.
 */
export function assessRemoteReleaseReadiness(statusPayload = {}) {
  const publishedState =
    String(statusPayload?.publishedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED').trim() ||
    'ITEM_STATE_UNSPECIFIED';
  const submittedState =
    String(statusPayload?.submittedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED').trim() ||
    'ITEM_STATE_UNSPECIFIED';
  const lastAsyncUploadState =
    String(statusPayload?.lastAsyncUploadState || 'UPLOAD_STATE_UNSPECIFIED').trim() ||
    'UPLOAD_STATE_UNSPECIFIED';

  const takenDown = Boolean(statusPayload?.takenDown);
  const warned = Boolean(statusPayload?.warned);
  const remoteVersions = extractRemoteVersions(statusPayload);

  if (takenDown) {
    throw new Error(
      'Deployment blocked: extension is currently marked takenDown=true in Chrome Web Store. Resolve the policy notice manually in the Developer Dashboard.',
    );
  }

  if (!KNOWN_ITEM_STATES.has(submittedState)) {
    throw new Error(
      `Deployment blocked: unrecognized Chrome Web Store submittedItemRevisionStatus.state "${submittedState}". Stop and inspect the item manually in the Chrome Web Store Developer Dashboard before retrying.`,
    );
  }

  if (submittedState === 'PENDING_REVIEW' || submittedState === 'UNDER_REVIEW') {
    throw new Error(
      `Deployment blocked: submission state is ${submittedState}. Wait for Google review to complete. This pipeline never cancels active reviews.`,
    );
  }

  if (submittedState === 'STAGED') {
    throw new Error(
      'Deployment blocked: an approved revision is currently STAGED in Chrome Web Store. Publish or inspect the staged revision manually in the Developer Dashboard before uploading a new version.',
    );
  }

  if (lastAsyncUploadState === 'IN_PROGRESS') {
    throw new Error(
      'Deployment blocked: previous asynchronous upload is still IN_PROGRESS. Wait for it to finish and check "npm run release:status".',
    );
  }

  const notes = [];
  if (warned) {
    notes.push('WARNING: Chrome Web Store reports warned=true on this item.');
  }
  if (submittedState === 'REJECTED') {
    notes.push('Notice: previous submitted revision was REJECTED; submitting a higher corrected version is allowed.');
  }
  if (submittedState === 'CANCELLED') {
    notes.push('Notice: previous submission was CANCELLED; submitting a higher version is allowed.');
  }
  if (lastAsyncUploadState === 'FAILED') {
    notes.push('Notice: previous async upload reported FAILED; uploading a fresh package.');
  }

  return {
    safeToRelease: true,
    publishedState,
    submittedState,
    lastAsyncUploadState,
    takenDown,
    warned,
    highestRemoteVersion: remoteVersions.highestVersion,
    highestPublishedVersion: remoteVersions.highestPublishedVersion,
    highestSubmittedVersion: remoteVersions.highestSubmittedVersion,
    publishedVersions: remoteVersions.publishedVersions,
    submittedVersions: remoteVersions.submittedVersions,
    notes,
  };
}

/**
 * Reconciles preserved release metadata with live Chrome Web Store fetchStatus output.
 * Guarantees no blind retries after ambiguous failures, no accidental cancellation,
 * no overwrites of ambiguous drafts, and no inference from ITEM_STATE_UNSPECIFIED alone.
 */
export function reconcileRemoteWithMetadata({
  statusPayload = {},
  metadata = {},
  isRecovery = false,
}) {
  const targetVersion = parseChromeVersion(metadata.version).raw;
  const publishedState =
    String(statusPayload?.publishedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED').trim() ||
    'ITEM_STATE_UNSPECIFIED';
  const submittedState =
    String(statusPayload?.submittedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED').trim() ||
    'ITEM_STATE_UNSPECIFIED';
  const lastAsyncUploadState =
    String(statusPayload?.lastAsyncUploadState || 'UPLOAD_STATE_UNSPECIFIED').trim() ||
    'UPLOAD_STATE_UNSPECIFIED';

  const takenDown = Boolean(statusPayload?.takenDown);
  const remote = extractRemoteVersions(statusPayload);
  const manualHint =
    `Inspect Chrome Web Store Developer Dashboard (Build -> Status) for Item ID "${metadata.itemId || 'unknown'}" ` +
    `and verify preserved artifact "${metadata.zipName || ''}" (version ${targetVersion}, SHA-256 ${metadata.zipSha256 || 'unknown'}).`;

  if (takenDown) {
    return {
      action: 'STOP_BLOCKED',
      reason: `Extension is marked takenDown=true in Chrome Web Store. ${manualHint}`,
    };
  }

  if (!KNOWN_ITEM_STATES.has(submittedState)) {
    return {
      action: 'STOP_AMBIGUOUS',
      reason: `Unrecognized Chrome Web Store submittedItemRevisionStatus.state "${submittedState}". ${manualHint}`,
    };
  }

  if (remote.publishedVersions.includes(targetVersion)) {
    return {
      action: 'ALREADY_PUBLISHED',
      reason: `Target version ${targetVersion} is already published live in Chrome Web Store.`,
    };
  }

  if (
    remote.highestPublishedVersion &&
    compareChromeVersions(targetVersion, remote.highestPublishedVersion) <= 0
  ) {
    return {
      action: 'STOP_CONFLICT',
      reason: `Target version ${targetVersion} is not strictly greater than published Chrome Web Store version ${remote.highestPublishedVersion}. Start a fresh release instead.`,
    };
  }

  if (submittedState === 'PENDING_REVIEW' || submittedState === 'UNDER_REVIEW') {
    if (remote.submittedVersions.includes(targetVersion)) {
      return {
        action: 'ALREADY_PENDING_REVIEW',
        reason: `Target version ${targetVersion} is already submitted and ${submittedState} in Chrome Web Store.`,
      };
    }
    return {
      action: 'STOP_BLOCKED',
      reason: `Another submission (${remote.submittedVersions.join(', ') || 'unknown version'}) is currently ${submittedState}. This pipeline never cancels active reviews. ${manualHint}`,
    };
  }

  if (submittedState === 'STAGED') {
    if (remote.submittedVersions.includes(targetVersion)) {
      return {
        action: 'ALREADY_STAGED',
        reason: `Target version ${targetVersion} is already approved and STAGED in Chrome Web Store. Publish it manually in the Developer Dashboard.`,
      };
    }
    return {
      action: 'STOP_BLOCKED',
      reason: `Another revision (${remote.submittedVersions.join(', ') || 'unknown'}) is currently STAGED. ${manualHint}`,
    };
  }

  if (lastAsyncUploadState === 'IN_PROGRESS') {
    return {
      action: 'STOP_AMBIGUOUS',
      reason: `An asynchronous upload is still IN_PROGRESS in Chrome Web Store. Wait for completion via "npm run release:status". ${manualHint}`,
    };
  }

  const uploadOutcome = String(metadata.uploadOutcome || 'NOT_STARTED');
  const publishOutcome = String(metadata.publishOutcome || 'NOT_STARTED');

  if (publishOutcome === 'AMBIGUOUS_NETWORK_ERROR') {
    return {
      action: 'STOP_AMBIGUOUS',
      reason: `Previous :publish call ended in an ambiguous network/timeout state and remote status is "${submittedState}" (not confirmed PENDING_REVIEW/PUBLISHED for ${targetVersion}). Do not blindly retry mutations. ${manualHint}`,
    };
  }

  if (uploadOutcome === 'AMBIGUOUS_NETWORK_ERROR' || uploadOutcome === 'TIMED_OUT_POLLING') {
    return {
      action: 'STOP_AMBIGUOUS',
      reason: `Previous :upload ended with "${uploadOutcome}" and Chrome Web Store fetchStatus does not return ZIP checksums to prove which package was uploaded. Do not blindly re-upload or publish. ${manualHint}`,
    };
  }

  if (uploadOutcome === 'SUCCEEDED') {
    if (submittedState === 'REJECTED') {
      return {
        action: 'STOP_BLOCKED',
        reason: `Submitted revision is REJECTED. Start a new release version rather than re-submitting ${targetVersion}.`,
      };
    }

    // Never treat ITEM_STATE_UNSPECIFIED alone as proof our draft is intact:
    // require explicit SUCCEEDED lastAsyncUploadState + no conflicting submittedVersions.
    const conflictingSubmitted = remote.submittedVersions.filter((v) => v !== targetVersion);
    if (lastAsyncUploadState !== 'SUCCEEDED' || conflictingSubmitted.length > 0) {
      return {
        action: 'STOP_AMBIGUOUS',
        reason:
          `Cannot safely confirm the uploaded draft for ${targetVersion} (lastAsyncUploadState="${lastAsyncUploadState}", submittedVersions="${remote.submittedVersions.join(', ') || 'None'}"). ` +
          `Because fetchStatus does not expose ZIP checksums or all drafts reliably, aborting without re-uploading or overwriting. ${manualHint}`,
      };
    }

    return {
      action: 'PUBLISH_ONLY',
      reason: `Recorded metadata confirms ${targetVersion} upload SUCCEEDED (ZIP SHA-256 ${metadata.zipSha256}) and remote lastAsyncUploadState=SUCCEEDED with no conflicts; safe to submit existing upload for review.`,
    };
  }

  if (uploadOutcome === 'NOT_STARTED' || uploadOutcome === 'FAILED') {
    if (
      remote.highestVersion &&
      compareChromeVersions(targetVersion, remote.highestVersion) <= 0
    ) {
      return {
        action: 'STOP_CONFLICT',
        reason: `Target version ${targetVersion} is not strictly greater than remote Chrome Web Store version ${remote.highestVersion}.`,
      };
    }

    const hasUnexpectedSubmittedDraft =
      submittedState === 'ITEM_STATE_UNSPECIFIED' &&
      (remote.submittedVersions.length > 0 || (isRecovery && lastAsyncUploadState === 'SUCCEEDED'));
    if (hasUnexpectedSubmittedDraft) {
      return {
        action: 'STOP_AMBIGUOUS',
        reason:
          `Remote Chrome Web Store reports unexpected draft/upload activity (submittedVersions="${remote.submittedVersions.join(', ') || 'None'}", lastAsyncUploadState="${lastAsyncUploadState}") ` +
          `even though this run never completed an upload. Refusing to overwrite an ambiguous draft. ${manualHint}`,
      };
    }

    return {
      action: 'UPLOAD_AND_PUBLISH',
      reason: `No active submission or conflicting draft exists; safe to upload preserved ${metadata.zipName} (v${targetVersion}) and submit for review.`,
    };
  }

  return {
    action: 'STOP_AMBIGUOUS',
    reason: `Unrecognized metadata uploadOutcome "${uploadOutcome}". ${manualHint}`,
  };
}

/**
 * Fetches Chrome Web Store item status with bounded timeout and bounded retries on transient errors.
 */
export async function fetchStatus({
  accessToken,
  publisherId,
  itemId,
  signal,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_STATUS_TIMEOUT_MS,
  maxRetries = DEFAULT_STATUS_MAX_RETRIES,
  retryDelayMs = DEFAULT_STATUS_RETRY_DELAY_MS,
}) {
  if (!accessToken) throw new Error('Missing CWS_ACCESS_TOKEN.');
  const itemPath = buildItemPath(publisherId, itemId);
  const url = `${CWS_API_BASE}/v2/${itemPath}:fetchStatus`;

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    }

    try {
      const response = await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'GET',
          signal,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
        timeoutMs,
        'fetchStatus',
      );
      return await parseJsonResponse(response, 'fetchStatus');
    } catch (err) {
      lastError = err;
      if (!err?.isRetryable || attempt >= maxRetries) {
        throw err;
      }
    }
  }

  throw lastError;
}

/**
 * Polls asynchronous upload status using official UploadState enum handling:
 * SUCCEEDED, IN_PROGRESS, FAILED, NOT_FOUND, UPLOAD_STATE_UNSPECIFIED.
 */
export async function pollAsyncUpload({
  accessToken,
  publisherId,
  itemId,
  fetchImpl = fetch,
  pollIntervalMs = 5_000,
  maxPollAttempts = 18,
  timeoutMs = DEFAULT_STATUS_TIMEOUT_MS,
  maxRetries = DEFAULT_STATUS_MAX_RETRIES,
  retryDelayMs = DEFAULT_STATUS_RETRY_DELAY_MS,
}) {
  let lastObservedState = 'UPLOAD_STATE_UNSPECIFIED';

  for (let attempt = 1; attempt <= maxPollAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    const latestStatus = await fetchStatus({
      accessToken,
      publisherId,
      itemId,
      fetchImpl,
      timeoutMs,
      maxRetries,
      retryDelayMs,
    });
    const asyncState = String(latestStatus?.lastAsyncUploadState || '').trim();
    lastObservedState = asyncState || 'UPLOAD_STATE_UNSPECIFIED';

    if (!KNOWN_UPLOAD_STATES.has(lastObservedState)) {
      throw createApiError(
        `Unrecognized Chrome Web Store UploadState "${lastObservedState}" during async upload polling. Stop and inspect status manually before retrying.`,
        { uploadOutcome: 'TIMED_OUT_POLLING', lastObservedState },
      );
    }

    if (lastObservedState === 'SUCCEEDED') {
      return {
        uploadState: 'SUCCEEDED',
        statusAfterUpload: latestStatus,
      };
    }

    if (lastObservedState === 'FAILED') {
      throw createApiError(
        'Chrome Web Store asynchronous upload FAILED. Do not call :publish; inspect the package and retry safely.',
        { uploadOutcome: 'FAILED', lastObservedState },
      );
    }

    // IN_PROGRESS, NOT_FOUND, and UPLOAD_STATE_UNSPECIFIED continue bounded polling.
    // NOT_FOUND is never treated as success.
  }

  throw createApiError(
    `Chrome Web Store asynchronous upload was not confirmed SUCCEEDED after ${maxPollAttempts} polling attempts (last observed state: "${lastObservedState}"). Stop without calling :publish and inspect "npm run release:status" before retrying.`,
    { uploadOutcome: 'TIMED_OUT_POLLING', lastObservedState },
  );
}

/**
 * Uploads an extension ZIP to Chrome Web Store V2 (single mutation request; never blindly retried).
 */
export async function uploadPackage({
  accessToken,
  publisherId,
  itemId,
  zipBuffer,
  signal,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
  pollIntervalMs = 5_000,
  maxPollAttempts = 18,
  statusTimeoutMs = DEFAULT_STATUS_TIMEOUT_MS,
  statusMaxRetries = DEFAULT_STATUS_MAX_RETRIES,
  statusRetryDelayMs = DEFAULT_STATUS_RETRY_DELAY_MS,
}) {
  if (!accessToken) throw new Error('Missing CWS_ACCESS_TOKEN.');
  if (!zipBuffer || zipBuffer.length === 0) {
    throw new Error('Cannot upload empty ZIP buffer.');
  }

  const itemPath = buildItemPath(publisherId, itemId);
  const url = `${CWS_API_BASE}/upload/v2/${itemPath}:upload`;

  const response = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/zip',
      },
      body: zipBuffer,
    },
    timeoutMs,
    'upload',
  );

  const result = await parseJsonResponse(response, 'upload');
  const uploadState = String(result?.uploadState || '').trim();

  if (uploadState && !KNOWN_UPLOAD_STATES.has(uploadState)) {
    throw createApiError(
      `Chrome Web Store :upload returned unrecognized uploadState "${uploadState}". Stop and check "npm run release:status".`,
      { uploadOutcome: 'AMBIGUOUS_NETWORK_ERROR', uploadState },
    );
  }

  if (uploadState === 'SUCCEEDED') {
    return result;
  }

  if (uploadState === 'FAILED') {
    throw createApiError('Chrome Web Store :upload failed with uploadState="FAILED".', {
      uploadOutcome: 'FAILED',
      uploadState,
    });
  }

  if (
    uploadState === 'IN_PROGRESS' ||
    uploadState === 'NOT_FOUND' ||
    uploadState === 'UPLOAD_STATE_UNSPECIFIED' ||
    !uploadState
  ) {
    const pollRes = await pollAsyncUpload({
      accessToken,
      publisherId,
      itemId,
      fetchImpl,
      pollIntervalMs,
      maxPollAttempts,
      timeoutMs: statusTimeoutMs,
      maxRetries: statusMaxRetries,
      retryDelayMs: statusRetryDelayMs,
    });
    return {
      ...result,
      ...pollRes,
    };
  }

  return result;
}

/**
 * Submits the uploaded extension revision for review (single mutation request; never blindly retried).
 */
export async function publishPackage({
  accessToken,
  publisherId,
  itemId,
  publishType = 'DEFAULT_PUBLISH',
  deployPercentage,
  signal,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_PUBLISH_TIMEOUT_MS,
}) {
  if (!accessToken) throw new Error('Missing CWS_ACCESS_TOKEN.');
  const itemPath = buildItemPath(publisherId, itemId);
  const url = `${CWS_API_BASE}/v2/${itemPath}:publish`;

  const payload = { publishType };
  if (Number.isInteger(deployPercentage)) {
    payload.deployInfos = [{ deployPercentage }];
  }

  const response = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    },
    timeoutMs,
    'publish',
  );

  return parseJsonResponse(response, 'publish');
}

function appendStepSummary(markdown) {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
}

function writeGitHubOutputs(entries) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(entries).map(([k, v]) => `${k}=${v ?? ''}`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}

function formatStatusMarkdown(statusPayload, localVersion) {
  const versions = extractRemoteVersions(statusPayload);
  const publishedState =
    statusPayload?.publishedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED';
  const submittedState =
    statusPayload?.submittedItemRevisionStatus?.state || 'ITEM_STATE_UNSPECIFIED';

  return [
    '### Chrome Web Store Status (`fetchStatus`)',
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    `| Item ID | \`${statusPayload?.itemId || process.env.CWS_ITEM_ID || 'unknown'}\` |`,
    `| Published State | \`${publishedState}\` |`,
    `| Published Versions | \`${versions.publishedVersions.join(', ') || 'None'}\` |`,
    `| Submitted State | \`${submittedState}\` |`,
    `| Submitted Versions | \`${versions.submittedVersions.join(', ') || 'None'}\` |`,
    `| Highest Remote Version | \`${versions.highestVersion || 'None'}\` |`,
    `| Workspace Version | \`${localVersion}\` |`,
    `| Last Async Upload State | \`${statusPayload?.lastAsyncUploadState || 'UPLOAD_STATE_UNSPECIFIED'}\` |`,
    `| Taken Down / Warned | \`${Boolean(statusPayload?.takenDown)} / ${Boolean(statusPayload?.warned)}\` |`,
    '',
  ].join('\n');
}

export function writeReleaseMetadata(metadataPath, data) {
  fs.mkdirSync(path.dirname(metadataPath), { recursive: true });
  fs.writeFileSync(metadataPath, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Validates preserved release artifact and metadata before any upload or recovery action.
 */
export function validatePreservedReleaseArtifact({
  metadata,
  zipPath,
  expectedCommitSha = '',
  expectedPublisherId = '',
  expectedItemId = '',
}) {
  if (!metadata || typeof metadata !== 'object') {
    throw new Error('Missing or invalid release-metadata.json.');
  }
  const requiredFields = [
    'sourceBranch',
    'commitSha',
    'version',
    'zipName',
    'zipSha256',
    'publisherId',
    'itemId',
    'workflowRunId',
  ];
  for (const field of requiredFields) {
    if (!metadata[field]) {
      throw new Error(`Release metadata is missing required field "${field}".`);
    }
  }

  if (expectedCommitSha && metadata.commitSha !== expectedCommitSha) {
    throw new Error(
      `Release metadata commit identity mismatch: expected ${expectedCommitSha}, got ${metadata.commitSha}. Refusing to deploy artifact from a different commit.`,
    );
  }
  if (expectedPublisherId && metadata.publisherId !== expectedPublisherId) {
    throw new Error(
      `Release metadata publisherId mismatch: expected ${expectedPublisherId}, got ${metadata.publisherId}.`,
    );
  }
  if (expectedItemId && metadata.itemId !== expectedItemId) {
    throw new Error(
      `Release metadata itemId mismatch: expected ${expectedItemId}, got ${metadata.itemId}. Only target Indian Stock Tracker may be published.`,
    );
  }

  const verifiedZip = verifyExtensionZip(zipPath, {
    expectedVersion: metadata.version,
    expectedSha256: metadata.zipSha256,
  });

  if (path.basename(verifiedZip.zipPath) !== metadata.zipName) {
    throw new Error(
      `ZIP filename mismatch: expected ${metadata.zipName}, got ${path.basename(verifiedZip.zipPath)}.`,
    );
  }

  return verifiedZip;
}

async function runCli() {
  const [command, argPath] = process.argv.slice(2);
  const accessToken = process.env.CWS_ACCESS_TOKEN || '';
  const publisherId = process.env.CWS_PUBLISHER_ID || '';
  const itemId = process.env.CWS_ITEM_ID || '';

  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'),
  );
  const localVersion = String(manifest.version || '').trim();

  if (command === 'status') {
    const status = await fetchStatus({ accessToken, publisherId, itemId });
    appendStepSummary(formatStatusMarkdown(status, localVersion));
    return;
  }

  if (command === 'prepare') {
    const releaseType = String(process.env.RELEASE_TYPE || '').trim();
    const sourceBranch = String(process.env.SOURCE_BRANCH || 'unknown').trim();
    const commitSha = String(process.env.COMMIT_SHA || 'unknown').trim();
    const allowFourPart = process.env.ALLOW_FOUR_PART_VERSION === 'true';

    const status = await fetchStatus({ accessToken, publisherId, itemId });
    appendStepSummary(formatStatusMarkdown(status, localVersion));

    const readiness = assessRemoteReleaseReadiness(status);
    for (const note of readiness.notes) {
      console.log(note);
    }

    const versionPlan = calculateNextReleaseVersion({
      statusPayload: status,
      localVersion,
      releaseType,
      allowFourPart,
    });

    updateWorkspaceVersions(versionPlan.nextVersion, rootDir);

    const summary = [
      '### Release Version Plan',
      '',
      `- **Source branch:** \`${sourceBranch}\``,
      `- **Commit SHA:** \`${commitSha}\``,
      `- **Local source version:** \`${versionPlan.localVersion}\``,
      `- **Current Chrome Web Store version:** \`${versionPlan.currentCwsVersion || 'None'}\``,
      `- **Calculated release version:** \`${versionPlan.nextVersion}\``,
      '',
    ].join('\n');
    appendStepSummary(summary);

    writeGitHubOutputs({
      next_version: versionPlan.nextVersion,
      local_version: versionPlan.localVersion,
      current_cws_version: versionPlan.currentCwsVersion || '',
    });
    return;
  }

  if (command === 'init-metadata') {
    const zipPath = argPath
      ? path.resolve(argPath)
      : path.join(rootDir, 'dist', `indian-stock-tracker-v${localVersion}.zip`);
    const verifiedZip = verifyExtensionZip(zipPath, { expectedVersion: localVersion });

    const metadataPath = path.join(rootDir, 'dist', 'release-metadata.json');
    const metadata = {
      sourceBranch: String(process.env.SOURCE_BRANCH || 'unknown').trim(),
      commitSha: String(process.env.COMMIT_SHA || '').trim(),
      releaseType: String(process.env.RELEASE_TYPE || '').trim(),
      version: verifiedZip.version,
      currentCwsVersion: String(process.env.CURRENT_CWS_VERSION || '').trim() || null,
      zipName: verifiedZip.zipName,
      zipSha256: verifiedZip.sha256,
      zipSizeBytes: verifiedZip.sizeBytes,
      publisherId,
      itemId,
      workflowRunId: String(process.env.WORKFLOW_RUN_ID || '').trim(),
      workflowRunAttempt: String(process.env.WORKFLOW_RUN_ATTEMPT || '1').trim(),
      uploadOutcome: 'NOT_STARTED',
      publishOutcome: 'NOT_STARTED',
      publishType: 'DEFAULT_PUBLISH',
      statusAfterPublish: null,
      createdAt: new Date().toISOString(),
      error: null,
    };

    if (!metadata.commitSha || !metadata.publisherId || !metadata.itemId || !metadata.workflowRunId) {
      throw new Error(
        'Cannot initialize release metadata without COMMIT_SHA, CWS_PUBLISHER_ID, CWS_ITEM_ID, and WORKFLOW_RUN_ID.',
      );
    }

    writeReleaseMetadata(metadataPath, metadata);
    console.log(
      `Initialized pre-upload release metadata at ${metadataPath} (v${metadata.version}, zip=${metadata.zipName}, sha256=${metadata.zipSha256.slice(0, 12)}...).`,
    );
    return;
  }

  if (command === 'publish') {
    const metadataPath = path.join(rootDir, 'dist', 'release-metadata.json');
    if (!fs.existsSync(metadataPath)) {
      throw new Error(
        `Missing preserved metadata at ${metadataPath}. Ensure artifact preservation ran before publish.`,
      );
    }

    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    const zipPath = argPath
      ? path.resolve(argPath)
      : path.join(rootDir, 'dist', metadata.zipName);

    const verifiedZip = validatePreservedReleaseArtifact({
      metadata,
      zipPath,
      expectedCommitSha: String(process.env.COMMIT_SHA || '').trim(),
      expectedPublisherId: publisherId,
      expectedItemId: itemId,
    });

    const isRecovery =
      process.env.IS_RECOVERY === 'true' ||
      Number(process.env.WORKFLOW_RUN_ATTEMPT || '1') > 1;

    try {
      const remoteStatus = await fetchStatus({ accessToken, publisherId, itemId });
      appendStepSummary(formatStatusMarkdown(remoteStatus, verifiedZip.version));

      const decision = reconcileRemoteWithMetadata({
        statusPayload: remoteStatus,
        metadata,
        isRecovery,
      });

      console.log(`Reconciliation result: ${decision.action} — ${decision.reason}`);

      if (
        decision.action === 'ALREADY_PUBLISHED' ||
        decision.action === 'ALREADY_PENDING_REVIEW' ||
        decision.action === 'ALREADY_STAGED'
      ) {
        metadata.publishOutcome = decision.action;
        metadata.completedAt = new Date().toISOString();
        metadata.error = null;
        writeReleaseMetadata(metadataPath, metadata);
        appendStepSummary(
          [
            `### Chrome Web Store Reconciliation: \`${decision.action}\``,
            '',
            `- **Version:** \`${metadata.version}\``,
            `- **ZIP SHA-256:** \`${metadata.zipSha256}\``,
            `- **Details:** ${decision.reason}`,
            '',
          ].join('\n'),
        );
        return;
      }

      if (
        decision.action === 'STOP_BLOCKED' ||
        decision.action === 'STOP_CONFLICT' ||
        decision.action === 'STOP_AMBIGUOUS'
      ) {
        throw new Error(`${decision.action}: ${decision.reason}`);
      }

      const zipBuffer = fs.readFileSync(verifiedZip.zipPath);

      if (decision.action === 'UPLOAD_AND_PUBLISH') {
        metadata.uploadOutcome = 'ATTEMPTING';
        metadata.uploadAttemptedAt = new Date().toISOString();
        writeReleaseMetadata(metadataPath, metadata);

        try {
          const uploadRes = await uploadPackage({
            accessToken,
            publisherId,
            itemId,
            zipBuffer,
          });
          metadata.uploadOutcome = uploadRes.uploadState || 'SUCCEEDED';
          metadata.uploadedCrxVersion = uploadRes.crxVersion || metadata.version;
          writeReleaseMetadata(metadataPath, metadata);
        } catch (uploadErr) {
          metadata.uploadOutcome = uploadErr?.uploadOutcome
            ? uploadErr.uploadOutcome
            : uploadErr?.isNetworkAmbiguous
              ? 'AMBIGUOUS_NETWORK_ERROR'
              : 'FAILED';
          writeReleaseMetadata(metadataPath, metadata);
          throw uploadErr;
        }
      }

      // UPLOAD_AND_PUBLISH (now uploaded cleanly) or PUBLISH_ONLY (confirmed draft from same run)
      metadata.publishOutcome = 'ATTEMPTING';
      metadata.publishAttemptedAt = new Date().toISOString();
      writeReleaseMetadata(metadataPath, metadata);

      try {
        const publishRes = await publishPackage({
          accessToken,
          publisherId,
          itemId,
          publishType: 'DEFAULT_PUBLISH',
        });
        metadata.publishOutcome = publishRes.state || 'PENDING_REVIEW';
        writeReleaseMetadata(metadataPath, metadata);
      } catch (publishErr) {
        metadata.publishOutcome = publishErr?.isNetworkAmbiguous
          ? 'AMBIGUOUS_NETWORK_ERROR'
          : 'FAILED';
        writeReleaseMetadata(metadataPath, metadata);
        throw publishErr;
      }

      const postStatus = await fetchStatus({ accessToken, publisherId, itemId });
      metadata.statusAfterPublish = {
        publishedState: postStatus?.publishedItemRevisionStatus?.state || null,
        submittedState: postStatus?.submittedItemRevisionStatus?.state || null,
        lastAsyncUploadState: postStatus?.lastAsyncUploadState || null,
      };
      metadata.completedAt = new Date().toISOString();
      metadata.error = null;
      writeReleaseMetadata(metadataPath, metadata);

      appendStepSummary(
        [
          '### Chrome Web Store Submission Completed',
          '',
          `- **Version:** \`${metadata.uploadedCrxVersion || metadata.version}\``,
          `- **Original Run ID:** \`${metadata.workflowRunId}\``,
          `- **ZIP SHA-256:** \`${metadata.zipSha256}\``,
          `- **Upload Outcome:** \`${metadata.uploadOutcome}\``,
          `- **Submitted State:** \`${metadata.publishOutcome}\``,
          `- **Publish Mode:** \`DEFAULT_PUBLISH\` (automatic publish upon approval)`,
          '',
        ].join('\n'),
      );
    } catch (err) {
      metadata.error = err.message;
      metadata.failedAt = new Date().toISOString();
      writeReleaseMetadata(metadataPath, metadata);
      throw err;
    }
    return;
  }

  throw new Error('Usage: node scripts/cws-client.js <status|prepare|init-metadata|publish> [zipPath]');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  runCli().catch((err) => {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  });
}
