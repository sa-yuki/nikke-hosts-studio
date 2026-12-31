import { dirname, resolve } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

function syncDesktopEmbedAssets(): Plugin {
  return {
    name: 'sync-desktop-embed-assets',
    writeBundle(_options, bundle) {
      const distDir = resolve(__dirname, 'dist');
      const desktopDir = resolve(__dirname, 'dist-desktop');
      writeFileSync(resolve(distDir, '.gitkeep'), '');

      // 基于 Rollup 产物依赖图仅提取桌面入口（index.html）真实可达的资产，
      // 剔除 mobile.html、移动端视图 chunk 及浏览器演示专用的 demo-mock chunk。
      const reachable = new Set<string>(['index.html', 'logo.png']);
      const visited = new Set<string>();
      const queue: string[] = [];

      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && item.isEntry && item.name === 'main') {
          queue.push(fileName);
        }
      }

      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (visited.has(cur)) continue;
        visited.add(cur);
        const item = bundle[cur];
        if (!item) continue;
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

      rmSync(desktopDir, { recursive: true, force: true });
      mkdirSync(desktopDir, { recursive: true });
      writeFileSync(resolve(desktopDir, '.gitkeep'), '');
      for (const rel of reachable) {
        const src = resolve(distDir, rel);
        if (!existsSync(src)) continue;
        const dst = resolve(desktopDir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        copyFileSync(src, dst);
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vue(), tailwindcss(), syncDesktopEmbedAssets()],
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
