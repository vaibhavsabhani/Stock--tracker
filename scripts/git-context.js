import { execFileSync } from 'child_process';

export const DEFAULT_ALLOWED_BRANCHES = ['main', 'feature/cicd'];

export function parseAllowedBranches(envValue) {
  if (!envValue || !String(envValue).trim()) {
    return [...DEFAULT_ALLOWED_BRANCHES];
  }
  return String(envValue)
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean);
}

/**
 * Validates workflow_dispatch branch, commit pinning, and optional inputs cleanly
 * for both GitHub website runs (empty expected_sha) and CLI dispatches (explicit expected_sha).
 */
export function resolveWorkflowDispatchTarget({
  branch,
  actualSha,
  expectedSha = '',
  recoveryRunId = '',
  allowedBranches = DEFAULT_ALLOWED_BRANCHES,
}) {
  const cleanBranch = String(branch || '').trim();
  const cleanActualSha = String(actualSha || '').trim();
  const cleanExpectedSha = String(expectedSha || '').trim();
  const cleanRecoveryRunId = String(recoveryRunId || '').trim();

  if (!cleanBranch || !allowedBranches.includes(cleanBranch)) {
    throw new Error(
      `Branch "${cleanBranch || 'unknown'}" is not authorized for production Chrome Web Store releases. Allowed: ${allowedBranches.join(', ')}.`,
    );
  }

  if (!/^[0-9a-f]{40}$/i.test(cleanActualSha)) {
    throw new Error(`Invalid actual commit SHA "${cleanActualSha}". Expected a full 40-char Git SHA.`);
  }

  let mode = 'browser';
  if (cleanExpectedSha) {
    mode = 'cli';
    if (!/^[0-9a-f]{40}$/i.test(cleanExpectedSha)) {
      throw new Error(`Invalid expected_sha "${cleanExpectedSha}". Expected a full 40-char Git SHA.`);
    }
    if (cleanExpectedSha.toLowerCase() !== cleanActualSha.toLowerCase()) {
      throw new Error(
        `Commit SHA mismatch: expected ${cleanExpectedSha}, checked out ${cleanActualSha}.`,
      );
    }
  }

  if (cleanRecoveryRunId && !/^\d+$/.test(cleanRecoveryRunId)) {
    throw new Error(
      `Invalid recovery_run_id "${cleanRecoveryRunId}". Expected a numeric GitHub Actions workflow run ID.`,
    );
  }

  return {
    mode,
    branch: cleanBranch,
    verifiedSha: cleanActualSha,
    recoveryRunId: cleanRecoveryRunId,
  };
}

/**
 * Extracts "owner/repo" slug from SSH or HTTPS GitHub remote URLs.
 */
export function parseGitHubRepo(remoteUrl) {
  const raw = String(remoteUrl || '').trim();
  const sshMatch = /^git@github\.com:([^/]+\/[^/]+?)(?:\.git)?$/i.exec(raw);
  if (sshMatch) return sshMatch[1];

  const httpsMatch = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/i.exec(raw);
  if (httpsMatch) return httpsMatch[1];

  return null;
}

/**
 * Parses `git ls-remote --heads origin <branch>` output and returns the commit SHA.
 */
