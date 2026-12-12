import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  assessRemoteReleaseReadiness,
  reconcileRemoteWithMetadata,
  validatePreservedReleaseArtifact,
  fetchStatus,
  uploadPackage,
  publishPackage,
} from '../scripts/cws-client.js';
import { buildExtensionZip } from '../scripts/build-zip.js';

const ITEM_ID = 'ikgbkamnflhhgfpnbgfolampapofikod';
const PUB_ID = 'pub-uuid-1';
const SHA_A = '1111111111111111111111111111111111111111';
const SHA_B = '2222222222222222222222222222222222222222';

test('CWS Client - Blocks pending review, staged item, async upload in progress, takedown, and unknown states', () => {
  assert.throws(
    () =>
      assessRemoteReleaseReadiness({
        submittedItemRevisionStatus: {
          state: 'PENDING_REVIEW',
          distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.1' }],
        },
      }),
    /PENDING_REVIEW/,
  );

  assert.throws(
    () =>
      assessRemoteReleaseReadiness({
        submittedItemRevisionStatus: { state: 'STAGED' },
      }),
    /STAGED/,
  );

  assert.throws(
    () =>
      assessRemoteReleaseReadiness({
        submittedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
        lastAsyncUploadState: 'IN_PROGRESS',
      }),
    /IN_PROGRESS/,
  );

  assert.throws(
    () =>
      assessRemoteReleaseReadiness({
        takenDown: true,
        publishedItemRevisionStatus: { state: 'PUBLISHED' },
      }),
    /takenDown=true/,
  );

  assert.throws(
    () =>
      assessRemoteReleaseReadiness({
        submittedItemRevisionStatus: { state: 'FUTURE_UNKNOWN_STATE' },
      }),
    /unrecognized/,
  );
});

test('CWS Client - Allows published, rejected, cancelled, and unspecified states cleanly', () => {
  const pub = assessRemoteReleaseReadiness({
    publishedItemRevisionStatus: {
      state: 'PUBLISHED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.1' }],
    },
    submittedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
    lastAsyncUploadState: 'NOT_FOUND',
  });
  assert.strictEqual(pub.safeToRelease, true);
  assert.strictEqual(pub.highestRemoteVersion, '1.0.1');

  const rej = assessRemoteReleaseReadiness({
    publishedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
    submittedItemRevisionStatus: {
      state: 'REJECTED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.0' }],
    },
    lastAsyncUploadState: 'SUCCEEDED',
  });
  assert.strictEqual(rej.safeToRelease, true);
  assert.ok(rej.notes.some((n) => n.includes('REJECTED')));
});

test('CWS Client - Handles UploadState NOT_FOUND during bounded polling and refuses unconfirmed uploads', async () => {
  let pollCalls = 0;
  const mockFetchNotFoundThenSuccess = async (url) => {
    if (url.endsWith(':upload')) {
      return {
        ok: true,
        text: async () => JSON.stringify({ itemId: ITEM_ID, crxVersion: '1.0.2', uploadState: 'IN_PROGRESS' }),
      };
    }
    if (url.endsWith(':fetchStatus')) {
      pollCalls++;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            itemId: ITEM_ID,
            lastAsyncUploadState: pollCalls === 1 ? 'NOT_FOUND' : 'SUCCEEDED',
          }),
      };
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const res = await uploadPackage({
    accessToken: 'tok-abc',
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    zipBuffer: Buffer.from('PKTESTZIP'),
    fetchImpl: mockFetchNotFoundThenSuccess,
    pollIntervalMs: 1,
    maxPollAttempts: 3,
    statusRetryDelayMs: 1,
  });
  assert.strictEqual(res.uploadState, 'SUCCEEDED');
  assert.strictEqual(pollCalls, 2);

  // Never treat persistent NOT_FOUND as success
  const persistentNotFoundFetch = async (url) => {
    if (url.endsWith(':upload')) {
      return {
        ok: true,
        text: async () => JSON.stringify({ itemId: ITEM_ID, uploadState: 'IN_PROGRESS' }),
      };
    }
    return {
      ok: true,
      text: async () => JSON.stringify({ itemId: ITEM_ID, lastAsyncUploadState: 'NOT_FOUND' }),
    };
  };

  await assert.rejects(
    () =>
      uploadPackage({
        accessToken: 'tok-abc',
        publisherId: PUB_ID,
        itemId: ITEM_ID,
        zipBuffer: Buffer.from('PKTESTZIP'),
        fetchImpl: persistentNotFoundFetch,
        pollIntervalMs: 1,
        maxPollAttempts: 2,
        statusRetryDelayMs: 1,
      }),
    (err) => {
      assert.strictEqual(err.uploadOutcome, 'TIMED_OUT_POLLING');
      assert.strictEqual(err.lastObservedState, 'NOT_FOUND');
      return /last observed state: "NOT_FOUND"/.test(err.message);
    },
  );
});

