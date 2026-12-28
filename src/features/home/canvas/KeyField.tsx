import { ExternalLink, KeyRound, Trash2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { Button, IconButton, Input, Spinner } from '@/components/ui';
import { CONSENT, requestDataConsent } from '@/lib/dataConsent';
import { notify } from '@/lib/toast';
import { checkKey, looksLikeKey, maskKey, PROVIDERS, type ProviderId, useApiKey, useKeysStore } from './keys';
import { retryAll } from './remote';

/** Attach, check, replace or remove the key of one service. */
export function KeyField({ provider }: { provider: ProviderId }) {
  const { label, url, hint } = PROVIDERS[provider];
  const saved = useApiKey(provider);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const key = text.trim();
    if (!looksLikeKey(provider, key)) return setProblem(`That doesn’t look like a ${label} key. Copy the whole key, without spaces.`);
    // straight from the click, before anything is awaited (Firefox only shows its question then)
    const allowed = requestDataConsent(CONSENT.widgetKey);
    setBusy(true);
    setProblem(null);
    const result = (await allowed) ? await checkKey(provider, key) : 'consent';
    setBusy(false);
    if (result === 'consent') return setProblem('Firefox needs your permission to send the key to its service.');
    if (result === 'refused')
      return setProblem(
        `${label} didn’t accept this key. ${provider === 'openweather' ? 'A new key can take up to an hour to start working.' : 'Check that it is complete and still active.'}`,
      );
    useKeysStore.getState().setKey(provider, key);
    setText('');
    retryAll();
    if (result === 'ok') notify.success(`${label} connected`);
    else notify.info(`${label} key saved`, 'It couldn’t be checked right now. The widget will try it when you’re online.');
  };

  if (saved) {
    return (
      <div className="flex items-center gap-2 rounded-md border bg-muted/40 py-1.5 pl-2.5 pr-1.5 text-[13px]">
        <KeyRound className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
        <span className="font-medium">{label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{maskKey(saved)}</span>
        <IconButton
          label={`Remove the ${label} key`}
          size="icon-xs"
          onClick={() => {
            useKeysStore.getState().removeKey(provider);
            notify.undo(`${label} key removed`, () => useKeysStore.getState().setKey(provider, saved));
          }}
        >
          <Trash2 />
        </IconButton>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium">
          {label} API key
        </label>
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline">
          Get a key
          <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </div>
      <div className="flex gap-1.5">
        <Input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={text}
          maxLength={700}
          placeholder="Paste it here"
          aria-invalid={problem !== null}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
          className="h-8 min-w-0 flex-1 font-mono text-xs"
        />
        <Button type="submit" size="sm" variant="primary" disabled={busy || !text.trim()}>
          {busy ? <Spinner /> : 'Connect'}
        </Button>
      </div>
      <p
        id={`${id}-hint`}
        role={problem ? 'alert' : undefined}
        className={problem ? 'text-xs text-destructive-text' : 'text-xs leading-snug text-muted-foreground'}
      >
        {problem ?? `${hint} It stays in this browser and is only sent to ${label}.`}
      </p>
    </form>
  );
}
