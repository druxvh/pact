import { browser } from 'wxt/browser';
import { initVibeParty } from '@/features/party/vibeparty/content';
import { extensionFlag, flagTurnedOff } from '@/lib/flags/extension';

export default defineContentScript({
  // Only the main site: not studio.youtube.com, accounts.youtube.com or embeds — the panel makes no sense there,
  // and a narrower match means a narrower permission warning at install time.
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_idle',
  allFrames: false,
  async main(ctx) {
    // The owner's kill switch (lib/flags): with VibeParty switched off there is no panel and no button under the video. It is read from the copy the
    // new-tab page keeps in extension storage (this page's own localStorage is YouTube's); an open YouTube tab is closed down when the switch goes off.
    if (!(await extensionFlag('party'))) return;
    initVibeParty(ctx);
    const onChange = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (flagTurnedOff(changes, area, 'party')) ctx.notifyInvalidated();
    };
    browser.storage.onChanged.addListener(onChange);
    ctx.onInvalidated(() => browser.storage.onChanged.removeListener(onChange));
  },
});