export function parseLsRemoteSha(output, branch) {
  const expectedRef = `refs/heads/${branch}`;
  for (const line of String(output || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [sha, ref] = trimmed.split(/\s+/);
    if (ref === expectedRef && /^[0-9a-f]{40}$/i.test(sha)) {
      return sha;
    }
  }
  return null;
}

/**
 * Pure validator used by both live CLI validation and unit tests.
 */
export function evaluateGitContext({
  branch,
  isDetached = false,
  statusPorcelain = '',
  localSha = '',
  remoteSha = '',
  remoteUrl = '',
  ghInstalled = true,
  ghAuthenticated = true,
  allowedBranches = DEFAULT_ALLOWED_BRANCHES,
}) {
  if (isDetached || !branch) {
    throw new Error(
      'Detached HEAD detected. Switch manually to an authorized branch (e.g. "git checkout main" or "git checkout feature/cicd") before running a release.',
    );
  }

  if (!allowedBranches.includes(branch)) {
    throw new Error(
      `Branch "${branch}" is not authorized for production Chrome Web Store releases. Authorized branches: ${allowedBranches.join(', ')}. (Configure CWS_ALLOWED_BRANCHES if additional branches should be permitted.)`,
    );
  }

  const dirtyEntries = String(statusPorcelain || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (dirtyEntries.length > 0) {
    throw new Error(
      `Uncommitted changes detected (${dirtyEntries.length} item(s)). Commit or stash your changes manually before triggering a release:\n  ${dirtyEntries.slice(0, 10).join('\n  ')}`,
    );
  }

  if (!ghInstalled) {
    throw new Error(
      'GitHub CLI ("gh") is not installed. Install GitHub CLI (https://cli.github.com/) and run "gh auth login".',
    );
  }

  if (!ghAuthenticated) {
    throw new Error(
      'GitHub CLI is not authenticated. Run "gh auth login" manually before dispatching a workflow.',
    );
  }

  if (!remoteSha) {
    throw new Error(
      `Branch "${branch}" does not exist on remote "origin". Push your branch manually first: git push -u origin ${branch}`,
    );
  }

  if (!localSha || localSha !== remoteSha) {
    throw new Error(
      `Local HEAD (${localSha || 'unknown'}) does not match remote origin/${branch} (${remoteSha}). Push unpushed commits or pull remote updates manually before releasing.`,
    );
  }

  return {
    repository: parseGitHubRepo(remoteUrl) || remoteUrl,
    branch,
    commitSha: localSha,
    remoteSha,
  };
}

function defaultExec(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * Inspects local Git repository & GitHub CLI using strictly read-only commands.
 */
export function inspectLocalGitContext({
  cwd = process.cwd(),
  execImpl = defaultExec,
  allowedBranches = parseAllowedBranches(process.env.CWS_ALLOWED_BRANCHES),
} = {}) {
  let branch = '';
  let isDetached = false;
  try {
    branch = execImpl('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], cwd).trim();
  } catch {
    isDetached = true;
  }

  const statusPorcelain = execImpl('git', ['status', '--porcelain'], cwd);
  const localSha = execImpl('git', ['rev-parse', 'HEAD'], cwd).trim();
  const remoteUrl = execImpl('git', ['remote', 'get-url', 'origin'], cwd).trim();

  let ghInstalled = true;
  let ghAuthenticated = true;
  try {
    execImpl('gh', ['--version'], cwd);
  } catch {
    ghInstalled = false;
  }

  if (ghInstalled) {
    try {
      execImpl('gh', ['auth', 'status'], cwd);
    } catch {
      ghAuthenticated = false;
    }
  } else {
    ghAuthenticated = false;
  }

  let remoteSha = null;
  if (!isDetached && branch) {
    const lsRemoteOut = execImpl(
      'git',
      ['ls-remote', '--heads', 'origin', branch],
      cwd,
    );
    remoteSha = parseLsRemoteSha(lsRemoteOut, branch);
  }

  return evaluateGitContext({
    branch,
    isDetached,
    statusPorcelain,
    localSha,
    remoteSha,
    remoteUrl,
    ghInstalled,
    ghAuthenticated,
    allowedBranches,
  });
}

/**
 * Checks whether GitHub CLI is installed & authenticated (used by status command too).
 */
export function ensureGhReady({ cwd = process.cwd(), execImpl = defaultExec } = {}) {
  try {
    execImpl('gh', ['--version'], cwd);
  } catch {
    throw new Error(
      'GitHub CLI ("gh") is not installed. Install it from https://cli.github.com/ and authenticate with "gh auth login".',
    );
  }

  try {
    execImpl('gh', ['auth', 'status'], cwd);
  } catch {
    throw new Error(
      'GitHub CLI is not authenticated. Run "gh auth login" and try again.',
    );
  }

  const remoteUrl = execImpl('git', ['remote', 'get-url', 'origin'], cwd).trim();
  return {
    repository: parseGitHubRepo(remoteUrl) || remoteUrl,
  };
}
