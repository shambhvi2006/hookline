import { defineConfig } from 'vite';
import { devvit } from '@devvit/start/vite';

export default defineConfig({
  plugins: [
    devvit({
      client: {
        build: {
          chunkSizeWarningLimit: 2000,
          // players never need source maps; they were 11 MB of the upload
          sourcemap: false,
        },
      },
    }),
  ],
});
