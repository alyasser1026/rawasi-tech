import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Optimized hero background video and WebP poster exist within web performance budgets', () => {
  const videoPath = path.join(root, 'public/brand/hero-bg.mp4');
  const posterPath = path.join(root, 'public/brand/hero-video-poster.webp');

  assert.equal(fs.existsSync(videoPath), true, 'public/brand/hero-bg.mp4 must exist');
  assert.equal(fs.existsSync(posterPath), true, 'public/brand/hero-video-poster.webp must exist');

  const videoSizeMb = fs.statSync(videoPath).size / (1024 * 1024);
  const posterSizeKb = fs.statSync(posterPath).size / 1024;

  assert.ok(videoSizeMb > 0.5 && videoSizeMb < 25, `hero-bg.mp4 size should be 0.5-25 MB (got ${videoSizeMb.toFixed(2)} MB)`);
  assert.ok(posterSizeKb > 5 && posterSizeKb < 300, `hero-video-poster.webp should be 5-300 KB (got ${posterSizeKb.toFixed(1)} KB)`);
});

test('HeroVideoBackdrop provides seamless muted autoplay, reduced-motion support, and interactive HUD controls', () => {
  const src = read('components/HeroVideoBackdrop.tsx');
  assert.match(src, /\/brand\/hero-bg\.mp4/);
  assert.match(src, /\/brand\/hero-video-poster\.webp/);
  assert.match(src, /playsInline/);
  assert.match(src, /autoPlay/);
  assert.match(src, /loop/);
  assert.match(src, /prefers-reduced-motion:\s*reduce/);
  assert.match(src, /toggleMute/);
  assert.match(src, /togglePlay/);
  assert.match(src, /@media print/);
});

test('public homepage stays lightweight while the construction portal retains its video backdrop', () => {
  const phiSite = read('app/site/PhiSite.tsx');
  const websitePage = read('app/website/page.tsx');
  const siteStyles = read('app/site/site-styles.ts');

  // The homepage now delegates to its searchable sections; video is opt-in on /website.
  assert.match(phiSite, /<HomePortalSections\b/);
  assert.doesNotMatch(phiSite, /<HeroVideoBackdrop\b/);

  assert.match(websitePage, /HeroVideoBackdrop/);
  assert.match(websitePage, /tone=\{themeMode\}/);

  assert.doesNotMatch(siteStyles, /url\('\/brand\/hero-bg\.webp'\)/);
  assert.match(siteStyles, /\.pw-hero-toolbar/);
  assert.match(siteStyles, /body:has\(\.pw\)\{padding:0!important\}/);
  assert.match(siteStyles, /\.pw main#top\{padding:0!important/);
  assert.match(siteStyles, /backdrop-filter:blur\(16px\)/);
});

test('mobile welcome keeps its accessible heading and search with responsive typography and no forced video', () => {
  const phiSite = read('app/site/PhiSite.tsx');
  const welcome = read('app/site/HomePortalSections.tsx');
  const siteStyles = read('app/site/site-styles.ts');

  assert.match(phiSite, /<HomePortalSections\b/);
  assert.match(welcome, /aria-labelledby="welcome-hero-heading"/);
  assert.match(welcome, /<h1 id="welcome-hero-heading"/);
  assert.match(welcome, /type="search"/);

  assert.match(siteStyles, /\.pw-welcome-head h1\{font-size:clamp\(/);
  assert.match(siteStyles, /\.pw-header\.pw-header-glass/);

  assert.match(siteStyles, /@media\(max-width:960px\)\{[^}]*\.pw-welcome-shell\{grid-template-columns:1fr/s);
  assert.match(siteStyles, /@media\(max-width:639px\)\{[^}]*\.pw-welcome-band\{/s);
  assert.doesNotMatch(welcome, /<video\b|<HeroVideoBackdrop\b/);

  // Verify mobile dock is hidden on desktop and iOS auto-zoom prevention (16px inputs) is enforced on mobile
  assert.match(siteStyles, /\.pw-dock-pad,\.pw-mobile-dock\{display:none\}/);
  assert.match(siteStyles, /font-size:16px!important/);
  assert.doesNotMatch(siteStyles, /padding-top:84px/);
});


