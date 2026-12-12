import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

export const RUNTIME_ENTRIES = ['manifest.json', 'icons', 'src'];

export const POSITIVE_ALLOWLIST_PATTERN = /^(?:manifest\.json|(?:icons|src)\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]*)$/;

export const FORBIDDEN_ARCHIVE_PATTERNS = [
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.github(\/|$)/i,
  /(^|\/)\.env(\.|$)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.jks$/i,
  /(^|\/).*credential.*$/i,
  /(^|\/).*secret.*$/i,
  /(^|\/).*service[-_]?account.*$/i,
  /(^|\/)auth[-_.]?token.*$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)id_rsa/i,
  /(^|\/)id_ed25519/i,
  /(^|\/)\.[^/]+$/i,
  /^node_modules(\/|$)/i,
  /^tests(\/|$)/i,
  /^scripts(\/|$)/i,
  /^docs(\/|$)/i,
  /^dist(\/|$)/i,
  /\.zip$/i,
  /\.crx$/i,
  /\.xpi$/i,
  /\.map$/i,
  /\.test\.js$/i,
  /^package(-lock)?\.json$/i,
  /\.md$/i,
];

function assertSafeRelativePath(entry) {
  if (typeof entry !== 'string' || !entry) {
    throw new Error('Packaging security validation failed: empty archive entry path.');
  }
  if (entry.includes('\0') || entry.includes('\\') || entry.startsWith('/')) {
    throw new Error(`Packaging security validation failed: unsafe archive path "${entry}".`);
  }
  const segments = entry.replace(/\/$/, '').split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new Error(`Packaging security validation failed: path traversal in archive entry "${entry}".`);
  }
}

export function isAllowedArchivePath(entry) {
  assertSafeRelativePath(entry);
  if (FORBIDDEN_ARCHIVE_PATTERNS.some((re) => re.test(entry))) {
    return false;
  }
  return POSITIVE_ALLOWLIST_PATTERN.test(entry);
}

/**
 * Recursively inspects runtime paths before zipping, rejecting symbolic links,
 * path anomalies, and disallowed files even inside runtime directories.
 */
export function validateRuntimeTree(projectRoot = rootDir) {
  const manifestPath = path.join(projectRoot, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('Required runtime path "manifest.json" is missing.');
  }
  if (fs.lstatSync(manifestPath).isSymbolicLink()) {
    throw new Error('Packaging security validation failed: symbolic link detected at "manifest.json".');
  }

  for (const dirEntry of ['icons', 'src']) {
    const startDir = path.join(projectRoot, dirEntry);
    if (!fs.existsSync(startDir)) {
      throw new Error(`Required runtime path "${dirEntry}" is missing.`);
    }

    const walk = (absPath, relPath) => {
      const stat = fs.lstatSync(absPath);
      if (stat.isSymbolicLink()) {
        throw new Error(
          `Packaging security validation failed: symbolic link detected at "${relPath}".`,
        );
      }
      if (stat.isDirectory()) {
        for (const child of fs.readdirSync(absPath)) {
          walk(path.join(absPath, child), `${relPath}/${child}`);
        }
        return;
      }
      if (!stat.isFile()) {
        throw new Error(
          `Packaging security validation failed: unsupported filesystem entry "${relPath}".`,
        );
      }
      if (!isAllowedArchivePath(relPath)) {
        throw new Error(
          `Packaging security validation failed: forbidden or non-allowlisted file "${relPath}" in runtime tree.`,
        );
      }
    };

    walk(startDir, dirEntry);
  }
}

export function validateArchivedEntries(entries) {
  if (!Array.isArray(entries) || !entries.includes('manifest.json')) {
    throw new Error('Packaged ZIP does not contain manifest.json at archive root.');
  }

  for (const entry of entries) {
    assertSafeRelativePath(entry);
    if (FORBIDDEN_ARCHIVE_PATTERNS.some((re) => re.test(entry))) {
      throw new Error(
        `Packaging security validation failed: forbidden file "${entry}" found in ZIP.`,
      );
    }
    if (!POSITIVE_ALLOWLIST_PATTERN.test(entry)) {
      throw new Error(
        `Packaging security validation failed: entry "${entry}" is outside positive allowlist (manifest.json, icons/, src/).`,
      );
    }
  }
}

