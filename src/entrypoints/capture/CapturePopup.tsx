import { MotionConfig } from 'motion/react';
import { CaptureSheet } from '@/features/capture/CaptureSheet';
import { hasStoredAccount } from '@/features/capture/store';
import { PartyPopupCard, type PopupInit } from '@/features/party/PopupCard';
import { useSettingsStore } from '@/store/useSettingsStore';

/**
 * The toolbar button / shortcut opens this. Quick capture writes into the same stores as the new tab (extension pages share
 * localStorage) and deliberately never starts a Supabase session of its own — an open pact tab uploads the result.
 *
 * Over a YouTube video there is a VibeParty section above it ("Watch together"); anywhere else, at most a one-line hint.
 * `party` is gathered before the first paint (main.tsx), so the popup opens at its final size.
 */
export function CapturePopup({ party }: { party: PopupInit }) {
  const motionPref = useSettingsStore((s) => s.motion);
  return (
    <MotionConfig reducedMotion={motionPref === 'system' ? 'user' : motionPref === 'reduced' ? 'always' : 'never'}>
      <main className="bg-background text-foreground">
        <PartyPopupCard init={party} />
        <CaptureSheet
          variant="popup"
          account={hasStoredAccount()}
          title={<h1 className="truncate text-sm font-semibold tracking-tight">Quick capture</h1>}
          onDone={() => window.close()}
        />
      </main>
    </MotionConfig>
  );
}
