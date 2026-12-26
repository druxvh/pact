/** Runs in <head>, before anything is painted. */
export const PREFS_SCRIPT = `(()=>{const h=document.documentElement,g=(k)=>{try{return localStorage.getItem(k)}catch{return null}};
const t=g('pact-site-theme');h.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
const m=g('pact-site-motion');h.dataset.motion=m==='on'||m==='off'?m:matchMedia('(prefers-reduced-motion: reduce)').matches?'off':'on';h.dataset.js='';h.toggleAttribute('data-stage',h.dataset.motion==='on'&&!matchMedia('(max-height: 559px)').matches)})()`;
