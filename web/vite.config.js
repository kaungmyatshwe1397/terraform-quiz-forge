import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/terraform-quiz-forge/' : '/',
  plugins: [react(), tailwindcss()],
  server: {
    strictPort: true,
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../agent/topics.json', import.meta.url)),
      ],
    },
  },
  preview: { port: 5173, strictPort: true },
}));
