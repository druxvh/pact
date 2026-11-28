import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENT_NAMES } from './events';

const root = resolve(__dirname, '../../..');
const docs = readFileSync(resolve(root, 'docs/METRICS.md'), 'utf8');
const sql = readFileSync(resolve(root, 'supabase/migrations/20261122000000_metrics.sql'), 'utf8');
const pending = readFileSync(resolve(root, 'supabase/pending-setup.sql'), 'utf8');

/** `when 'install_hour' then 600` → { install_hour: 600 } */
const limits = (): Record<string, number> => {
  const body = /create or replace function private\.metrics_limit[\s\S]*?as \$\$([\s\S]*?)\$\$;/.exec(sql)?.[1] ?? '';
  return Object.fromEntries([...body.matchAll(/when '([a-z_]+)' then (\d+)/g)].map((m) => [m[1] as string, Number(m[2])]));
};
const withSpaces = (n: number) => n.toLocaleString('en').replace(/,/g, ' ');

describe('docs/METRICS.md stays true to the code', () => {
  it('mentions every event in the catalog (add an event → add its row)', () => {
    for (const name of EVENT_NAMES) expect(docs, name).toContain(`\`${name}\``);
  });

  it('gives the exact statement that makes someone the admin — the same one the migration and pending-setup.sql give', () => {
    const statement = "insert into public.app_admins (user_id)\n   select id from auth.users where email = 'you@example.com';";
    const flat = (t: string) => t.replace(/\s+/g, ' ');
    expect(flat(docs)).toContain(flat(statement));
    expect(flat(sql)).toContain(flat("insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';"));
    expect(flat(pending)).toContain(flat("insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';"));
  });

  it('quotes the limits that are really in the database', () => {
    const l = limits();
    expect(docs).toContain(`${l.install_hour} / hour, ${withSpaces(l.install_day as number)} / day`);
    expect(docs).toContain(`${withSpaces(l.user_hour as number)} / hour, ${withSpaces(l.user_day as number)} / day`);
    expect(docs).toContain(`${withSpaces(l.global_day as number)} events / day`);
    expect(docs).toContain(`${withSpaces(l.new_installs_day as number)} / day`);
    expect(docs).toContain(`${l.raw_days} days`);
    expect(docs).toContain(`${withSpaces(l.raw_rows as number)} rows`);
    expect(docs).toContain(`${l.active_days} days`);
    expect(docs).toContain(`${l.daily_keys} distinct values`);
    expect(docs).toContain(`${l.batch}`);
  });

  it('says what the privacy policy says about retention', () => {
    const policy = readFileSync(resolve(root, 'PRIVACY.md'), 'utf8');
    expect(policy).toContain(`**${limits().raw_days} days**`);
    expect(policy).toContain(`${limits().active_days} days`);
  });
});
