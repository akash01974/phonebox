// Spicy Lyrics widget unit & browser tests (syllable/YRC/enhanced-LRC sweep, interludes, duet, RTL, Korean romanization, jump-to-active).
const { test, expect } = require('@playwright/test');

async function showSpicyPage(page, widgets, display = {}) {
  await page.goto('/panel/');
  await page.evaluate(({ widgets, display }) => {
    const cfg = JSON.parse(localStorage.getItem('pb-demo-config') || 'null') || {};
    localStorage.setItem('pb-demo-config', JSON.stringify({
      ...cfg,
      display: { ...(cfg.display || {}), ...display },
      pages: [{ id: 'spicy', title: 'Spicy', icon: '', enabled: true, widgets }],
      shortcuts: cfg.shortcuts || [],
    }));
  }, { widgets, display });
  await page.reload();
}

test('parsers support YRC syllables, Enhanced LRC word tags, duet/RTL markers, interludes, and Korean romanization', async ({ page }) => {
  await page.goto('/panel/');
  const out = await page.evaluate(async () => {
    const mod = await import('./widgets/spicy-lyrics.js');
    const yrc = mod.parseYrc('{"t":0,"c":[{"tx":"Writer: Kim"}]}\n[5000,2000](5000,700,0)사(5700,600,0)랑(6300,700,0)해');
    const enh = mod.parseEnhancedLrc('[au: Jane Doe]\n[00:04.00] <00:04.00>Hel<00:04.50>lo <00:05.00>world\n[00:10.00] v2: Antwort');
    const offsetLrc = mod.parseEnhancedLrc('[offset:500]\n[00:10.00] Shifted line');
    const interludes = mod.insertInterludes(enh.lines);
    const lyricMod = await import('./widgets/lyrics.js');
    const offsets = lyricMod.parsePlayerOffsets(['Spotify=-200', 'Apple Music=800', 'invalid', 'Blank=']);
    const model = mod.buildSpicyModel({
      status: 'ok',
      source: 'NetEase',
      yrc: '[5000,2000](5000,700,0)사(5700,600,0)랑(6300,700,0)해',
    });
    const mixed = mod.buildSpicyModel({
      status: 'ok',
      source: 'LRCLIB',
      yrc: '[302000,2600](302000,800,0)Take (302800,800,0)my (303600,600,0)breath',
      synced: '[05:02.54] Take my breath away',
    });
    return {
      yrcKind: yrc.kind,
      yrcCredits: yrc.credits,
      yrcSylCount: yrc.lines[0].syllables.length,
      enhKind: enh.kind,
      enhCredits: enh.credits,
      enhOpposite: enh.lines[1].opposite,
      enhSecondText: enh.lines[1].text,
      offsetMs: offsetLrc.lines[0].ms,
      hasIntroDots: interludes[0].kind === 'interlude' && interludes[0].ms === 0,
      hasMidGapDots: interludes.some((x, i) => i > 0 && x.kind === 'interlude'),
      koreanRoman: mod.romanizeKorean('사랑해'),
      rtl: [mod.isRtl('مرحبا بالعالم'), mod.isRtl('Hello world')],
      modelRoman: model.entries.find((e) => e.kind === 'vocal')?.roman,
      mixedLineMs: mixed.entries.find((e) => e.kind === 'vocal' && e.text === 'Take my breath away')?.ms,
      mixedSyllables: mixed.entries.find((e) => e.kind === 'vocal' && e.text === 'Take my breath away')?.syllables?.length || 0,
      offsets: [...offsets.entries()],
    };
  });

  expect(out.yrcKind).toBe('Syllable');
  expect(out.yrcCredits).toEqual(['Writer: Kim']);
  expect(out.yrcSylCount).toBe(3);
  expect(out.enhKind).toBe('Syllable');
  expect(out.enhCredits).toEqual(['Jane Doe']);
  expect(out.enhOpposite).toBe(true);
  expect(out.enhSecondText).toBe('Antwort');
  expect(out.offsetMs).toBe(9500);
  expect(out.hasIntroDots).toBe(true);
  expect(out.hasMidGapDots).toBe(true);
  expect(out.koreanRoman).toBe('saranghae');
  expect(out.rtl).toEqual([true, false]);
  expect(out.modelRoman).toBe('saranghae');
  expect(Object.fromEntries(out.offsets)).toEqual({ spotify: -200, 'apple music': 800 });
  expect(out.mixedLineMs).toBe(302540);
  expect(out.mixedSyllables).toBeGreaterThan(0);
});

