import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import './popup.css';
import { loadPopupInit } from '@/features/party/PopupCard';
import { withTimeout } from '@/features/party/popupModel';
import { CapturePopup } from './CapturePopup';

// theme-init.js has already applied the saved theme and accent. A wallpaper belongs to the new tab, not to a small popup.
delete document.documentElement.dataset.wallpaper;

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

// What VibeParty should show over the tab we are open on is a few milliseconds of work (and never longer than a few hundred): wait for
// it so the popup opens at its final size instead of growing after the first paint. If anything goes wrong — or takes more than a moment —
// it is just "no VibeParty": Quick capture, which is what the popup is for, is never held up.
const party = await withTimeout(loadPopupInit(), 1_500, { kind: 'none' as const });

ReactDOM.createRoot(root).render(
  <StrictMode>
    <CapturePopup party={party} />
  </StrictMode>,
);
