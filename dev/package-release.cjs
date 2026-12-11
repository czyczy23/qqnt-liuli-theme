'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'out');
// 逐个审核发行文件名。即使以后有人提交了本机壁纸、截图或夹具，也不能自动收进 ZIP。
const approved = [
  'CONTRIBUTORS.md',
  'README.md',
  'THIRD-PARTY-NOTICES.md',
  'assets/avatar-compact.css',
  'assets/bubbles.css',
  'assets/details.css',
  'assets/input-bar.css',
  'assets/integration.css',
  'assets/layout-custom.css',
  'assets/layout.css',
  'assets/liquid-glass.css',
  'assets/lists.css',
  'assets/liuli.css',
  'assets/markdown.css',
  'assets/mcu.js',
  'assets/motion.css',
  'assets/no-dividers.css',
  'assets/palette.css',
  'assets/panel.css',
  'assets/pin-groups.css',
  'assets/pin-row-glass.css',
  'assets/qq-tokens.css',
  'assets/scroll-time.css',
  'assets/selection-glass.css',
  'assets/settings-page.css',
  'assets/typography.css',
  'diagnostics.cjs',
  'licenses/AndroidLiquidGlass-Apache-2.0.txt',
  'licenses/MaterialColorUtilities-Apache-2.0.txt',
  'load.js',
  'renderer/ark-external.js',
  'renderer/avatar-compact.js',
  'renderer/background-performance.js',
  'renderer/color-roles.js',
  'renderer/diag.js',
  'renderer/fold-row-ink.js',
  'renderer/host.js',
  'renderer/index.js',
  'renderer/latex.js',
  'renderer/layout-custom.js',
  'renderer/liquid-glass.js',
  'renderer/markdown.js',
  'renderer/motion.js',
  'renderer/name-shadow.js',
  'renderer/pin-groups.js',
  'renderer/pin-row-glass.js',
  'renderer/qq.js',
  'renderer/scroll-time.js',
  'renderer/selection-glass.js',
  'renderer/side-pane-motion.js',
  'renderer/switch-motion-guard.js',
  'renderer/video-wallpaper.js',
  'renderer/voice-layout.js',
  'resources.cjs',
  'snowlora-plugin.json',
  'standalone-profile.cjs',
  'window-state.cjs',
  'zip.cjs'
];

function git(...args) {
  return execFileSync('git', ['--no-replace-objects', ...args], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function contentsOf(directory, prefix = '') {
  const files = [];
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const name = prefix + item.name;
    if (item.isDirectory()) files.push(...contentsOf(path.join(directory, item.name), name + '/'));
    else {
      assert(item.isFile(), '非普通文件 ' + name);
      files.push(name);
    }
  }
  return files.sort();
}

function collect(commit) {
  const tree = git('ls-tree', '-rz', commit).toString().split('\0').filter(Boolean);
  const entries = new Map();
  for (const row of tree) {
    const [meta, name] = row.split('\t');
    if (!approved.includes(name)) {
      // 提交新增运行时代码时显式更新上面的清单，避免漏装依赖。
      assert(!/^(?:(?:assets|renderer)\/.*\.(?:css|c?js)|[^/]+\.(?:c?js|json)|licenses\/.*)$/.test(name),
        '请审核新增文件并更新发行清单 ' + name);
      continue;
    }
    const [mode, type, oid] = meta.split(' ');
    assert(mode === '100644' && type === 'blob', '预期 Git 普通文件 ' + name);
    entries.set(name, git('cat-file', 'blob', oid));
  }
  assert.deepEqual([...entries.keys()].sort(), approved, '提交缺少发行清单文件');
  return entries;
}

function makeArchive(entries) {
  const manifest = JSON.parse(entries.get('snowlora-plugin.json'));
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.id, 'qqnt-liuli-theme');
  assert.match(manifest.version, /^\d+\.\d+\.\d+\+snowlora\.\d+$/);
  assert(manifest.rules.length && manifest.rules.every(rule => entries.has(rule.script)), '缺少清单入口');
  assert([...entries.values()].reduce((size, file) => size + file.length, 0) <= 60 * 1024 * 1024);
  assert(entries.size <= 2000);
  // 使用目标提交自己的 ZIP writer。固定本地 DOS 日期，确保不受构建时间或时区影响。
  const writer = { exports: {} };
  vm.compileFunction(entries.get('zip.cjs').toString(), ['module', 'require'], { filename: 'zip.cjs' })(writer, require);
  const bytes = writer.exports.buildZip(approved.map(name => ({ name, data: entries.get(name) })), {
    mtime: new Date(1980, 0, 1, 0, 0, 0)
  });
  assert(bytes.length <= 20 * 1024 * 1024);
  return { name: manifest.id + '-' + manifest.version + '.zip', bytes };
}

async function verify(zip, entries, expected) {
  assert.equal(sha256(fs.readFileSync(zip)), sha256(expected), 'ZIP 与目标提交的重建结果不符');
  const actual = execFileSync('tar', ['-tf', zip], { encoding: 'utf8' }).trim().split(/\r?\n/);
  assert.deepEqual(actual, approved, 'ZIP 路径或次序不符');
  const clean = fs.mkdtempSync(path.join(out, 'verify-release-'));
  try {
    execFileSync('tar', ['-xf', zip, '-C', clean]);
    assert.deepEqual(contentsOf(clean), approved, '干净目录文件集不符');
    for (const [name, data] of entries) {
      assert.equal(sha256(fs.readFileSync(path.join(clean, name))), sha256(data), name);
    }
    const resources = await require(path.join(clean, 'resources.cjs'))(clean);
    new vm.Script(resources.source, { filename: 'theme-renderer.js' });
  } finally {
    fs.rmSync(clean, { recursive: true, force: true });
  }
}

async function main() {
  const [action, revision, candidate, ...rest] = process.argv.slice(2);
  if (!['build', 'verify'].includes(action) || !revision || rest.length || (candidate && action !== 'verify')) {
    throw new Error('用法：node dev/package-release.cjs build <commit> 或 verify <commit> [ZIP 路径]');
  }
  const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').toString().trim();
  const entries = collect(commit);
  const { name, bytes } = makeArchive(entries);
  const directory = path.join(out, 'release', commit);
  const zip = candidate ? path.resolve(candidate) : path.join(directory, name);
  fs.mkdirSync(out, { recursive: true });
  if (action === 'build') {
    fs.mkdirSync(directory, { recursive: true });
    const staging = fs.mkdtempSync(path.join(directory, '.building-'));
    try {
      const staged = path.join(staging, name);
      fs.writeFileSync(staged, bytes);
      await verify(staged, entries, bytes);
      const checksum = sha256(bytes) + '  ' + name + '\n';
      fs.writeFileSync(staged + '.sha256', checksum);
      fs.renameSync(staged, zip);
      fs.renameSync(staged + '.sha256', zip + '.sha256');
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  } else {
    await verify(zip, entries, bytes);
    assert.equal(fs.readFileSync(zip + '.sha256', 'utf8'), sha256(bytes) + '  ' + name + '\n', 'SHA-256 附件不符');
  }
  console.log(JSON.stringify({ commit, zip, files: entries.size, bytes: bytes.length, sha256: sha256(bytes) }, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