export function collectManifestAssetPaths(manifest) {
  return [
    manifest?.action?.default_popup,
    manifest?.background?.service_worker,
    ...Object.values(manifest?.icons || {}),
    ...Object.values(manifest?.action?.default_icon || {}),
    ...(manifest?.content_scripts || []).flatMap((cs) => cs.js || []),
  ].filter(Boolean);
}

/**
 * Verifies an existing ZIP archive: path allowlist, manifest MV3 & version,
 * all manifest-referenced assets inside the archive, and SHA-256 digest.
 */
export function verifyExtensionZip(zipPath, { expectedVersion = '', expectedSha256 = '' } = {}) {
  const resolvedZipPath = path.resolve(zipPath);
  if (!fs.existsSync(resolvedZipPath)) {
    throw new Error(`Extension ZIP not found at "${resolvedZipPath}".`);
  }

  const rawEntries = execFileSync('unzip', ['-Z1', resolvedZipPath], {
    encoding: 'utf8',
  });
  const archivedFiles = rawEntries
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  validateArchivedEntries(archivedFiles);

  const zippedManifestRaw = execFileSync('unzip', ['-p', resolvedZipPath, 'manifest.json'], {
    encoding: 'utf8',
  });
  const zippedManifest = JSON.parse(zippedManifestRaw);
  if (zippedManifest.manifest_version !== 3) {
    throw new Error(
      `Packaged manifest.json has unsupported manifest_version "${zippedManifest.manifest_version}".`,
    );
  }
  const zippedVersion = String(zippedManifest.version || '').trim();
  if (!zippedVersion) {
    throw new Error('Packaged manifest.json is missing a valid "version" field.');
  }
  if (expectedVersion && zippedVersion !== expectedVersion) {
    throw new Error(
      `Packaged manifest.json version (${zippedVersion}) does not match expected version (${expectedVersion}).`,
    );
  }

  const entrySet = new Set(archivedFiles);
  for (const relAsset of collectManifestAssetPaths(zippedManifest)) {
    if (!entrySet.has(relAsset)) {
      throw new Error(
        `Packaged ZIP is missing manifest-referenced asset "${relAsset}".`,
      );
    }
  }

  const zipBytes = fs.readFileSync(resolvedZipPath);
  const sha256 = crypto.createHash('sha256').update(zipBytes).digest('hex');
  if (expectedSha256 && sha256 !== expectedSha256) {
    throw new Error(
      `Packaged ZIP SHA-256 checksum mismatch: expected ${expectedSha256}, got ${sha256}.`,
    );
  }

  return {
    version: zippedVersion,
    zipName: path.basename(resolvedZipPath),
    zipPath: resolvedZipPath,
    sizeBytes: zipBytes.length,
    sha256,
    fileCount: archivedFiles.length,
    entries: archivedFiles,
  };
}

export function buildExtensionZip({
  projectRoot = rootDir,
  outDir = path.join(projectRoot, 'dist'),
  cleanPrevious = true,
} = {}) {
  const manifestPath = path.join(projectRoot, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = String(manifest.version || '').trim();
  if (!version) {
    throw new Error('manifest.json is missing a valid "version" field.');
  }

  validateRuntimeTree(projectRoot);

  fs.mkdirSync(outDir, { recursive: true });
  if (cleanPrevious) {
    for (const f of fs.readdirSync(outDir)) {
      if (f.endsWith('.zip')) {
        fs.unlinkSync(path.join(outDir, f));
      }
    }
  }

  const zipName = `indian-stock-tracker-v${version}.zip`;
  const zipPath = path.join(outDir, zipName);
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  execFileSync(
    'zip',
    ['-r', '-X', '-q', zipPath, ...RUNTIME_ENTRIES, '-x', '*.DS_Store'],
    { cwd: projectRoot, stdio: 'inherit' },
  );

  return verifyExtensionZip(zipPath, { expectedVersion: version });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const result = buildExtensionZip();
  console.log(
    `Built clean package: ${result.zipName} (${result.fileCount} entries, ${result.sizeBytes} bytes, sha256=${result.sha256.slice(0, 12)}...)`,
  );

  if (process.env.GITHUB_OUTPUT) {
    const outputs = [
      `version=${result.version}`,
      `zip_name=${result.zipName}`,
      `zip_path=${result.zipPath}`,
      `size_bytes=${result.sizeBytes}`,
      `zip_sha256=${result.sha256}`,
    ].join('\n');
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${outputs}\n`);
  }
}
