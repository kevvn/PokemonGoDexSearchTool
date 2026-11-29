import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/e2e/**/*.e2e.js'],
    testTimeout: 15000,
  },
});
