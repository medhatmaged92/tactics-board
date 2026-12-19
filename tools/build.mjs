// node tools/build.mjs goals/<goal>.json  ->  dist/<id>/index.html (one self-contained page)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RANGES = {
  arabic: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};
export function build(goalFile, styleOverride) {
  const goal = JSON.parse(fs.readFileSync(goalFile, 'utf8'));
  if (styleOverride) goal.style = styleOverride;
  let css = '';
  for (const sub of ['arabic', 'latin']) for (const w of [400, 700, 800, 900]) {
    const b64 = fs.readFileSync(path.join(root, 'fonts', `cairo-${sub}-${w}-normal.woff2`)).toString('base64');
    css += `@font-face{font-family:Cairo;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${RANGES[sub]}}\n`;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const json = JSON.stringify(goal).replace(/</g, '\\u003c');
  const html = fs.readFileSync(path.join(root, 'engine/page.html'), 'utf8')
    .replace('/*TITLE*/', () => esc(goal.page.title))
    .replace('/*FONTS*/', () => css)
    .replace('/*BOARD*/', () => fs.readFileSync(path.join(root, 'engine/board.js'), 'utf8').replace('/*CINEMA*/', () => fs.readFileSync(path.join(root, 'engine/cinema.js'), 'utf8')))
    .replace('/*GOAL*/', () => json);
  const out = path.join(root, 'dist', goal.id);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), html);
  return { goal, out, page: path.join(out, 'index.html') };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const f of process.argv.slice(2)) console.log(build(f).page);
}
