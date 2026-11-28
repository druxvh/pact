import { describe, expect, it } from 'vitest';

// A developer's .env.local (gitignored) used to configure the real Supabase client inside unit tests, so `bun run check` sent live requests to the
// hosted project. vitest.config.ts blanks the backend settings; this keeps it that way.
describe('the unit-test environment', () => {
  it('has no backend configured, whatever the developer has in .env.local', async () => {
    expect(import.meta.env.WXT_SUPABASE_URL ?? '').toBe('');
    expect(import.meta.env.WXT_SUPABASE_PUBLISHABLE_KEY ?? '').toBe('');
    const client = await import('@/lib/supabase/client');
    expect(client.isBackendConfigured).toBe(false);
    expect(client.supabase).toBeNull();
    expect(client.SUPABASE_URL).toBe('');
  });

  it('counts nothing and has no email sign-in unless a test asks for it', async () => {
    expect(import.meta.env.WXT_ANALYTICS_DEV ?? '').toBe('');
    expect((await import('@/lib/supabase/client')).EMAIL_SIGN_IN_ENABLED).toBe(false);
  });
});
