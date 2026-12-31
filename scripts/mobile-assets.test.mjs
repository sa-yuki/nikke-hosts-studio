// 桌面/移动端构建产物依赖完整性契约测试（Node，无第三方依赖）：
// 防止类似 v1.5.0–v1.5.3 因静态依赖（如 vendor-qrcode）被排除出 APK 导致 WebView 打开白屏。
// 运行：node --test scripts/mobile-assets.test.mjs（需先执行 npm --prefix frontend run build）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distMobileDir = path.join(rootDir, 'frontend', 'dist-mobile');
const distDesktopDir = path.join(rootDir, 'frontend', 'dist-desktop');

function listFilesRec(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRec(full, base));
    } else if (entry.name !== '.gitkeep') {
      out.push(path.relative(base, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

function collectGraph(dir, entryHtml) {
  const htmlPath = path.join(dir, entryHtml);
  assert.ok(fs.existsSync(htmlPath), `缺少入口文件 ${htmlPath}，请先执行 npm --prefix frontend run build`);

  const html = fs.readFileSync(htmlPath, 'utf8');
  const queue = [];
  for (const m of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) {
    queue.push({ rel: m[1], via: entryHtml, kind: 'html' });
  }

  const visited = new Set();
  const missing = [];

  while (queue.length > 0) {
    const { rel, via, kind } = queue.shift();
    if (/^assets\/demo-mock-.*\.js$/.test(rel)) continue;
    const full = path.join(dir, rel);
    if (!fs.existsSync(full)) {
      missing.push({ rel, via, kind });
      continue;
    }
    if (visited.has(rel)) continue;
    visited.add(rel);

    if (rel.endsWith('.js')) {
      const code = fs.readFileSync(full, 'utf8');
      const relDir = path.posix.dirname(rel);
      for (const m of code.matchAll(/(?:from|import)\s*["'](\.[^"']+)["']/g)) {
        const target = path.posix.normalize(path.posix.join(relDir, m[1]));
        queue.push({ rel: target, via: rel, kind: 'static-import' });
      }
      for (const m of code.matchAll(/["'](\.\.?\/[^"']+\.(?:js|css|png|svg|woff2|ttf|otf|webp|ico))["']/g)) {
        const target = path.posix.normalize(path.posix.join(relDir, m[1]));
        queue.push({ rel: target, via: rel, kind: 'asset-ref' });
      }
    }
  }

  return { visited: [...visited].sort(), missing };
}

test('frontend/dist-mobile 包含 mobile.html 全部可达依赖且不耦合桌面专属 chunk', () => {
  const { visited, missing } = collectGraph(distMobileDir, 'mobile.html');
  assert.deepEqual(missing, [], `dist-mobile 缺少依赖资源：${JSON.stringify(missing, null, 2)}`);
  assert.ok(visited.some((f) => /^assets\/mobile-.*\.js$/.test(f)), 'dist-mobile 应包含 mobile 入口脚本');

  const files = listFilesRec(distMobileDir);
  for (const forbidden of [
    /^index\.html$/,
    /^assets\/main-/,
    /^assets\/demo-mock-/,
    /^assets\/vendor-qrcode-/,
    /^assets\/NetworkWorkspace-/,
    /^assets\/RulesHostsWorkspace-/,
    /^assets\/DiagnosticsWorkspace-/,
    /^assets\/SettingsWorkspace-/,
    /^assets\/ScanConfigDrawer-/,
  ]) {
    const bad = files.filter((f) => forbidden.test(f));
    assert.deepEqual(bad, [], `dist-mobile 不应包含桌面/演示产物：${bad.join(', ')}`);
  }

  for (const rel of files.filter((f) => f.endsWith('.html') || f.endsWith('.js'))) {
    const content = fs.readFileSync(path.join(distMobileDir, rel), 'utf8');
    assert.equal(
      content.includes('vendor-qrcode'),
      false,
      `${rel} 不应引用桌面端专属 vendor-qrcode chunk`,
    );
  }
});

test('frontend/dist-desktop 包含 index.html 全部可达依赖且不含移动端入口', () => {
  const { visited, missing } = collectGraph(distDesktopDir, 'index.html');
  assert.deepEqual(missing, [], `dist-desktop 缺少依赖资源：${JSON.stringify(missing, null, 2)}`);
  assert.ok(visited.some((f) => /^assets\/main-.*\.js$/.test(f)), 'dist-desktop 应包含 main 入口脚本');
  assert.ok(visited.some((f) => /^assets\/vendor-qrcode-.*\.js$/.test(f)), 'dist-desktop 应包含 vendor-qrcode chunk');

  const files = listFilesRec(distDesktopDir);
  assert.equal(files.includes('mobile.html'), false, 'dist-desktop 不应包含 mobile.html');
  assert.deepEqual(
    files.filter((f) => /^assets\/demo-mock-/.test(f)),
    [],
    'dist-desktop 不应包含 demo-mock chunk',
  );
});

test('Android Gradle 与 ProGuard 配置与 dist-mobile 及 R8/16KB 契约保持一致', () => {
  const gradle = fs.readFileSync(path.join(rootDir, 'android', 'app', 'build.gradle.kts'), 'utf8');
  assert.match(gradle, /\.\.\/frontend\/dist-mobile/, 'syncFrontendAssets 应同步 frontend/dist-mobile');
  assert.match(gradle, /useLegacyPackaging\s*=\s*false/, '应显式关闭 useLegacyPackaging 以兼容 16KB 页大小设备');

  const proguard = fs.readFileSync(path.join(rootDir, 'android', 'app', 'proguard-rules.pro'), 'utf8');
  assert.match(
    proguard,
    /-keep\s+public\s+class\s+com\.sayuki\.nikkehosts\.EngineBridge/,
    'ProGuard 需保留 EngineBridge 为 public 类，防止 R8 full mode 破坏 WebView 桥调用',
  );

  const vpnService = fs.readFileSync(
    path.join(rootDir, 'android', 'app', 'src', 'main', 'java', 'com', 'sayuki', 'nikkehosts', 'AccelVpnService.kt'),
    'utf8',
  );
  assert.match(
    vpnService,
    /\.allowFamily\(\s*OsConstants\.AF_INET6\s*\)/,
    'AccelVpnService 需调用 allowFamily(OsConstants.AF_INET6) 放行 IPv6，避免 Android 注入 ::/0 unreachable 阻断 AAAA 解析与 IPv6 建连',
  );
});
