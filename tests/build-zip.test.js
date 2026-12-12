import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  buildExtensionZip,
  validateArchivedEntries,
  validateRuntimeTree,
  verifyExtensionZip,
} from '../scripts/build-zip.js';

function createTempExtensionDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ist-zip-src-'));
  fs.mkdirSync(path.join(dir, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'popup'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'background'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'content'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify(
      {
        manifest_version: 3,
        name: 'Test Stock Extension',
        version: '1.0.1',
        icons: { '16': 'icons/icon-16.png' },
        action: { default_popup: 'src/popup/popup.html' },
        background: { service_worker: 'src/background/service-worker.js' },
        content_scripts: [{ matches: ['https://*/*'], js: ['src/content/floating-widget.js'] }],
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(path.join(dir, 'icons', 'icon-16.png'), 'png');
  fs.writeFileSync(path.join(dir, 'src', 'popup', 'popup.html'), '<html></html>');
  fs.writeFileSync(path.join(dir, 'src', 'background', 'service-worker.js'), '// sw');
  fs.writeFileSync(path.join(dir, 'src', 'content', 'floating-widget.js'), '// cw');
  return dir;
}

test('Build ZIP - Rejects missing manifest, traversal paths, and forbidden/non-allowlisted entries', () => {
  assert.throws(
    () => validateArchivedEntries(['icons/icon-16.png', 'src/popup/popup.html']),
    /does not contain manifest\.json/,
  );

  const badEntries = [
    '.git/config',
    '.github/workflows/release.yml',
    '.env',
    '.env.production',
    'src/.env.local',
    'private-key.pem',
    'src/service-account-credentials.json',
    'icons/secret.key',
    'tests/cache.test.js',
    'scripts/cws-client.js',
    'docs/DEPLOYMENT.md',
    'README.md',
    'package.json',
    'dist/indian-stock-tracker-v1.0.1.zip',
    'extra/unknown-dir/file.js',
    '../escape.js',
    'src\\windows-sep.js',
  ];

  for (const bad of badEntries) {
    assert.throws(
      () => validateArchivedEntries(['manifest.json', bad]),
      /Packaging security validation failed/,
      `Expected forbidden or unsafe entry "${bad}" to be rejected`,
    );
  }

  assert.doesNotThrow(() =>
    validateArchivedEntries([
      'manifest.json',
      'icons/',
      'icons/icon-16.png',
      'src/',
      'src/popup/popup.html',
      'src/background/service-worker.js',
    ]),
  );
});

test('Build ZIP - Rejects symbolic links and sensitive files accidentally placed in runtime tree', () => {
  const dir = createTempExtensionDir();
  try {
    validateRuntimeTree(dir);

    const secretInSrc = path.join(dir, 'src', '.env');
    fs.writeFileSync(secretInSrc, 'SECRET=123');
    assert.throws(
      () => validateRuntimeTree(dir),
      /forbidden or non-allowlisted file "src\/\.env"/,
    );
    fs.unlinkSync(secretInSrc);

    const targetFile = path.join(os.tmpdir(), `ist-sym-target-${Date.now()}.txt`);
    fs.writeFileSync(targetFile, 'leak');
    const symlinkPath = path.join(dir, 'src', 'leak.js');
    fs.symlinkSync(targetFile, symlinkPath);
    try {
      assert.throws(
        () => buildExtensionZip({ projectRoot: dir }),
        /symbolic link detected at "src\/leak\.js"/,
      );
    } finally {
      fs.unlinkSync(symlinkPath);
      fs.unlinkSync(targetFile);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Build ZIP - Packages strictly runtime files into verified archive and validates integrity', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ist-zip-test-'));
  try {
    const result = buildExtensionZip({ outDir });
    assert.ok(result.zipName.startsWith('indian-stock-tracker-v'));
    assert.ok(result.zipName.endsWith('.zip'));
    assert.ok(fs.existsSync(result.zipPath));
    assert.ok(result.sizeBytes > 0);
    assert.match(result.sha256, /^[0-9a-f]{64}$/);
    assert.ok(result.entries.includes('manifest.json'));
    assert.ok(result.entries.some((e) => e.startsWith('icons/')));
    assert.ok(result.entries.some((e) => e.startsWith('src/')));

    const zippedManifestRaw = execFileSync(
      'unzip',
      ['-p', result.zipPath, 'manifest.json'],
      { encoding: 'utf8' },
    );
    const zippedManifest = JSON.parse(zippedManifestRaw);
    assert.strictEqual(zippedManifest.version, result.version);

    assert.throws(
      () =>
        verifyExtensionZip(result.zipPath, {
          expectedVersion: result.version,
          expectedSha256: '0'.repeat(64),
        }),
      /checksum mismatch/,
    );
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
