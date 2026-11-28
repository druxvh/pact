import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  // WxtVitest wires up the `@/` alias, WXT auto-imports and an in-memory `browser` for extension code.
  plugins: [WxtVitest()],
  test: {
    // A DOM is required: zustand's `persist` defaults to `window.localStorage`, and it silently
    // disables persistence (no `store.persist` API at all) when there is no window.
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    clearMocks: true,
    setupFiles: ['./src/test/setup.ts'],
    // A few suites are CPU-heavy (seeded long-run simulations, PDF rendering, unbiasedness checks). They finish in a second or two on an
    // idle machine, but the default 5 s made them fail (not hang) whenever a laptop was busy with a build or another run. Generous, not infinite.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The suite must never talk to a real backend. A developer's .env.local (gitignored, so a fresh clone or CI never has one) configured
    // the Supabase client inside unit tests, and 16 live requests went to the hosted project on every `bun run check`. Blank values make
    // pact run as the guest-only app it is without them; tests that need a backend mock the client or `fetch` themselves.
    env: { WXT_SUPABASE_URL: '', WXT_SUPABASE_PUBLISHABLE_KEY: '', WXT_EMAIL_SIGN_IN: '', WXT_ANALYTICS_DEV: '' },
  },
});
