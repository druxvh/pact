import path from 'node:path';
import type { NextConfig } from 'next';

// The site runs pact's own code (wallpapers, search-bar effects, the answer engine) straight from ../src, so the bundler's root is the repository.
const repo = path.join(import.meta.dirname, '..');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: repo },
  outputFileTracingRoot: repo,
  // The extension's modules are written for Vite: this is the one Vite global they read (a dev-only debugging hook, off here).
  compiler: { define: { 'import.meta.env.DEV': 'false' } },
};

export default config;
