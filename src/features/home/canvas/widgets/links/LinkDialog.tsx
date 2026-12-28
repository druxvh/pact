import { type FormEvent, useContext, useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  GroupLabel,
  Input,
  Label,
} from '@/components/ui';
import { SiteIcon } from '@/features/home/SiteIcon';
import { HomeLinksContext } from '../../homeLinks';
import { type Found, type Link, linkUrl, MAX_TITLE } from './logic';

/** Address and name, for a new link or one being edited; the person's shortcuts are offered as a start. */
export function LinkDialog({
  open,
  editing,
  have,
  onClose,
  onSave,
}: {
  open: boolean;
  editing: Link | null;
  have: readonly Link[];
  onClose: () => void;
  onSave: (link: Found) => void;
}) {
  const tiles = useContext(HomeLinksContext)?.tiles ?? [];
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!open) return;
    setUrl(editing?.url ?? '');
    setTitle(editing?.title ?? '');
    setBad(false);
  }, [open, editing]);
  const known = new Set(have.map((l) => l.url));
  const offers = editing ? [] : tiles.filter((t) => linkUrl(t.url) && !known.has(t.url)).slice(0, 6);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const good = linkUrl(url);
    if (!good) {
      setBad(true);
      return;
    }
    onSave({ url: good, title });
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit link' : 'Add a link'}</DialogTitle>
            <DialogDescription>You can also drop a link straight onto the widget.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div>
              <Label htmlFor="cl-url">Address</Label>
              <Input
                id="cl-url"
                autoFocus
                value={url}
                placeholder="github.com"
                aria-invalid={bad || undefined}
                aria-describedby={bad ? 'cl-bad' : undefined}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setBad(false);
                }}
              />
              {bad && (
                <p id="cl-bad" className="mt-1.5 text-xs text-destructive-text">
                  Enter a web address, for example github.com
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="cl-title">Name (optional)</Label>
              <Input id="cl-title" value={title} placeholder="GitHub" maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} />
            </div>
            {offers.length > 0 && (
              <div>
                <GroupLabel>From your shortcuts</GroupLabel>
                <div className="flex flex-wrap gap-1.5">
                  {offers.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setUrl(t.url);
                        setTitle(t.title);
                        setBad(false);
                      }}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <SiteIcon url={t.url} title={t.title} size={20} />
                      <span className="truncate">{t.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editing ? 'Save' : 'Add link'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
