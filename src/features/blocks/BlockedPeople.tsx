import { UserRoundX } from 'lucide-react';
import { useEffect } from 'react';
import { Avatar, Button, Popover, PopoverTrigger } from '@/components/ui';
import { usePerson } from '@/features/activity/people';
import { Panel, SettingsRow } from '@/features/settings/ui';
import { notify } from '@/lib/toast';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { summary } from './copy';
import { useBlocksStore, useBlocksUnavailable, useRelationshipList } from './hooks';
import { explainBlocksError, type RelationshipEntry } from './types';

/** One person on the list: who they are (their profile if it can be read, else the name saved when they were added), and the way back. */
function Person({ entry }: { entry: RelationshipEntry }) {
  const person = usePerson(entry.userId);
  // A stranger's profile can't be read, so the name saved when they were added is all there is; two strangers who were both "Someone" are told apart by the start of their id.
  const saved = entry.label && entry.label !== 'Someone' ? entry.label : '';
  const name = person.known ? person.name : saved || `Someone (${entry.userId.slice(0, 4)})`;
  const blocked = entry.kind === 'block';
  const undo = async () => {
    try {
      await useBlocksStore.getState().clear(entry.userId);
    } catch (err) {
      notify.error(`Couldn’t ${blocked ? 'unblock' : 'unmute'} ${name}`, explainBlocksError(err));
    }
  };
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <Avatar name={name} src={person.known ? person.avatarUrl : undefined} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium leading-tight">{name}</p>
        <p className="text-xs text-muted-foreground">{blocked ? 'Blocked' : 'Muted'}</p>
      </div>
      <Button variant="outline" size="xs" className="min-w-[4.5rem]" onClick={() => void undo()} aria-label={`${blocked ? 'Unblock' : 'Unmute'} ${name}`}>
        {blocked ? 'Unblock' : 'Unmute'}
      </Button>
    </li>
  );
}

/**
 * The "Muted and blocked" row of the Profile section: a summary, and a panel with everyone on the list and the button to take them off.
 * Says so when the database update behind mute and block hasn't been applied, instead of showing a list that can't work.
 */
export function BlockedPeopleRow() {
  const signedIn = useAuthStore(selectSignedIn);
  const list = useRelationshipList();
  const unavailable = useBlocksUnavailable();
  const status = useBlocksStore((s) => s.status);

  useEffect(() => {
    if (signedIn) void useBlocksStore.getState().ensure();
  }, [signedIn]);

  const muted = list.filter((e) => e.kind === 'mute').length;
  const blocked = list.length - muted;
  const loading = signedIn && !unavailable && (status === 'idle' || status === 'loading') && list.length === 0;

  return (
    <SettingsRow
      label="Muted and blocked"
      description={
        unavailable
          ? 'Mute and block aren’t available on this server yet — the database update that adds them hasn’t been applied.'
          : !signedIn
            ? 'Sign in to mute or block people.'
            : loading
              ? 'Loading…'
              : status === 'error' && list.length === 0
                ? 'Couldn’t load your list. Try again in a moment.'
                : summary({ muted, blocked })
      }
    >
      <Popover>
        <PopoverTrigger render={<Button variant="outline" size="sm" disabled={!signedIn || unavailable} />}>
          <UserRoundX aria-hidden="true" /> Manage
        </PopoverTrigger>
        <Panel align="end">
          <p className="text-xs leading-snug text-muted-foreground">
            Muted people are hidden from you, quietly. Blocked people are hidden both ways and can’t send you hearts, comments or replies. Nobody is told.
          </p>
          {list.length === 0 ? (
            <p className="mt-3 rounded-md border border-dashed px-3 py-4 text-center text-[13px] text-muted-foreground">Nobody muted or blocked.</p>
          ) : (
            <ul aria-label="Muted and blocked people" className="mt-2 divide-y divide-border/70">
              {list.map((entry) => (
                <Person key={entry.userId} entry={entry} />
              ))}
            </ul>
          )}
        </Panel>
      </Popover>
    </SettingsRow>
  );
}
