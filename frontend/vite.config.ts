import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

function keepDistGitkeep() {
  return {
    name: 'keep-dist-gitkeep',
    closeBundle() {
      writeFileSync(resolve(__dirname, 'dist/.gitkeep'), '');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vue(), tailwindcss(), keepDistGitkeep()],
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
          if (norm.endsWith('/src/shared/api/demo.js') || norm.endsWith('/src/shared/api/network-demo.js')) {
            return 'demo-mock';
          }
        },
      },
    },
  },
});
