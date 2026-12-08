import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

function collectJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(fullPath);
    }
  }
  return out;
}

const manifestPath = path.join(rootDir, 'manifest.json');
const pkgPath = path.join(rootDir, 'package.json');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (manifest.manifest_version !== 3) {
  throw new Error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
}
if (manifest.version !== pkg.version) {
  throw new Error(`Version mismatch: manifest.json=${manifest.version}, package.json=${pkg.version}`);
}
if (manifest.name.length > 45) {
  throw new Error(`Chrome Web Store name exceeds 45 chars (${manifest.name.length})`);
}
if (manifest.description.length > 132) {
  throw new Error(`Chrome Web Store description exceeds 132 chars (${manifest.description.length})`);
}

const requiredFiles = [
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  ...(manifest.content_scripts || []).flatMap((cs) => cs.js || []),
  'icons/icon-open-16.png',
  'icons/icon-open-48.png',
  'icons/icon-closed-16.png',
  'icons/icon-closed-48.png',
  'icons/icon-pre-16.png',
  'icons/icon-pre-48.png',
].filter(Boolean);

for (const rel of requiredFiles) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required extension asset: ${rel}`);
  }
}

const jsFiles = [
  ...collectJsFiles(path.join(rootDir, 'src')),
  ...collectJsFiles(path.join(rootDir, 'scripts')),
  ...collectJsFiles(path.join(rootDir, 'tests')),
];

for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(
  `Verified manifest.json, package.json (v${pkg.version}), ${requiredFiles.length} assets, and syntax of ${jsFiles.length} JS files.`,
);
