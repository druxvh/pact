/** Words both views of the Now playing widget share. */
import { SOURCE_IDS, sourceLabel } from './sources';

export const VISIBILITY_LABEL = { off: 'Nobody', communities: 'my communities', everyone: 'everyone' } as const;
const NAMES = SOURCE_IDS.map(sourceLabel);
/** "Spotify, YouTube Music, … or Tidal" */
export const PLAYERS = `${NAMES.slice(0, -1).join(', ')} or ${NAMES.at(-1)}`;