test('CWS Client - Reconciles recovery after successful upload + failed publish, already published, pending review, and ambiguous states', () => {
  const baseMeta = {
    sourceBranch: 'feature/cicd',
    commitSha: SHA_A,
    version: '1.0.2',
    zipName: 'indian-stock-tracker-v1.0.2.zip',
    zipSha256: 'a'.repeat(64),
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    workflowRunId: '999',
  };

  // 1. Successful upload + failed publish -> PUBLISH_ONLY (no re-upload)
  const recPublishOnly = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
      submittedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
      lastAsyncUploadState: 'SUCCEEDED',
    },
    metadata: { ...baseMeta, uploadOutcome: 'SUCCEEDED', publishOutcome: 'FAILED' },
    isRecovery: true,
  });
  assert.strictEqual(recPublishOnly.action, 'PUBLISH_ONLY');

  // 2. Never treat ITEM_STATE_UNSPECIFIED alone as proof of unpublished draft when lastAsyncUploadState is NOT_FOUND
  const recUnconfirmedDraft = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
      submittedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
      lastAsyncUploadState: 'NOT_FOUND',
    },
    metadata: { ...baseMeta, uploadOutcome: 'SUCCEEDED', publishOutcome: 'FAILED' },
    isRecovery: true,
  });
  assert.strictEqual(recUnconfirmedDraft.action, 'STOP_AMBIGUOUS');

  // 3. Remote already published same version -> ALREADY_PUBLISHED (no re-upload/overwrite)
  const recAlreadyPublished = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.2' }] },
    },
    metadata: { ...baseMeta, uploadOutcome: 'AMBIGUOUS_NETWORK_ERROR', publishOutcome: 'NOT_STARTED' },
    isRecovery: true,
  });
  assert.strictEqual(recAlreadyPublished.action, 'ALREADY_PUBLISHED');

  // 4. Exact version already pending review -> ALREADY_PENDING_REVIEW
  const recExactPending = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
      submittedItemRevisionStatus: { state: 'PENDING_REVIEW', distributionChannels: [{ crxVersion: '1.0.2' }] },
    },
    metadata: { ...baseMeta, uploadOutcome: 'SUCCEEDED', publishOutcome: 'AMBIGUOUS_NETWORK_ERROR' },
    isRecovery: true,
  });
  assert.strictEqual(recExactPending.action, 'ALREADY_PENDING_REVIEW');

  // 5. Another version pending review -> STOP_BLOCKED (never cancel)
  const recOtherPending = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
      submittedItemRevisionStatus: { state: 'PENDING_REVIEW', distributionChannels: [{ crxVersion: '1.0.3' }] },
    },
    metadata: { ...baseMeta, uploadOutcome: 'NOT_STARTED', publishOutcome: 'NOT_STARTED' },
    isRecovery: true,
  });
  assert.strictEqual(recOtherPending.action, 'STOP_BLOCKED');

  // 6. Ambiguous network error during :upload or :publish without confirmed status -> STOP_AMBIGUOUS
  const recAmbiguousPublish = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
      submittedItemRevisionStatus: { state: 'ITEM_STATE_UNSPECIFIED' },
      lastAsyncUploadState: 'SUCCEEDED',
    },
    metadata: { ...baseMeta, uploadOutcome: 'SUCCEEDED', publishOutcome: 'AMBIGUOUS_NETWORK_ERROR' },
    isRecovery: true,
  });
  assert.strictEqual(recAmbiguousPublish.action, 'STOP_AMBIGUOUS');

  // 7. Duplicate version against live published -> STOP_CONFLICT
  const recDuplicate = reconcileRemoteWithMetadata({
    statusPayload: {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.2' }] },
    },
    metadata: { ...baseMeta, version: '1.0.1', uploadOutcome: 'NOT_STARTED', publishOutcome: 'NOT_STARTED' },
    isRecovery: false,
  });
  assert.strictEqual(recDuplicate.action, 'STOP_CONFLICT');
});

