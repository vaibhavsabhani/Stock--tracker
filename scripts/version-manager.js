import fs from 'fs';
import path from 'path';

export const RELEASE_TYPES = new Set(['patch', 'minor', 'major']);

/**
 * Parses a Chrome extension version string (1 to 4 integers, 0..65535, no leading zeros).
 * Preserves the exact segment count so 4-component versions are never silently truncated.
 */
export function parseChromeVersion(version) {
  const raw = String(version ?? '').trim();
  if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){0,3}$/.test(raw)) {
    throw new Error(
      `Invalid Chrome extension version "${version}". Expected 1 to 4 dot-separated integers without leading zeros.`,
    );
  }

  const rawParts = raw.split('.').map((part) => Number(part));
  if (rawParts.some((n) => !Number.isInteger(n) || n < 0 || n > 65535)) {
    throw new Error(
      `Chrome extension version segment out of range (0-65535) in "${version}".`,
    );
  }

  const normalized = [...rawParts];
  while (normalized.length < 4) normalized.push(0);

  return {
    raw,
    parts: rawParts,
    normalized,
    segmentCount: rawParts.length,
  };
}

/**
 * Numeric comparison across all 4 Chrome version components.
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareChromeVersions(a, b) {
  const pa = parseChromeVersion(a).normalized;
  const pb = parseChromeVersion(b).normalized;
  for (let i = 0; i < 4; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * Increments a version string by patch, minor, or major.
 * Refuses to silently truncate 4-component versions unless explicitly authorized.
 */
export function incrementVersion(
  baseVersion,
  releaseType,
  { allowFourPart = false } = {},
) {
  if (!RELEASE_TYPES.has(releaseType)) {
    throw new Error(
      `Unsupported release_type "${releaseType}". Must be one of: patch, minor, major.`,
    );
  }

  const parsed = parseChromeVersion(baseVersion);
  if (parsed.segmentCount === 4 && !allowFourPart) {
    throw new Error(
      `Unexpected 4-component version "${parsed.raw}" detected. Refusing to silently drop the 4th segment; align version manually or set allowFourPart=true.`,
    );
  }

  const major = parsed.parts[0] || 0;
  const minor = parsed.parts[1] || 0;
  const patch = parsed.parts[2] || 0;

  let next;
  if (releaseType === 'major') {
    next = `${major + 1}.0.0`;
  } else if (releaseType === 'minor') {
    next = `${major}.${minor + 1}.0`;
  } else {
    next = `${major}.${minor}.${patch + 1}`;
  }

  if (compareChromeVersions(next, parsed.raw) <= 0) {
    throw new Error(
      `Calculated version "${next}" is not greater than base version "${parsed.raw}".`,
    );
  }

  return next;
}

/**
 * Extracts published, submitted, and highest overall crxVersion from a CWS V2 fetchStatus payload.
 */
export function extractRemoteVersions(statusPayload = {}) {
  const publishedVersions = [];
  const submittedVersions = [];

  for (const ch of statusPayload?.publishedItemRevisionStatus?.distributionChannels || []) {
    if (ch?.crxVersion) publishedVersions.push(String(ch.crxVersion).trim());
  }
  for (const ch of statusPayload?.submittedItemRevisionStatus?.distributionChannels || []) {
    if (ch?.crxVersion) submittedVersions.push(String(ch.crxVersion).trim());
  }

  let highestPublishedVersion = null;
  for (const v of publishedVersions) {
    parseChromeVersion(v);
    if (!highestPublishedVersion || compareChromeVersions(v, highestPublishedVersion) > 0) {
      highestPublishedVersion = v;
    }
  }

  let highestSubmittedVersion = null;
  for (const v of submittedVersions) {
    parseChromeVersion(v);
    if (!highestSubmittedVersion || compareChromeVersions(v, highestSubmittedVersion) > 0) {
      highestSubmittedVersion = v;
    }
  }

  const allCandidates = [...publishedVersions, ...submittedVersions];
  if (statusPayload?.crxVersion) {
    allCandidates.push(String(statusPayload.crxVersion).trim());
  }

  let highestVersion = null;
  for (const candidate of allCandidates) {
    parseChromeVersion(candidate);
    if (!highestVersion || compareChromeVersions(candidate, highestVersion) > 0) {
      highestVersion = candidate;
    }
  }

  return {
    highestVersion,
    highestPublishedVersion,
    highestSubmittedVersion,
    publishedVersions,
    submittedVersions,
  };
}

/**
 * Computes the next Chrome Web Store release version dynamically from remote CWS state.
 * Falls back to localVersion only when Chrome Web Store reports no existing versions.
 * Always produces a version strictly greater than all known published/submitted versions.
 */
export function calculateNextReleaseVersion({
  statusPayload,
  localVersion,
  releaseType,
  allowFourPart = false,
}) {
  parseChromeVersion(localVersion);

  const remote = extractRemoteVersions(statusPayload);
  const baseVersion = remote.highestVersion || localVersion;
  const nextVersion = incrementVersion(baseVersion, releaseType, { allowFourPart });

  if (remote.highestVersion && compareChromeVersions(nextVersion, remote.highestVersion) <= 0) {
    throw new Error(
      `Calculated version "${nextVersion}" must be strictly greater than highest Chrome Web Store version "${remote.highestVersion}".`,
    );
  }

  if (compareChromeVersions(nextVersion, baseVersion) <= 0) {
    throw new Error(
      `Calculated version "${nextVersion}" must be strictly greater than base version "${baseVersion}".`,
    );
  }

  return {
    localVersion,
    currentCwsVersion: remote.highestVersion,
    highestPublishedVersion: remote.highestPublishedVersion,
    highestSubmittedVersion: remote.highestSubmittedVersion,
    publishedVersions: remote.publishedVersions,
    submittedVersions: remote.submittedVersions,
    baseVersion,
    nextVersion,
  };
}

/**
 * Updates manifest.json and package.json inside the temporary CI workspace only.
 */
export function updateWorkspaceVersions(nextVersion, rootDir) {
  parseChromeVersion(nextVersion);

  const manifestPath = path.join(rootDir, 'manifest.json');
  const pkgPath = path.join(rootDir, 'package.json');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  manifest.version = nextVersion;
  pkg.version = nextVersion;

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  return {
    manifestPath,
    pkgPath,
    version: nextVersion,
  };
}
