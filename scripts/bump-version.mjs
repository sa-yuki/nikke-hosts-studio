#!/usr/bin/env node
/**
 * 统一同步项目版本号（桌面 Wails / Go 核心 / Android APK）。
 *
 * 用法：
 *   node scripts/bump-version.mjs <version> [--code <androidVersionCode>]
 *   node scripts/bump-version.mjs --check
 *
 * 示例：
 *   node scripts/bump-version.mjs 1.5.0          # 同步 3 处版本号，versionCode 自动 +1
 *   node scripts/bump-version.mjs v1.5.0 --code 11
 *   node scripts/bump-version.mjs --check        # 仅校验三处版本号是否一致
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const GO_VERSION_RE = /(const\s+Version\s*=\s*")([^"]+)(")/;
const WAILS_VERSION_RE = /("productVersion"\s*:\s*")([^"]+)(")/;
const GRADLE_CODE_RE = /(versionCode\s*=\s*[^\r\n]*?\?:\s*)(\d+)/;
const GRADLE_NAME_RE = /(versionName\s*=\s*[^\r\n]*?\?:\s*")([^"]+)(")/;

export const VERSION_FILES = {
  goPaths: 'internal/engine/paths.go',
  wailsConfig: 'wails.json',
  androidGradle: 'android/app/build.gradle.kts',
};

export function normalizeVersion(raw) {
  const cleaned = String(raw ?? '').trim().replace(/^v/i, '');
  if (!SEMVER_RE.test(cleaned)) {
    throw new Error(`无效版本号 "${raw}"，需符合 SemVer 格式（如 1.5.0 或 1.5.0-beta.1）`);
  }
  return cleaned;
}

export async function readVersionSnapshot(rootDir) {
  const goFile = path.join(rootDir, VERSION_FILES.goPaths);
  const wailsFile = path.join(rootDir, VERSION_FILES.wailsConfig);
  const gradleFile = path.join(rootDir, VERSION_FILES.androidGradle);

  const [goSrc, wailsSrc, gradleSrc] = await Promise.all([
    readFile(goFile, 'utf8'),
    readFile(wailsFile, 'utf8'),
    readFile(gradleFile, 'utf8'),
  ]);

  const goMatch = goSrc.match(GO_VERSION_RE);
  const wailsMatch = wailsSrc.match(WAILS_VERSION_RE);
  const gradleNameMatch = gradleSrc.match(GRADLE_NAME_RE);
  const gradleCodeMatch = gradleSrc.match(GRADLE_CODE_RE);

  if (!goMatch) throw new Error(`未在 ${VERSION_FILES.goPaths} 中找到 const Version`);
  if (!wailsMatch) throw new Error(`未在 ${VERSION_FILES.wailsConfig} 中找到 productVersion`);
  if (!gradleNameMatch) throw new Error(`未在 ${VERSION_FILES.androidGradle} 中找到 versionName`);
  if (!gradleCodeMatch) throw new Error(`未在 ${VERSION_FILES.androidGradle} 中找到 versionCode`);

  return {
    goVersion: goMatch[2],
    wailsVersion: wailsMatch[2],
    androidVersionName: gradleNameMatch[2],
    androidVersionCode: Number.parseInt(gradleCodeMatch[2], 10),
    sources: { goSrc, wailsSrc, gradleSrc },
    paths: { goFile, wailsFile, gradleFile },
  };
}

export function checkConsistency(snapshot) {
  const versions = new Set([
    snapshot.goVersion,
    snapshot.wailsVersion,
    snapshot.androidVersionName,
  ]);
  const mismatches = [];
  if (versions.size > 1) {
    mismatches.push(
      `版本号不一致：${VERSION_FILES.goPaths}=${snapshot.goVersion}, `
      + `${VERSION_FILES.wailsConfig}=${snapshot.wailsVersion}, `
      + `${VERSION_FILES.androidGradle}=${snapshot.androidVersionName}`,
    );
  }
  for (const v of versions) {
    if (!SEMVER_RE.test(v)) {
      mismatches.push(`版本号不符合 SemVer 格式：${v}`);
    }
  }
  if (!Number.isInteger(snapshot.androidVersionCode) || snapshot.androidVersionCode <= 0) {
    mismatches.push(`Android versionCode 必须为正整数，当前为：${snapshot.androidVersionCode}`);
  }
  return mismatches;
}

export async function bumpVersions(rootDir, targetVersion, explicitCode = null) {
  const nextVersion = normalizeVersion(targetVersion);
  const snap = await readVersionSnapshot(rootDir);

  let nextCode;
  if (explicitCode !== null && explicitCode !== undefined) {
    nextCode = Number.parseInt(String(explicitCode), 10);
    if (!Number.isInteger(nextCode) || nextCode <= 0) {
      throw new Error(`无效的 --code 参数 "${explicitCode}"，必须为正整数`);
    }
  } else {
    nextCode = snap.androidVersionName === nextVersion
      ? snap.androidVersionCode
      : snap.androidVersionCode + 1;
  }

  const nextGoSrc = snap.sources.goSrc.replace(GO_VERSION_RE, `$1${nextVersion}$3`);
  const nextWailsSrc = snap.sources.wailsSrc.replace(WAILS_VERSION_RE, `$1${nextVersion}$3`);
  const nextGradleSrc = snap.sources.gradleSrc
    .replace(GRADLE_CODE_RE, `$1${nextCode}`)
    .replace(GRADLE_NAME_RE, `$1${nextVersion}$3`);

  await Promise.all([
    writeFile(snap.paths.goFile, nextGoSrc, 'utf8'),
    writeFile(snap.paths.wailsFile, nextWailsSrc, 'utf8'),
    writeFile(snap.paths.gradleFile, nextGradleSrc, 'utf8'),
  ]);

  return {
    previous: {
      goVersion: snap.goVersion,
      wailsVersion: snap.wailsVersion,
      androidVersionName: snap.androidVersionName,
      androidVersionCode: snap.androidVersionCode,
    },
    current: {
      version: nextVersion,
      androidVersionCode: nextCode,
    },
  };
}

function parseArgs(argv) {
  let checkOnly = false;
  let version = null;
  let code = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--code') {
      code = argv[i + 1];
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      console.log('用法: node scripts/bump-version.mjs <version> [--code <int>] | --check');
      process.exit(0);
    } else if (!arg.startsWith('-') && version === null) {
      version = arg;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return { checkOnly, version, code };
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { checkOnly, version, code } = parseArgs(process.argv.slice(2));

  if (checkOnly) {
    const snap = await readVersionSnapshot(rootDir);
    const errs = checkConsistency(snap);
    if (errs.length > 0) {
      for (const err of errs) console.error(`✗ ${err}`);
      process.exit(1);
    }
    console.log(`✓ 版本号一致：v${snap.goVersion} (Android versionCode=${snap.androidVersionCode})`);
    process.exit(0);
  }

  if (!version) {
    console.error('缺少目标版本号。示例：node scripts/bump-version.mjs 1.5.0');
    process.exit(1);
  }

  const res = await bumpVersions(rootDir, version, code);
  console.log(
    `✓ 已同步版本号：v${res.previous.goVersion} -> v${res.current.version} `
    + `(Android versionCode: ${res.previous.androidVersionCode} -> ${res.current.androidVersionCode})`,
  );
}
