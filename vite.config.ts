import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { devCompile } from './scripts/dev-compile.ts';

// Tauri loads the dev server at this fixed port (src-tauri/tauri.conf.json).
// devCompile lets the checks in scripts/ compile in a plain browser.
export default defineConfig({
  plugins: [react(), devCompile()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  // The app loads its files from disk, so a large bundle costs no download.
  build: { chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'] },
});
