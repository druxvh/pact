/** The link-preview picture and the home-screen icon, from the page itself.   bun scripts/capture/share.ts   (needs the site running on :3020) */
import path from 'node:path';
import sharp from 'sharp';
import { Browser } from './cdp';

const APP = path.join(import.meta.dirname, '../../app');
const b = await Browser.launch();
const p = await b.page({ width: 1200, height: 630, scale: 2, dark: true, init: `localStorage.setItem('pact-site-theme','dark')` });
await p.goto('http://localhost:3020/');
await p.eval(
  `document.head.insertAdjacentHTML('beforeend', '<style>.hero-hint,.hero-cta,nextjs-portal,.strip-end,.ear-plus{display:none!important}.hero h1{font-size:132px!important}.hero-copy{width:640px!important}.hero-lead{font-size:23px!important;max-width:22em!important;margin-top:26px!important}</style>')`,
);
await Bun.sleep(4300);
const shot = await p.picture('png');
await sharp(shot).resize(1200, 630).jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(APP, 'opengraph-image.jpg'));
await b.close();
await sharp(path.join(APP, 'icon.svg'), { density: 300 }).resize(180, 180).png().toFile(path.join(APP, 'apple-icon.png'));
