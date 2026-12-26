/** The page is a browser: every section is a tab, and scrolling opens the next one. The order here is the order on the page. */
export const TABS = [
  { id: 'top', label: 'New tab' },
  { id: 'ask', label: 'Ask' },
  { id: 'focus', label: 'Focus' },
  { id: 'tools', label: 'Tools' },
  { id: 'people', label: 'People' },
  { id: 'watch', label: 'Watch' },
  { id: 'style', label: 'Style' },
  { id: 'install', label: 'Install' },
] as const;

export type TabId = (typeof TABS)[number]['id'];
export const tabIndex = (id: TabId): number => TABS.findIndex((t) => t.id === id);
