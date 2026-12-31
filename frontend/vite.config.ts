import { dirname, resolve } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

function syncPlatformEmbedAssets(): Plugin {
  return {
    name: 'sync-platform-embed-assets',
    writeBundle(_options, bundle) {
      const distDir = resolve(__dirname, 'dist');
      writeFileSync(resolve(distDir, '.gitkeep'), '');

      // 基于 Rollup 产物依赖图按入口提取真实可达资产，
      // 避免桌面/移动端手写 exclude 黑名单遗漏或误删静态依赖导致白屏。
      const syncTarget = (targetDirName: string, entryName: string, baseFiles: string[]) => {
        const targetDir = resolve(__dirname, targetDirName);
        const reachable = new Set<string>(baseFiles);
        const visited = new Set<string>();
        const queue: string[] = [];

        for (const [fileName, item] of Object.entries(bundle)) {
          if (item.type === 'chunk' && item.isEntry && item.name === entryName) {
            queue.push(fileName);
          }
        }

        while (queue.length > 0) {
          const cur = queue.shift()!;
          if (visited.has(cur)) continue;
          visited.add(cur);
          const item = bundle[cur];
          if (!item) continue;
          // 跳过仅浏览器演示模式动态懒加载的 demo-mock chunk
          if (item.type === 'chunk' && item.name === 'demo-mock') continue;
          reachable.add(cur);
          if (item.type === 'chunk') {
            for (const imp of [...item.imports, ...item.dynamicImports]) {
              if (!visited.has(imp)) queue.push(imp);
            }
            const meta = (item as { viteMetadata?: { importedCss?: Set<string>; importedAssets?: Set<string> } }).viteMetadata;
            if (meta?.importedCss) {
              for (const css of meta.importedCss) reachable.add(css);
            }
            if (meta?.importedAssets) {
              for (const asset of meta.importedAssets) reachable.add(asset);
            }
          }
        }

        rmSync(targetDir, { recursive: true, force: true });
        mkdirSync(targetDir, { recursive: true });
        writeFileSync(resolve(targetDir, '.gitkeep'), '');
        for (const rel of reachable) {
          const src = resolve(distDir, rel);
          if (!existsSync(src)) continue;
          const dst = resolve(targetDir, rel);
          mkdirSync(dirname(dst), { recursive: true });
          copyFileSync(src, dst);
        }
      };

      syncTarget('dist-desktop', 'main', ['index.html', 'logo.png']);
      syncTarget('dist-mobile', 'mobile', ['mobile.html', 'logo.png']);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vue(), tailwindcss(), syncPlatformEmbedAssets()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: ['chrome80', 'es2020'],
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        mobile: resolve(__dirname, 'mobile.html'),
      },
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/vue/') || norm.includes('/node_modules/@vue/')) {
            return 'vendor-vue';
          }
          if (norm.includes('/node_modules/qrcode/')) {
            return 'vendor-qrcode';
          }
          if (norm.endsWith('/src/shared/api/demo.js') || norm.endsWith('/src/shared/api/network-demo.js')) {
            return 'demo-mock';
          }
          if (norm.includes('/src/shared/')) {
            return 'shared-ui';
          }
        },
      },
    },
  },
});