test('CWS Client - Validates preserved release artifact integrity and original commit identity', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ist-art-test-'));
  try {
    const built = buildExtensionZip({ outDir });
    const meta = {
      sourceBranch: 'main',
      commitSha: SHA_A,
      version: built.version,
      zipName: built.zipName,
      zipSha256: built.sha256,
      publisherId: PUB_ID,
      itemId: ITEM_ID,
      workflowRunId: '555',
    };

    const ok = validatePreservedReleaseArtifact({
      metadata: meta,
      zipPath: built.zipPath,
      expectedCommitSha: SHA_A,
      expectedPublisherId: PUB_ID,
      expectedItemId: ITEM_ID,
    });
    assert.strictEqual(ok.sha256, built.sha256);

    assert.throws(
      () =>
        validatePreservedReleaseArtifact({
          metadata: meta,
          zipPath: built.zipPath,
          expectedCommitSha: SHA_B,
          expectedPublisherId: PUB_ID,
          expectedItemId: ITEM_ID,
        }),
      /commit identity mismatch/,
    );

    assert.throws(
      () =>
        validatePreservedReleaseArtifact({
          metadata: meta,
          zipPath: built.zipPath,
          expectedCommitSha: SHA_A,
          expectedPublisherId: PUB_ID,
          expectedItemId: 'wrong-other-extension-id',
        }),
      /itemId mismatch/,
    );
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('CWS Client - Applies AbortSignal HTTP timeouts, retries read-only GET safely, never retries mutations', async () => {
  let statusAttempts = 0;
  const mockRetryableStatusFetch = async (_url, init) => {
    assert.ok(init.signal instanceof AbortSignal);
    statusAttempts++;
    if (statusAttempts < 3) {
      return { ok: false, status: 503, text: async () => JSON.stringify({ error: { message: 'Unavailable' } }) };
    }
    return {
      ok: true,
      text: async () => JSON.stringify({ itemId: ITEM_ID, publishedItemRevisionStatus: { state: 'PUBLISHED' } }),
    };
  };

  const okStatus = await fetchStatus({
    accessToken: 'tok-abc',
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    fetchImpl: mockRetryableStatusFetch,
    maxRetries: 2,
    retryDelayMs: 1,
  });
  assert.strictEqual(okStatus.itemId, ITEM_ID);
  assert.strictEqual(statusAttempts, 3);

  // Never retry 403
  let forbiddenAttempts = 0;
  await assert.rejects(
    () =>
      fetchStatus({
        accessToken: 'tok-abc',
        publisherId: PUB_ID,
        itemId: ITEM_ID,
        fetchImpl: async () => {
          forbiddenAttempts++;
          return {
            ok: false,
            status: 403,
            text: async () =>
              JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'Not allowed' } }),
          };
        },
        maxRetries: 2,
        retryDelayMs: 1,
      }),
    /HTTP 403 \[PERMISSION_DENIED\]/,
  );
  assert.strictEqual(forbiddenAttempts, 1);

  // Abort-aware mock fetch that handles both pre-aborted signals and subsequent aborts cleanly,
  // using a referenced fallback guard timer that is always cleared to keep Node 20/22/24 deterministic.
  const createAbortAwareSlowFetch = (onCall) => (_url, init) => {
    onCall();
    const signal = init?.signal;
    if (signal?.aborted) {
      return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'));
    }

    return new Promise((_resolve, reject) => {
      let fallbackTimer;
      const cleanup = () => {
        if (fallbackTimer !== undefined) {
          clearTimeout(fallbackTimer);
          fallbackTimer = undefined;
        }
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(signal?.reason || new DOMException('Timed out', 'TimeoutError'));
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      fallbackTimer = setTimeout(() => {
        cleanup();
        reject(new Error('Expected AbortSignal to trigger before fallback timeout'));
      }, 2_000);
    });
  };

  // Pre-aborted signal on publish rejects deterministically without retrying mutation
  let preAbortedAttempts = 0;
  await assert.rejects(
    () =>
      publishPackage({
        accessToken: 'tok-abc',
        publisherId: PUB_ID,
        itemId: ITEM_ID,
        signal: AbortSignal.abort(new DOMException('Pre-aborted', 'AbortError')),
        fetchImpl: createAbortAwareSlowFetch(() => {
          preAbortedAttempts++;
        }),
        timeoutMs: 50,
      }),
    (err) => {
      assert.strictEqual(err.isTimeout, true);
      assert.strictEqual(err.isNetworkAmbiguous, true);
      return /timed out/.test(err.message);
    },
  );
  assert.strictEqual(preAbortedAttempts, 1);

  // Subsequent timeout abort on publish aborts cleanly without retrying mutation
  let publishAttempts = 0;
  await assert.rejects(
    () =>
      publishPackage({
        accessToken: 'tok-abc',
        publisherId: PUB_ID,
        itemId: ITEM_ID,
        fetchImpl: createAbortAwareSlowFetch(() => {
          publishAttempts++;
        }),
        timeoutMs: 15,
      }),
    (err) => {
      assert.strictEqual(err.isTimeout, true);
      assert.strictEqual(err.isNetworkAmbiguous, true);
      return /timed out after 15ms/.test(err.message);
    },
  );
  assert.strictEqual(publishAttempts, 1);
});

