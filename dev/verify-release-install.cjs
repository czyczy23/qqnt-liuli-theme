'use strict';

// 从上游 .16 发布页下载原版图形套件和主题 ZIP 到 out/package-qa/upstream-16。
// 用法：node dev/verify-release-install.cjs <commit>（先执行 package-release.cjs build）。
// 这里只验证 SnowLora 已存在时的插件首次导入/替换，不等同于首次安装 SnowLora。
// Python 标准库只读取套件内公开的 ZIP 成员；只运行核对过摘要的纯 Node 更新模块。
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const qa = path.join(root, 'out', 'package-qa');
const upstream = path.join(qa, 'upstream-16');
const id = 'qqnt-liuli-theme';
const original = '1.3.5+snowlora.16';
const suite = path.join(upstream, 'SnowLora-Liuli-Installer-2.0.0.exe');
const originalZip = path.join(upstream, id + '-' + original + '.zip');
const options = { maxBuffer: 64 * 1024 * 1024 };

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readMember(archive, name) {
  return execFileSync('python', ['-c', 'import sys,zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))', archive, name], options);
}

function inventory(folder, prefix = '') {
  const hashes = {};
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) Object.assign(hashes, inventory(file, prefix + entry.name + '/'));
    else {
      assert(entry.isFile(), file);
      hashes[prefix + entry.name] = sha256(fs.readFileSync(file));
    }
  }
  return hashes;
}

async function main() {
  const [revision, ...rest] = process.argv.slice(2);
  assert(revision && !rest.length, '用法：node dev/verify-release-install.cjs <commit>');
  const candidate = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'package-release.cjs'), 'verify', revision], { encoding: 'utf8' }));
  assert.equal(sha256(fs.readFileSync(suite)), 'c42bf23246a62ac1ef8286b884dcda92afed474ec37bf2d55f0a1b713c6cb0ae');
  assert.equal(sha256(fs.readFileSync(originalZip)), 'ea8f92a1cc50330d5f694975be5971a4bc54fb14d7f8947025b01832243ef2c1');
  const updater = readMember(suite, 'assets/snowlora-settings/updater.js');
  assert.equal(sha256(updater), '26f3e4a1f42f1d734e4be754266793d310c2d5078cf23c820baec9c8732fc6fb');
  const suiteVersion = JSON.parse(readMember(suite, 'version.json'));
  assert.equal(suiteVersion.theme, original);
  assert.equal(suiteVersion.snowlora, '0.3.0');
  const version = JSON.parse(readMember(candidate.zip, 'snowlora-plugin.json')).version;
  const clean = fs.mkdtempSync(path.join(qa, 'install-'));
  try {
    const moduleFile = path.join(clean, 'updater.cjs');
    fs.writeFileSync(moduleFile, updater);
    const { createUpdater } = require(moduleFile);
    const installed = path.join(clean, 'assets', id);
    const configFile = path.join(clean, 'snowlora.json');
    const config = JSON.parse(readMember(suite, 'snowlora.json'));
    const otherRules = config.rules.filter(rule => !rule.script.startsWith('./assets/' + id + '/'));
    fs.writeFileSync(configFile, JSON.stringify({ ...config, rules: otherRules }));
    const api = createUpdater({ root: clean, configFile, coreVersion: suiteVersion.snowlora, coreTemp: clean,
      fetchImpl() { throw new Error('离线安装测试禁止网络请求'); } });

    function reference(zip, folder) {
      const dest = path.join(clean, folder);
      fs.mkdirSync(dest);
      execFileSync('tar', ['-xf', zip, '-C', dest]);
      return inventory(dest);
    }
    const forkFiles = reference(candidate.zip, 'expected-fork');
    const originalFiles = reference(originalZip, 'expected-original');
    async function install(zip, from, to, files) {
      const preview = await api.inspectLocalZip(zip);
      assert(preview.ok, preview.error);
      assert.equal(preview.id, id);
      assert.equal(preview.installed, from);
      assert.equal(preview.version, to);
      const result = await api.installLocalPlugin(preview.token);
      assert(result.ok && result.restart, result.error);
      assert.deepEqual(inventory(installed), files);
      return result.plugins.find(plugin => plugin.id === id);
    }
    await install(candidate.zip, null, version, forkFiles);
    await install(originalZip, version, original, originalFiles);
    const disabled = await api.togglePlugin(id, false);
    assert(disabled.changed > 0);
    const updated = await install(candidate.zip, original, version, forkFiles);
    assert.equal(updated.backupVersion, original);
    assert.equal(updated.enabled, false);
    const merged = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.deepEqual(merged.rules.filter(rule => !rule.script.startsWith('./assets/' + id + '/')), otherRules);
    const owned = merged.rules.filter(rule => rule.script.startsWith('./assets/' + id + '/'));
    assert.deepEqual(owned.map(rule => rule.name).sort(), config.rules.filter(rule => rule.script.startsWith('./assets/' + id + '/')).map(rule => rule.name).sort());
    assert(owned.every(rule => !rule.enabled && rule.script === './assets/' + id + '/load.js'));
    const rolled = await api.rollbackPlugin(id);
    assert(rolled.ok && rolled.restart, rolled.error);
    assert.deepEqual(inventory(installed), originalFiles);
    console.log('离线插件安装通过（SnowLora 已存在）：首次导入、降级到 .16、从 .16 替换、规则开关保留、回滚及逐文件 SHA-256。');
    console.log(JSON.stringify(candidate, null, 2));
  } finally {
    fs.rmSync(clean, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
