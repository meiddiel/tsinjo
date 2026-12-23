import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/unitaires/**/*.test.ts'], environment: 'node', env: { TZ: 'America/Los_Angeles' } } });
