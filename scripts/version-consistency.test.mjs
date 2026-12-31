import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises';
import os from 'node:os';

import {
  VERSION_FILES,
  bumpVersions,
  checkConsistency,
  readVersionSnapshot,
} from './bump-version.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('desktop, Go engine and Android versions remain strictly consistent', async () => {
  const snap = await readVersionSnapshot(rootDir);
  const errors = checkConsistency(snap);
  assert.deepEqual(errors, [], errors.join('\n'));

  const ref = process.env.GITHUB_REF || '';
  if (ref.startsWith('refs/tags/v')) {
    const tagVersion = ref.slice('refs/tags/v'.length);
    assert.equal(
      snap.goVersion,
      tagVersion,
      `Git tag (${ref}) 与仓库版本号 (${snap.goVersion}) 不一致，请先运行 node scripts/bump-version.mjs ${tagVersion}`,
    );
  }
});

test('bumpVersions updates all three version sources and auto-increments Android versionCode', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'nikke-version-test-'));
  try {
    for (const rel of Object.values(VERSION_FILES)) {
      const dst = path.join(tmpDir, rel);
      await mkdir(path.dirname(dst), { recursive: true });
      await copyFile(path.join(rootDir, rel), dst);
    }

    const before = await readVersionSnapshot(tmpDir);
    const res = await bumpVersions(tmpDir, 'v9.9.9');
    assert.equal(res.current.version, '9.9.9');
    assert.equal(res.current.androidVersionCode, before.androidVersionCode + 1);

    const after = await readVersionSnapshot(tmpDir);
    assert.deepEqual(checkConsistency(after), []);
    assert.equal(after.goVersion, '9.9.9');
    assert.equal(after.wailsVersion, '9.9.9');
    assert.equal(after.androidVersionName, '9.9.9');
    assert.equal(after.androidVersionCode, before.androidVersionCode + 1);

    // 重复执行同版本号保持幂等，不重复递增 versionCode
    const same = await bumpVersions(tmpDir, '9.9.9');
    assert.equal(same.current.androidVersionCode, after.androidVersionCode);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
