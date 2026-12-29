import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function generateAssets() {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  // 1. OG Image (1200x630) — Warm PostHog Parchment + Lemony Land Lemniscate ∞
  const ogHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=IBM+Plex+Mono:wght@500;700&family=Yuji+Boku&display=swap');
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: 1200px;
        height: 630px;
        background-color: #eeefe9;
        background-image:
          radial-gradient(circle, rgba(21,21,21,0.11) 1.4px, transparent 1.4px),
          radial-gradient(50% 60% at 88% 18%, rgba(255, 206, 28, 0.35), transparent 72%),
          radial-gradient(45% 55% at 12% 10%, rgba(29, 74, 255, 0.12), transparent 72%);
        background-size: 24px 24px, 100% 100%, 100% 100%;
        font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 58px 72px;
        position: relative;
        overflow: hidden;
        color: #151515;
      }
      .header {
        display: flex;
        align-items: center;
        gap: 16px;
        z-index: 2;
      }
      .hanko {
        width: 52px;
        height: 52px;
        background: #ffce1c;
        border: 3px solid #151515;
        border-radius: 12px;
        color: #151515;
        font-family: 'Yuji Boku', serif;
        font-size: 21px;
        display: flex;
        align-items: center;
        justify-content: center;
        writing-mode: vertical-rl;
        box-shadow: 0 4px 0 #151515;
        letter-spacing: -2px;
      }
      .brand-title {
        font-weight: 800;
        font-size: 38px;
        letter-spacing: -0.04em;
      }
      .brand-land {
        color: #1d4aff;
      }
      .tag-pill {
        margin-left: 12px;
        background: #fdfdf8;
        border: 1.5px solid #d0d2c7;
        color: #43463d;
        padding: 7px 16px;
        border-radius: 999px;
        font-family: 'IBM Plex Mono', monospace;
        font-weight: 700;
        font-size: 14px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .center {
        display: grid;
        grid-template-columns: 1fr auto;
        align-items: center;
        gap: 44px;
        z-index: 2;
      }
      .headline {
        font-weight: 800;
        font-size: 64px;
        line-height: 1.05;
        letter-spacing: -0.04em;
        margin-bottom: 18px;
      }
      .hl-citrus { color: #bf3b00; }
      .hl-blue { color: #1d4aff; }
      .lead {
        font-size: 23px;
        line-height: 1.45;
        color: #43463d;
        font-weight: 600;
        max-width: 680px;
      }
      .emblem-card {
        width: 280px;
        padding: 28px;
        background: #fdfdf8;
        border: 3px solid #151515;
        border-radius: 22px;
        box-shadow: 0 7px 0 #151515;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 16px;
      }
      .emblem-cap {
        font-family: 'IBM Plex Mono', monospace;
        font-size: 14px;
        font-weight: 700;
        color: #585b50;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        z-index: 2;
        border-top: 2px solid #d0d2c7;
        padding-top: 22px;
      }
      .footer-badges {
        display: flex;
        gap: 14px;
      }
      .badge {
        background: #fdfdf8;
        border: 1.5px solid #151515;
        border-radius: 10px;
        padding: 8px 16px;
        font-size: 15px;
        font-weight: 700;
        color: #151515;
        box-shadow: 0 3px 0 #151515;
      }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="hanko">檸地</div>
      <div class="brand-title">lemony <span class="brand-land">land</span></div>
      <div class="tag-pill">∞ Playful AI World Studio</div>
    </div>

    <div class="center">
      <div>
        <div class="headline">
          Create a world.<br>
          <span class="hl-citrus">Write the rules.</span><br>
          <span class="hl-blue">Bring your friends!</span>
        </div>
        <p class="lead">
          Turn a prompt into a playable 3D multiplayer room — or enter a room code and jump in straight from your browser.
        </p>
      </div>
      <div class="emblem-card">
        <svg viewBox="0 0 220 104" width="210" height="100">
          <path d="M58 20 C30 20 14 35 14 52 C14 69 30 84 58 84 C88 84 102 64 110 52 C118 40 132 20 162 20 C190 20 206 35 206 52 C206 69 190 84 162 84 C132 84 118 64 110 52 C102 40 88 20 58 20 Z" fill="none" stroke="#151515" stroke-width="14" stroke-linecap="round" />
          <path d="M110 52 C102 40 88 20 58 20 C30 20 14 35 14 52 C14 69 30 84 58 84 C88 84 102 64 110 52" fill="none" stroke="#ffce1c" stroke-width="8" stroke-linecap="round" />
          <path d="M110 52 C118 40 132 20 162 20 C190 20 206 35 206 52 C206 69 190 84 162 84 C132 84 118 64 110 52" fill="none" stroke="#1d4aff" stroke-width="8" stroke-linecap="round" />
          <circle cx="58" cy="52" r="9" fill="#ffce1c" stroke="#151515" stroke-width="2.5" />
          <circle cx="162" cy="52" r="9" fill="#f54e00" stroke="#151515" stroke-width="2.5" />
        </svg>
        <div class="emblem-cap">Lemniscate · 檸地</div>
      </div>
    </div>

    <div class="footer">
      <div class="footer-badges">
        <span class="badge">Instant Browser Play</span>
        <span class="badge">9-Agent World Studio</span>
        <span class="badge">Godot 4.7 Open Source</span>
      </div>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:18px;font-weight:700;color:#1d4aff;">lemony land ∞</div>
    </div>
  </body>
  </html>
  `;

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(ogHtml, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(__dirname, '../public/og-image.png'), type: 'png' });
  console.log('✓ Created public/og-image.png');

  // 2. Favicon (64x64)
  const favHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Yuji+Boku&display=swap');
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { width: 64px; height: 64px; background: transparent; display: flex; align-items: center; justify-content: center; }
      .stamp {
        width: 56px; height: 56px; background: #ffce1c; border: 3px solid #151515;
        border-radius: 14px; color: #151515; font-family: 'Yuji Boku', serif;
        font-size: 23px; display: flex; align-items: center; justify-content: center;
        writing-mode: vertical-rl; box-shadow: 0 3px 0 #151515; letter-spacing: -2px;
      }
    </style>
  </head>
  <body><div class="stamp">檸地</div></body>
  </html>
  `;

  await page.setViewportSize({ width: 64, height: 64 });
  await page.setContent(favHtml, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(__dirname, '../public/favicon.png'), type: 'png', omitBackground: true });
  console.log('✓ Created public/favicon.png');

  // 3. Apple Touch Icon (180x180)
  const touchHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Yuji+Boku&display=swap');
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { width: 180px; height: 180px; background: #eeefe9; display: flex; align-items: center; justify-content: center; }
      .stamp {
        width: 146px; height: 146px; background: #ffce1c; border: 7px solid #151515;
        border-radius: 34px; color: #151515; font-family: 'Yuji Boku', serif;
        font-size: 62px; display: flex; align-items: center; justify-content: center;
        writing-mode: vertical-rl; box-shadow: 0 8px 0 #151515; letter-spacing: -4px;
      }
    </style>
  </head>
  <body><div class="stamp">檸地</div></body>
  </html>
  `;

  await page.setViewportSize({ width: 180, height: 180 });
  await page.setContent(touchHtml, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(__dirname, '../public/apple-touch-icon.png'), type: 'png' });
  console.log('✓ Created public/apple-touch-icon.png');

  await browser.close();
}

generateAssets().catch((err) => {
  console.error(err);
  process.exit(1);
});
