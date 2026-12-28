import { CloudOff, KeyRound, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Skeleton } from '@/components/ui';
import { type DataCategory, requestDataConsent } from '@/lib/dataConsent';
import { relativeTime } from '@/lib/format';
import { openItemSettings } from './editor';
import { useBody } from './frame';
import { PROVIDERS, type ProviderId } from './keys';
import { type Remote, type RemoteProblem, retryAll } from './remote';

const TEXT: Record<RemoteProblem, string> = {
  offline: 'You’re offline. This fills in when you’re back.',
  refused: 'The service didn’t accept the request.',
  forbidden: 'The service doesn’t give this to everyone.',
  limited: 'The service asked for a short break. Trying again soon.',
  missing: 'Nothing was found for this. Check the settings.',
  consent: 'Firefox needs your permission before this can ask the service.',
  failed: 'The service didn’t answer.',
};

/** A calm line and at most one thing to do, in the middle of the widget. */
export function WidgetNote({ children, action, icon }: { children: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  const { h } = useBody();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
      {h > 110 && icon}
      <p className="max-w-60 text-pretty text-[13px] leading-snug text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

/** Asks for the settings of this widget: "Choose a place", "Connect Todoist"… */
export function NeedsSetup({ id, children, button }: { id: string; children: ReactNode; button: string }) {
  return (
    <WidgetNote
      action={
        <Button size="sm" variant="primary" onClick={() => openItemSettings(id)}>
          {button}
        </Button>
      }
    >
      {children}
    </WidgetNote>
  );
}
export const NeedsKey = ({ id, provider }: { id: string; provider: ProviderId }) => (
  <WidgetNote
    icon={<KeyRound className="size-5 text-brand-text" aria-hidden="true" />}
    action={
      <Button size="sm" variant="primary" onClick={() => openItemSettings(id)}>
        Connect {PROVIDERS[provider].label}
      </Button>
    }
  >
    This one uses your own {PROVIDERS[provider].label} key.
  </WidgetNote>
);

/**
 * Everything a widget with data from the internet has to show besides the data: waiting, offline, refused, consent. With an older answer in hand it shows
 * that, and says how old it is once it is older than it should be.
 */
export function RemoteView<T>({
  remote,
  id,
  provider,
  consent,
  staleAfter,
  children,
}: {
  remote: Remote<T>;
  id: string;
  /** Whose key is in use: a refusal then leads to it. */
  provider?: ProviderId;
  consent?: readonly DataCategory[];
  /** ms */
  staleAfter: number;
  children: (data: T) => ReactNode;
}) {
  const { data, at, problem, loading } = remote;
  if (data !== null) {
    const old = problem && at !== null && Date.now() - at > staleAfter;
    return (
      <>
        {children(data)}
        {old && (
          <p className="mt-1 flex shrink-0 items-center gap-1 text-[11px] text-subtle-foreground">
            <CloudOff className="size-3" aria-hidden="true" />
            From {relativeTime(new Date(at).toISOString())}
          </p>
        )}
      </>
    );
  }
  if (problem === null || loading) return <Skeleton role="status" aria-label="Loading" className="min-h-0 w-full flex-1" />;
  if (problem === 'refused' && provider) {
    return (
      <NeedsSetup id={id} button="Check the key">
        {PROVIDERS[provider].label} didn’t accept your key.
      </NeedsSetup>
    );
  }
  if (problem === 'forbidden' && provider) {
    return (
      <NeedsSetup id={id} button="Settings">
        Your {PROVIDERS[provider].label} key works, but its plan doesn’t include this.
      </NeedsSetup>
    );
  }
  return (
    <WidgetNote
      icon={<CloudOff className="size-5 text-muted-foreground" aria-hidden="true" />}
      action={
        problem === 'consent' && consent ? (
          <Button size="sm" variant="primary" onClick={() => void requestDataConsent(consent).then((ok) => ok && retryAll())}>
            Allow
          </Button>
        ) : problem === 'offline' || problem === 'limited' ? null : (
          // (it reaches this widget too: asking for a refresh as well would send the request twice)
          <Button size="sm" variant="outline" onClick={retryAll}>
            <RefreshCw />
            Try again
          </Button>
        )
      }
    >
      {TEXT[problem]}
    </WidgetNote>
  );
}