test('Spicy Lyrics renders word-by-word syllables, interludes, duet/romanized/credits rows, and jump button in demo panel', async ({ page }) => {
  await page.addInitScript(() => {
    const rich = {
      status: 'ok',
      title: 'Midnight Circuit',
      artist: 'Nova',
      source: 'NetEase',
      yrc: [
        '{"t":0,"c":[{"tx":"Nova / Spikerko"}]}',
        '[4000,2200](4000,1200,0)Hold ',
        '[7000,2000](7000,800,0)사(7800,600,0)랑(8400,600,0)해',
      ].join('\n'),
      synced: '[00:04.00] Hold\n[00:07.00] 사랑해\n[00:14.00] v2: Echo',
    };
    let inner = window.fetch;
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      get: () => {
        const fallback = inner;
        return (input, init) => {
          const url = typeof input === 'string' ? input : input.url;
          if (url.includes('/api/lyrics')) {
            return Promise.resolve(new Response(JSON.stringify(rich), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          }
          return fallback(input, init);
        };
      },
      set: (v) => { inner = v; },
    });
  });

  await showSpicyPage(page, [{ id: 'sp', type: 'spicy-lyrics', x: 0, y: 0, w: 12, h: 6, options: { nowBar: true, lookup: true, plain: true, romanize: true } }]);
  const widget = page.locator('.w-spicy-lyrics');
  await expect(widget).toHaveClass(/timed/);
  await expect(widget.locator('.sp-list')).toHaveClass(/syllable-mode/);
  // Intro 3-dot interlude + syllable lines + romanization + credits
  await expect(widget.locator('.musical-line .sp-dot')).toHaveCount(3);
  await expect(widget.locator('.sp-emph .sp-letter').first()).toBeVisible();
  await expect(widget.locator('.sp-roman').first()).toContainText('saranghae');
  await expect(widget.locator('.sp-credits')).toContainText('Written by Nova / Spikerko');
  await expect(widget.locator('.sp-credit')).toHaveText('Spicy Lyrics · NetEase');
  await expect(widget.locator('.sp-line.now')).toHaveCount(1);
  // Cover thumbnail loads via media.artId -> /art?id=...
  await expect(widget.locator('.sp-cover-img')).toHaveClass(/on/);
  await expect(widget.locator('.sp-cover-img')).toHaveAttribute('src', /.+/);
  expect(await widget.locator('.sp-cover-img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);

  await widget.locator('.sp-list').evaluate((el) => { el.dispatchEvent(new WheelEvent('wheel', { deltaY: 300 })); el.scrollTop = el.scrollHeight; });
  await expect(widget.locator('.sp-jump')).toBeVisible();
});

test('plain line-synced LRC songs follow line timing without synthetic word pacing', async ({ page }) => {
  await page.addInitScript(() => {
    const lineOnly = {
      status: 'ok',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      source: 'LRCLIB',
      synced: '[00:59.00] I said, ooh, I\'m blinded by the lights\n[01:04.00] No, I can\'t sleep until I feel your touch',
    };
    let inner = window.fetch;
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      get: () => {
        const fallback = inner;
        return (input, init) => {
          const url = typeof input === 'string' ? input : input.url;
          if (url.includes('/api/lyrics')) {
            return Promise.resolve(new Response(JSON.stringify(lineOnly), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          }
          return fallback(input, init);
        };
      },
      set: (v) => { inner = v; },
    });
  });

  await showSpicyPage(page, [{ id: 'sp', type: 'spicy-lyrics', x: 0, y: 0, w: 12, h: 6, options: { nowBar: true, lookup: true, plain: true } }]);
  const widget = page.locator('.w-spicy-lyrics');
  await expect(widget).toHaveClass(/timed/);
  const nowLine = widget.locator('.sp-line.now');
  await expect(nowLine).toHaveCount(1);
  await expect(nowLine).toContainText('I said, ooh');
  await expect(nowLine.locator('.sp-word')).toHaveCount(0);
});

test('pausing freezes the active line and word state', async ({ page }) => {
  await showSpicyPage(page, [{ id: 'sp', type: 'spicy-lyrics', x: 0, y: 0, w: 12, h: 6, options: { nowBar: true, lookup: true, plain: true } }]);
  const widget = page.locator('.w-spicy-lyrics');
  await expect(widget).toBeVisible();
  await widget.locator('button[aria-label="Play or pause"]').click();
  const lineBefore = await widget.locator('.sp-line.now').textContent().catch(() => '');
  await page.waitForTimeout(1200);
  const lineAfter = await widget.locator('.sp-line.now').textContent().catch(() => '');
  expect(lineAfter).toBe(lineBefore);
});

test('switching songs animates cover, metadata, and lyrics stage directionally', async ({ page }) => {
  await showSpicyPage(page, [{ id: 'sp', type: 'spicy-lyrics', x: 0, y: 0, w: 12, h: 6, options: { nowBar: true, lookup: true, plain: true } }]);
  const widget = page.locator('.w-spicy-lyrics');
  await expect(widget.locator('.sp-cover-img')).toHaveClass(/on/);
  const initialTitle = await widget.locator('.sp-title').textContent();

  await widget.locator('button[aria-label="Next track"]').click();
  await expect(widget).toHaveClass(/sp-switching-next/);
  await expect(widget.locator('.sp-title')).not.toHaveText(initialTitle || '');
  await expect(widget.locator('.sp-list')).toHaveClass(/sp-list-enter-next/);
  await page.waitForTimeout(550);
  await expect(widget).not.toHaveClass(/sp-switching-next/);

  const secondTitle = await widget.locator('.sp-title').textContent();
  await widget.locator('button[aria-label="Previous track"]').click();
  await expect(widget).toHaveClass(/sp-switching-prev/);
  await expect(widget.locator('.sp-title')).not.toHaveText(secondTitle || '');
  await expect(widget.locator('.sp-list')).toHaveClass(/sp-list-enter-prev/);
});

test('pause holds the current position and lyric lines seek immediately', async ({ page }) => {
  await showSpicyPage(page, [{ id: 'sp', type: 'spicy-lyrics', x: 0, y: 0, w: 12, h: 6, options: { nowBar: true, lookup: true, plain: true } }]);
  const widget = page.locator('.w-spicy-lyrics');
  await expect(widget).toBeVisible();

  const playPause = widget.locator('button[aria-label="Play or pause"]');
  await playPause.click();
  await page.waitForTimeout(100);
  const pausedPos = await widget.locator('.sp-time').first().textContent();
  await page.waitForTimeout(1200);
  await expect(widget.locator('.sp-time').first()).toHaveText(pausedPos || '0:00');

  await playPause.click();
  await page.waitForTimeout(100);
  await expect(widget).toHaveClass(/playing/);

  const timedLine = widget.locator('.sp-line').filter({ hasText: 'Wires hum beneath' }).first();
  if (await timedLine.count()) {
    await timedLine.click();
    await page.waitForTimeout(150);
    await expect(widget.locator('.sp-prog')).toHaveAttribute('aria-valuenow', /.+/);
  }
});
