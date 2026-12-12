import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  DEFAULT_ALLOWED_BRANCHES,
  ensureGhReady,
  inspectLocalGitContext,
  parseAllowedBranches,
  parseLsRemoteSha,
} from './git-context.js';
import { RELEASE_TYPES } from './version-manager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

function runNpmScript(scriptName) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, ['run', scriptName], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

function defaultExec(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runCheck() {
  console.log('Running local release readiness check (validation + offline tests + ZIP build)...');
  runNpmScript('check');
  runNpmScript('test:offline');
  runNpmScript('build:zip');
  console.log('Release check passed cleanly (no versions modified, nothing committed or published).');
}

export function resolveStatusBranch({
  cwd = rootDir,
  execImpl = defaultExec,
  allowedBranches = parseAllowedBranches(process.env.CWS_ALLOWED_BRANCHES),
} = {}) {
  let branch = '';
  try {
    branch = execImpl('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], cwd).trim();
  } catch {
    throw new Error(
      'Detached HEAD detected. Switch to an authorized branch (e.g. "main" or "feature/cicd") or trigger cws-status.yml directly in the GitHub Actions website.',
    );
  }

  if (!allowedBranches.includes(branch)) {
    throw new Error(
      `Branch "${branch}" is not authorized for Google Cloud WIF status checks (${allowedBranches.join(', ')}). Switch to an authorized branch or run Chrome Web Store Status in the GitHub Actions website.`,
    );
  }

  const lsRemoteOut = execImpl('git', ['ls-remote', '--heads', 'origin', branch], cwd);
  const remoteSha = parseLsRemoteSha(lsRemoteOut, branch);
  if (!remoteSha) {
    throw new Error(
      `Branch "${branch}" does not exist on remote "origin" yet. Push it manually first or trigger Chrome Web Store Status from "main" in the GitHub Actions website.`,
    );
  }

  return branch;
}

export function buildStatusDispatchArgs({ branch }) {
  return ['workflow', 'run', 'cws-status.yml', '--ref', branch];
}

function runStatus() {
  if (
    process.env.CWS_ACCESS_TOKEN &&
    process.env.CWS_PUBLISHER_ID &&
    process.env.CWS_ITEM_ID
  ) {
    execFileSync(process.execPath, [path.join(__dirname, 'cws-client.js'), 'status'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    return;
  }

  const ghCtx = ensureGhReady({ cwd: rootDir });
  const branch = resolveStatusBranch({
    cwd: rootDir,
    allowedBranches: parseAllowedBranches(
      process.env.CWS_ALLOWED_BRANCHES || DEFAULT_ALLOWED_BRANCHES.join(','),
    ),
  });
  const args = buildStatusDispatchArgs({ branch });

  console.log(
    `Dispatching read-only Chrome Web Store status check on ${ghCtx.repository} (ref: ${branch})...`,
  );
  try {
    execFileSync('gh', args, {
      cwd: rootDir,
      stdio: 'inherit',
    });
    console.log('\nStatus workflow triggered cleanly. Monitor output with:');
    console.log(`  gh run list --workflow=cws-status.yml --branch "${branch}" --limit 3`);
    console.log('  gh run watch');
  } catch (err) {
    throw new Error(
      `Failed to dispatch cws-status.yml on branch "${branch}": ${err.message}\nNote: GitHub requires ".github/workflows/cws-status.yml" to exist on your repository's default branch (main), or you can run it directly from GitHub Actions in your browser without GitHub CLI.`,
    );
  }
}

export function buildDispatchArgs({ branch, releaseType, commitSha }) {
  return [
    'workflow',
    'run',
    'release.yml',
    '--ref',
    branch,
    '-f',
    `release_type=${releaseType}`,
    '-f',
    `expected_sha=${commitSha}`,
  ];
}

function runRelease(releaseType) {
  const ctx = inspectLocalGitContext({ cwd: rootDir });
  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'),
  );

  console.log('\n=== Release Dispatch Summary ===');
  console.log(`Repository        : ${ctx.repository}`);
  console.log(`Branch            : ${ctx.branch}`);
  console.log(`Commit SHA        : ${ctx.commitSha}`);
  console.log(`Release Type      : ${releaseType}`);
  console.log(`Local Version     : ${manifest.version} (CWS version will be fetched dynamically in CI)`);
  console.log('================================\n');

  const args = buildDispatchArgs({
    branch: ctx.branch,
    releaseType,
    commitSha: ctx.commitSha,
  });

  try {
    execFileSync('gh', args, { cwd: rootDir, stdio: 'inherit' });
  } catch (err) {
    throw new Error(
      `Failed to dispatch release.yml via GitHub CLI: ${err.message}\nRemember: GitHub requires ".github/workflows/release.yml" to exist on the repository's default branch (main) before "gh workflow run --ref <branch>" can dispatch workflows on any branch.`,
    );
  }

  console.log('Dispatched Chrome Web Store release workflow:');
  console.log(`  gh ${args.join(' ')}`);
  console.log('\nMonitor progress:');
  console.log(`  gh run list --workflow=release.yml --branch "${ctx.branch}" --limit 3`);
  console.log('  gh run watch');
}

async function runCli() {
  const [subcommand] = process.argv.slice(2);
  if (subcommand === 'check') {
    runCheck();
    return;
  }
  if (subcommand === 'status') {
    runStatus();
    return;
  }
  if (RELEASE_TYPES.has(subcommand)) {
    runRelease(subcommand);
    return;
  }

  throw new Error(
    'Usage: node scripts/release.js <patch|minor|major|check|status>',
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  runCli().catch((err) => {
    console.error(`\nERROR: ${err.message}`);
    process.exit(1);
  });
}