test('CWS Client - Calls V2 fetchStatus, async upload polling, and DEFAULT_PUBLISH', async () => {
  let pollCount = 0;
  const requests = [];

  const mockFetch = async (url, init) => {
    requests.push({ url, method: init.method, headers: init.headers, body: init.body });

    if (url.endsWith(':fetchStatus')) {
      pollCount++;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            itemId: ITEM_ID,
            publishedItemRevisionStatus: {
              state: 'PUBLISHED',
              distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.1' }],
            },
            lastAsyncUploadState: pollCount >= 2 ? 'SUCCEEDED' : 'IN_PROGRESS',
          }),
      };
    }

    if (url.endsWith(':upload')) {
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            itemId: ITEM_ID,
            crxVersion: '1.0.2',
            uploadState: 'IN_PROGRESS',
          }),
      };
    }

    if (url.endsWith(':publish')) {
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            name: `publishers/${PUB_ID}/items/${ITEM_ID}`,
            itemId: ITEM_ID,
            state: 'PENDING_REVIEW',
          }),
      };
    }

    throw new Error(`Unexpected URL ${url}`);
  };

  const status = await fetchStatus({
    accessToken: 'tok-abc',
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    fetchImpl: mockFetch,
  });
  assert.strictEqual(status.publishedItemRevisionStatus.state, 'PUBLISHED');

  const upload = await uploadPackage({
    accessToken: 'tok-abc',
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    zipBuffer: Buffer.from('PKTESTZIP'),
    fetchImpl: mockFetch,
    pollIntervalMs: 1,
    maxPollAttempts: 3,
    statusRetryDelayMs: 1,
  });
  assert.strictEqual(upload.uploadState, 'SUCCEEDED');

  const publish = await publishPackage({
    accessToken: 'tok-abc',
    publisherId: PUB_ID,
    itemId: ITEM_ID,
    fetchImpl: mockFetch,
  });
  assert.strictEqual(publish.state, 'PENDING_REVIEW');

  const publishReq = requests.find((r) => r.url.endsWith(':publish'));
  assert.deepStrictEqual(JSON.parse(publishReq.body), { publishType: 'DEFAULT_PUBLISH' });
});
