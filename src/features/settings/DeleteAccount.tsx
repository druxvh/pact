import { Download, Trash2 } from 'lucide-react';
import { type RefObject, useId, useRef, useState } from 'react';
import { Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Spinner } from '@/components/ui';
import { communityLink } from '@/features/community/notifications';
import { useCommunityStore } from '@/features/community/useCommunityStore';
import { explainDeleteError, SafetyError, type TransferCommunity } from '@/features/safety/types';
import { exportBackupFile } from '@/lib/backup';
import { useOffline } from '@/lib/offlineHooks';
import { notify } from '@/lib/toast';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useUserStore } from '@/store/useUserStore';
import { type DeleteStep, deleteAccount, matchesUsername } from './accountDeletion';
import { finishAfterDeletion, realDeleteDeps } from './accountDeletionDeps';
import { SettingsRow, SettingsSection } from './ui';

const REMOVED = [
  'Your profile and picture',
  'Your notes, hearts, comments and replies in Activity',
  'Your community memberships and the messages you sent',
  'Files you uploaded',
];

const STEP_TEXT: Record<DeleteStep, string> = {
  checking: 'Checking your communities…',
  files: 'Removing your files…',
  account: 'Deleting your account…',
  device: 'Cleaning up this device…',
};

/** Where "Open" takes you: the community, in Chat. */
async function openCommunity(c: TransferCommunity) {
  try {
    await useCommunityStore.getState().select(c.id);
    const channel = useCommunityStore.getState().channels[c.id]?.[0]?.id;
    useNavStore.getState().go('chat', channel ? communityLink(c.id, channel) : null);
  } catch {
    useNavStore.getState().go('chat');
  }
}

function DeleteDialogBody({
  onClose,
  onBusy,
  cancelRef,
}: {
  onClose: () => void;
  onBusy: (busy: boolean) => void;
  cancelRef: RefObject<HTMLButtonElement | null>;
}) {
  const username = useUserStore((s) => s.currentUser.username);
  const offline = useOffline();
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<DeleteStep | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [handOver, setHandOver] = useState<TransferCommunity[]>([]);
  const inputId = useId();
  const busy = step !== null;
  const matches = matchesUsername(typed, username);

  const run = async () => {
    if (busy || !matches || offline) return;
    setProblem(null);
    setHandOver([]);
    onBusy(true);
    try {
      const result = await deleteAccount(typed, realDeleteDeps(setStep));
      finishAfterDeletion(result.filesFailed);
    } catch (err) {
      setStep(null);
      onBusy(false);
      if (err instanceof SafetyError && err.code === 'must_transfer') setHandOver(err.communities);
      else setProblem(explainDeleteError(err));
    }
  };

  return (
    <>
      <DialogBody className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">What is deleted from our servers</p>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] leading-snug text-muted-foreground">
            {REMOVED.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-1">
          <p className="text-[13px] font-medium">What stays</p>
          <p className="text-[13px] leading-snug text-muted-foreground">
            Nothing is kept on our servers. Everything pact has stored on this device is erased too: notes, boards, chats, snapshots, settings and wallpaper.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() =>
            void exportBackupFile().then(
              () => undefined,
              () => notify.error('Couldn’t save a backup'),
            )
          }
        >
          <Download /> Export a backup first
        </Button>

        {handOver.length > 0 && (
          <div role="alert" className="space-y-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-[13px] text-warning-text">
            <p className="font-medium">Hand over admin first</p>
            <p className="leading-snug">
              You’re the admin of {handOver.length === 1 ? 'a community that still has' : 'communities that still have'} other members. Make someone else an
              admin (or remove everyone) and then come back. Nothing was deleted.
            </p>
            <ul className="space-y-1">
              {handOver.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    Hand over admin of {c.name} first
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      onClose();
                      void openCommunity(c);
                    }}
                  >
                    Open
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <Label htmlFor={inputId}>
            Type <span className="font-mono text-foreground">@{username}</span> to confirm
          </Label>
          <Input
            id={inputId}
            value={typed}
            disabled={busy}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={`@${username}`}
            className="font-mono"
            onChange={(e) => {
              setTyped(e.target.value);
              setProblem(null);
            }}
            // Enter must never confirm a deletion: only the button does
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
        </div>

        {offline && !busy && (
          <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
            Deleting your account needs a connection. Connect to the internet to continue.
          </p>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Spinner className="size-3.5" /> {step ? STEP_TEXT[step] : null}
          </p>
        )}
        {problem && (
          <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-[13px] text-destructive-text">
            {problem}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button ref={cancelRef} variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" loading={busy} disabled={!matches || offline} onClick={() => void run()}>
          <Trash2 /> Delete my account
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Settings → Your data → "Delete account": a section of its own so it can't be mistaken for "Erase everything" (which only clears this device).
 * The dialog asks for the @username, never confirms on Enter, starts with focus on Cancel, and can't be dismissed while it works.
 * Guests don't see it: they have no account.
 */
export function DeleteAccountSection() {
  const signedIn = useAuthStore(selectSignedIn);
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const [working, setWorking] = useState(false);
  const cancel = useRef<HTMLButtonElement | null>(null);
  if (!signedIn) return null;

  // while it works the dialog can't be dismissed (no Escape, no click outside, no Close button)
  const close = () => !working && setOpen(false);
  return (
    <SettingsSection id="delete-account" icon={Trash2} title="Delete account" description="Permanent. Removes your account from pact’s servers.">
      <SettingsRow
        label="Delete my account"
        description={
          offline
            ? 'Needs a connection.'
            : 'Deletes your profile, notes, messages and files from our servers and erases this device. This can’t be undone. “Erase everything” above only clears this device.'
        }
      >
        <Button
          variant="danger"
          size="sm"
          disabled={offline}
          onClick={() => {
            setSession((k) => k + 1);
            setWorking(false);
            setOpen(true);
          }}
        >
          <Trash2 /> Delete my account…
        </Button>
      </SettingsRow>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent size="sm" hideClose={working} initialFocus={() => cancel.current ?? true}>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>This is permanent. It can’t be undone.</DialogDescription>
          </DialogHeader>
          {/* remounted on each open: nothing typed or shown before survives */}
          {open && <DeleteDialogBody key={session} onClose={close} onBusy={setWorking} cancelRef={cancel} />}
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}
