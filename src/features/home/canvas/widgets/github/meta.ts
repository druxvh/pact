import { FolderGit2 } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'github',
  label: 'GitHub',
  description: 'Anyone’s public work: latest activity, repositories, busy days.',
  category: 'info',
  icon: FolderGit2,
  keywords: 'git code repositories commits pull requests developer',
  size: { w: 14, h: 10 },
  limits: { minW: 8, minH: 6 },
  online: { hosts: ['api.github.com', 'avatars.githubusercontent.com'], sends: 'the username you enter' },
  key: { provider: 'github', required: false },
  fields: [
    { key: 'user', label: 'Username', hint: 'Yours or anyone’s', type: 'text', placeholder: 'octocat', max: 60, default: '' },
    {
      key: 'first',
      label: 'Show first',
      type: 'select',
      options: [
        { value: 'activity', label: 'Activity' },
        { value: 'repos', label: 'Repos' },
      ],
      default: 'activity',
    },
  ],
};
