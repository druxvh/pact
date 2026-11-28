import { ChartColumn } from 'lucide-react';
import { scoreFields } from '@/lib/omnibox/engine';
import type { Provider } from '@/lib/omnibox/types';
import { useNavStore } from '@/store/useNavStore';
import { selectIsAdmin, useAdminStore } from './store';

/**
 * "Admin metrics" in the search box — for the owner only. It is offered when the signed-in account is an admin (a cached yes/no, see store.ts) and only
 * when something is typed, so it never appears in an ordinary person's lists. Choosing it opens `#/admin`, which asks the database again.
 */
export function adminProvider(): Provider {
  return (q) => {
    if (!q.trim() || !selectIsAdmin(useAdminStore.getState())) return [];
    const { score, matches } = scoreFields(q, 'Admin metrics', ['usage statistics analytics dashboard users retention dau mau owner admin numbers']);
    if (score <= 0) return [];
    return [
      {
        id: 'page:admin',
        group: 'pages',
        title: 'Admin metrics',
        subtitle: 'Usage across every install — only you can see it',
        icon: ChartColumn,
        score,
        matches,
        primary: { id: 'open', label: 'Open Admin metrics', icon: ChartColumn, run: () => useNavStore.getState().go('admin') },
        frecencyKey: null,
      },
    ];
  };
}
