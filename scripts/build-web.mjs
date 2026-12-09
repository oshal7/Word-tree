// Copies the static game into www/ — the folder GitHub Pages and the Android app (Capacitor) ship.
import { cpSync, rmSync, mkdirSync } from 'node:fs';

const out = new URL('../www/', import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const p of ['index.html', 'privacy.html', 'css', 'js', 'data', 'icons', 'audio', 'tv']) cpSync(new URL(`../${p}`, import.meta.url), new URL(p, out), { recursive: true });
console.log('built www/');
