import { collectBundle } from '@/lib/backup/collect';
import { backupFileName, serializeBundle } from '@/lib/backup/format';
import { downloadText } from '@/lib/download';
import { notify } from '@/lib/toast';

export { closeImportPreview, confirmImport, startImportFromFile, startRestoreSnapshot, useImportPreview } from '@/lib/backup/pending';
export { createSnapshot, deleteSnapshot, listSnapshots, snapshotFile, startAutoSnapshots } from '@/lib/backup/snapshots';

/** What the "Backup downloaded" toast says is not in the file. */
export function exportNote({ wallpaperSkipped, videoLeftOut }: { wallpaperSkipped: boolean; videoLeftOut: boolean }): string {
  const note = wallpaperSkipped
    ? 'Your wallpaper picture was too large to include. Chat attachments (images and video) aren’t included either.'
    : 'Chat attachments (images and video) aren’t included.';
  return videoLeftOut ? `${note} Your video wallpaper stays on this device; a video is never part of a backup.` : note;
}

/** Download everything as one file (wallpaper picture included, shrunk if it's huge; a video wallpaper is never included). */
export async function exportBackupFile(): Promise<void> {
  try {
    const { bundle, wallpaperSkipped, videoLeftOut } = await collectBundle();
    downloadText(backupFileName(bundle.exportedAt), await serializeBundle(bundle));
    notify.success('Backup downloaded', exportNote({ wallpaperSkipped, videoLeftOut }));
  } catch {
    notify.error('Couldn’t create the backup', 'Something went wrong reading your data.');
  }
}
