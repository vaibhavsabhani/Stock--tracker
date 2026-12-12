import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_ALLOWED_BRANCHES,
  parseAllowedBranches,
  parseGitHubRepo,
  parseLsRemoteSha,
  evaluateGitContext,
  resolveWorkflowDispatchTarget,
} from '../scripts/git-context.js';
import {
  buildDispatchArgs,
  buildStatusDispatchArgs,
  resolveStatusBranch,
} from '../scripts/release.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

const SAMPLE_SHA = '00fce6b1234567890abcdef1234567890abcdef1';
const OTHER_SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

test('Git Context - Parses GitHub repository slugs, allowed branches, and ls-remote SHAs', () => {
  assert.strictEqual(
    parseGitHubRepo('git@github.com:vaibhavsabhani/Stock--tracker.git'),
    'vaibhavsabhani/Stock--tracker',
  );
  assert.strictEqual(
    parseGitHubRepo('https://github.com/vaibhavsabhani/Stock--tracker.git'),
    'vaibhavsabhani/Stock--tracker',
  );

  assert.deepStrictEqual(parseAllowedBranches(''), DEFAULT_ALLOWED_BRANCHES);
  assert.deepStrictEqual(parseAllowedBranches('main, feature/cicd, release/next'), [
    'main',
    'feature/cicd',
    'release/next',
  ]);

  assert.strictEqual(
    parseLsRemoteSha(`${SAMPLE_SHA}\trefs/heads/feature/cicd\n`, 'feature/cicd'),
    SAMPLE_SHA,
  );
  assert.strictEqual(parseLsRemoteSha('', 'feature/cicd'), null);
});

test('Git Context - Supports browser workflow dispatch (blank expected_sha) and CLI commit pinning', () => {
  const browserDispatch = resolveWorkflowDispatchTarget({
    branch: 'feature/cicd',
    actualSha: SAMPLE_SHA,
    expectedSha: '',
  });
  assert.strictEqual(browserDispatch.mode, 'browser');
  assert.strictEqual(browserDispatch.verifiedSha, SAMPLE_SHA);
  assert.strictEqual(browserDispatch.branch, 'feature/cicd');

  const cliDispatch = resolveWorkflowDispatchTarget({
    branch: 'main',
    actualSha: SAMPLE_SHA,
    expectedSha: SAMPLE_SHA,
  });
  assert.strictEqual(cliDispatch.mode, 'cli');
  assert.strictEqual(cliDispatch.verifiedSha, SAMPLE_SHA);

  assert.throws(
    () =>
      resolveWorkflowDispatchTarget({
        branch: 'main',
        actualSha: SAMPLE_SHA,
        expectedSha: OTHER_SHA,
      }),
    /Commit SHA mismatch/,
  );

  assert.throws(
    () =>
      resolveWorkflowDispatchTarget({
        branch: 'experiment/wip',
        actualSha: SAMPLE_SHA,
        expectedSha: '',
      }),
    /not authorized/,
  );

  assert.throws(
    () =>
      resolveWorkflowDispatchTarget({
        branch: 'main',
        actualSha: SAMPLE_SHA,
        recoveryRunId: 'not-a-number',
      }),
    /Invalid recovery_run_id/,
  );
});

test('Git Context - Resolves branch-aware status ref without modifying git state', () => {
  const mockExec = (_cmd, args) => {
    if (args[0] === 'symbolic-ref') return 'feature/cicd\n';
    if (args[0] === 'ls-remote') return `${SAMPLE_SHA}\trefs/heads/feature/cicd\n`;
    throw new Error(`Unexpected git command: ${args.join(' ')}`);
  };

  const branch = resolveStatusBranch({ cwd: rootDir, execImpl: mockExec });
  assert.strictEqual(branch, 'feature/cicd');
  assert.deepStrictEqual(buildStatusDispatchArgs({ branch }), [
    'workflow',
    'run',
    'cws-status.yml',
    '--ref',
    'feature/cicd',
  ]);
});

test('Git Context - Accepts authorized clean pushed branch (main or feature/cicd)', () => {
  const ctxMain = evaluateGitContext({
    branch: 'main',
    localSha: SAMPLE_SHA,
    remoteSha: SAMPLE_SHA,
    remoteUrl: 'git@github.com:vaibhavsabhani/Stock--tracker.git',
  });
  assert.strictEqual(ctxMain.branch, 'main');
  assert.strictEqual(ctxMain.repository, 'vaibhavsabhani/Stock--tracker');

  const ctxFeature = evaluateGitContext({
    branch: 'feature/cicd',
    localSha: SAMPLE_SHA,
    remoteSha: SAMPLE_SHA,
    remoteUrl: 'git@github.com:vaibhavsabhani/Stock--tracker.git',
  });
  assert.strictEqual(ctxFeature.branch, 'feature/cicd');
  assert.deepStrictEqual(
    buildDispatchArgs({
      branch: ctxFeature.branch,
      releaseType: 'patch',
      commitSha: ctxFeature.commitSha,
    }),
    [
      'workflow',
      'run',
      'release.yml',
      '--ref',
      'feature/cicd',
      '-f',
      'release_type=patch',
      '-f',
      `expected_sha=${SAMPLE_SHA}`,
    ],
  );
});

test('Git Context - Rejects detached HEAD, dirty working tree, missing gh, unpushed commits, and unauthorized branch', () => {
  assert.throws(
    () => evaluateGitContext({ branch: '', isDetached: true }),
    /Detached HEAD detected/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'experiment/wip',
        localSha: SAMPLE_SHA,
        remoteSha: SAMPLE_SHA,
      }),
    /not authorized/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'main',
        statusPorcelain: ' M src/popup/popup.js\n',
        localSha: SAMPLE_SHA,
        remoteSha: SAMPLE_SHA,
      }),
    /Uncommitted changes detected/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'main',
        localSha: SAMPLE_SHA,
        remoteSha: SAMPLE_SHA,
        ghInstalled: false,
      }),
    /GitHub CLI \("gh"\) is not installed/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'main',
        localSha: SAMPLE_SHA,
        remoteSha: SAMPLE_SHA,
        ghAuthenticated: false,
      }),
    /not authenticated/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'feature/cicd',
        localSha: SAMPLE_SHA,
        remoteSha: null,
      }),
    /does not exist on remote/,
  );

  assert.throws(
    () =>
      evaluateGitContext({
        branch: 'feature/cicd',
        localSha: SAMPLE_SHA,
        remoteSha: OTHER_SHA,
      }),
    /does not match remote/,
  );
});

test('Release Workflow - Enforces concurrent release serialization, commit pinning, and SHA-pinned actions', () => {
  const workflowRaw = fs.readFileSync(
    path.join(rootDir, '.github', 'workflows', 'release.yml'),
    'utf8',
  );
  assert.match(workflowRaw, /group:\s*chrome-web-store-production-release/);
  assert.match(workflowRaw, /cancel-in-progress:\s*false/);
  assert.match(workflowRaw, /ref:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(workflowRaw, /ref:\s*\$\{\{\s*needs\.verify_branch_and_commit\.outputs\.verified_sha\s*\}\}/);
  assert.match(workflowRaw, /actions\/checkout@[0-9a-f]{40}/);
  assert.match(workflowRaw, /google-github-actions\/auth@[0-9a-f]{40}/);
  assert.ok(!workflowRaw.includes('override_version'), 'Arbitrary override_version input must not exist');
});
