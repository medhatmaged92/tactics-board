// node tools/render.mjs goals/<goal>.json [--only=landscape|vertical] [--fps=30] [--stills=1.5,9,14]
// Builds the page, then films it frame by frame into dist/<id>/<id>-16x9.mp4 and -9x16.mp4 (needs Chrome and ffmpeg).
import fs from 'fs';
import { spawn } from 'child_process';
import puppeteer from 'puppeteer-core';
import { build } from './build.mjs';
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const files = args.filter(a => !a.startsWith('--'));
const fps = +(opt.fps || 30);
const modes = opt.only ? [opt.only] : ['landscape', 'vertical'];
const chrome = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => fs.existsSync(p));
if (!chrome) { console.error('Chrome not found: set CHROME_PATH'); process.exit(1); }
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'], headless: true });
for (const file of files) {
  const { goal, out, page: pagePath } = build(file, opt.style);
  const page = await browser.newPage();
  await page.goto('file://' + pagePath.replace(/\\/g, '/'));
  await page.waitForFunction('window.__ready === true');
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  const grab = t => page.evaluate(t => { Board.renderAt(t); return document.getElementById('cv').toDataURL('image/jpeg', 0.93).split(',')[1]; }, t);
  for (const m of modes) {
    await page.evaluate(m => Board.setMode(m), m);
    const tag = (m === 'vertical' ? '9x16' : '16x9') + (goal.style === 'cinema' ? '-cinema' : '');
    if (opt.stills) {
      for (const t of opt.stills.split(',').map(Number)) fs.writeFileSync(`${out}/still-${tag}-${t}.jpg`, Buffer.from(await grab(t), 'base64'));
      continue;
    }
    const target = `${out}/${goal.id}-${tag}.mp4`;
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', target], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n = Math.round(goal.duration * fps);
    for (let i = 0; i <= n; i++) {
      const buf = Buffer.from(await grab(i / fps), 'base64');
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r));
    console.log(target);
  }
  await page.close();
}
await browser.close();
