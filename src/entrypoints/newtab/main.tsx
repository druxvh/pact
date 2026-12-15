import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import '@/store/useThemeStore';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { startNotesSync } from '@/features/notes/sync/engine';
import { startAppearance } from '@/lib/appearance/apply';
import { installAsyncErrorGuard } from '@/lib/asyncErrors';
import { startAutoSnapshots } from '@/lib/backup';
import { startFlags } from '@/lib/flags';
import { mirrorFlagsToExtension } from '@/lib/flags/mirror';
import { installSpotlight } from '@/lib/spotlight';
import { startAuth } from '@/lib/supabase/auth';
import { startProfileSync } from '@/lib/supabase/profile';
import { useNavStore } from '@/store/useNavStore';
import App, { loadSection } from './App';

installAsyncErrorGuard();
// The page being opened is fetched while React builds the shell around it (a failure shows up where the page should be, with the retry).
loadSection(useNavStore.getState().section).catch(() => {});
installSpotlight();
void startAppearance();
startProfileSync();
startNotesSync();
void startAuth();
// The owner's remote feature switches: read once now (and at most every 10 minutes while the page is visible), on until told otherwise.
startFlags();
mirrorFlagsToExtension();
startAutoSnapshots();

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

ReactDOM.createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
