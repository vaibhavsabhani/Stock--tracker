import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  parseChromeVersion,
  compareChromeVersions,
  incrementVersion,
  extractRemoteVersions,
  calculateNextReleaseVersion,
  updateWorkspaceVersions,
} from '../scripts/version-manager.js';

test('Version Manager - Parses valid Chrome versions and preserves segment count', () => {
  const v3 = parseChromeVersion('1.0.1');
  assert.deepStrictEqual(v3.parts, [1, 0, 1]);
  assert.deepStrictEqual(v3.normalized, [1, 0, 1, 0]);
  assert.strictEqual(v3.segmentCount, 3);

  const v4 = parseChromeVersion('1.0.1.7');
  assert.deepStrictEqual(v4.parts, [1, 0, 1, 7]);
  assert.strictEqual(v4.segmentCount, 4);

  assert.throws(() => parseChromeVersion('01.0.0'), /Invalid Chrome extension version/);
  assert.throws(() => parseChromeVersion('1.0.0.0.1'), /Invalid Chrome extension version/);
  assert.throws(() => parseChromeVersion('1.70000.0'), /out of range/);
  assert.throws(() => parseChromeVersion('v1.0.1'), /Invalid Chrome extension version/);
});

test('Version Manager - Compares numeric components cleanly', () => {
  assert.ok(compareChromeVersions('1.0.2', '1.0.1') > 0);
  assert.ok(compareChromeVersions('1.10.0', '1.2.9') > 0);
  assert.ok(compareChromeVersions('1.0.2', '1.0.1.99') > 0);
  assert.strictEqual(compareChromeVersions('1.2', '1.2.0.0'), 0);
  assert.ok(compareChromeVersions('1.0.0.1', '1.0.0') > 0);
});

test('Version Manager - Increments patch, minor, major and guards 4-part versions explicitly', () => {
  assert.strictEqual(incrementVersion('1.0.1', 'patch'), '1.0.2');
  assert.strictEqual(incrementVersion('1.2.9', 'minor'), '1.3.0');
  assert.strictEqual(incrementVersion('1.2.9', 'major'), '2.0.0');

  assert.throws(
    () => incrementVersion('1.0.1.5', 'patch'),
    /Unexpected 4-component version "1\.0\.1\.5"/,
  );

  assert.strictEqual(
    incrementVersion('1.0.1.5', 'patch', { allowFourPart: true }),
    '1.0.2',
  );
});

test('Version Manager - Calculates next version from highest CWS remote version even if branch is stale', () => {
  const statusPayload = {
    publishedItemRevisionStatus: {
      state: 'PUBLISHED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.3' }],
    },
    submittedItemRevisionStatus: {
      state: 'REJECTED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: '1.0.4' }],
    },
  };

  const remote = extractRemoteVersions(statusPayload);
  assert.strictEqual(remote.highestVersion, '1.0.4');

  const plan = calculateNextReleaseVersion({
    statusPayload,
    localVersion: '1.0.1', // older branch version
    releaseType: 'patch',
  });
  assert.strictEqual(plan.currentCwsVersion, '1.0.4');
  assert.strictEqual(plan.nextVersion, '1.0.5');

  const minorPlan = calculateNextReleaseVersion({
    statusPayload,
    localVersion: '1.0.1',
    releaseType: 'minor',
  });
  assert.strictEqual(minorPlan.nextVersion, '1.1.0');

  const majorPlan = calculateNextReleaseVersion({
    statusPayload,
    localVersion: '1.0.1',
    releaseType: 'major',
  });
  assert.strictEqual(majorPlan.nextVersion, '2.0.0');
  assert.strictEqual(remote.highestPublishedVersion, '1.0.3');
  assert.strictEqual(remote.highestSubmittedVersion, '1.0.4');
});

test('Version Manager - Updates manifest.json and package.json inside temporary workspace', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ist-ver-test-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'manifest.json'),
      JSON.stringify({ name: 'Test', version: '1.0.1' }, null, 2),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'test', version: '1.0.1' }, null, 2),
    );

    updateWorkspaceVersions('1.2.0', tmpDir);

    const updatedManifest = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'manifest.json'), 'utf8'),
    );
    const updatedPkg = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'package.json'), 'utf8'),
    );
    assert.strictEqual(updatedManifest.version, '1.2.0');
    assert.strictEqual(updatedPkg.version, '1.2.0');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
