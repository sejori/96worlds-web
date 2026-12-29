import { test, expect } from '@playwright/test';

test.describe('96worlds.gg Web Suite', () => {
  test('Landing page loads with 96worlds.gg branding and hero copy', async ({ page }) => {
    await page.goto('./');
    await expect(page).toHaveTitle(/96worlds\.gg — Create a world. Write the rules. Bring your friends!/i);
    await expect(page.locator('.site-header .wordmark')).toHaveText('96worlds.gg');

    // Hero headline lines
    const heroTitle = page.locator('.hero-title');
    await expect(heroTitle).toBeVisible();
    await expect(heroTitle).toContainText('Create a world.');
    await expect(heroTitle).toContainText('Write the rules.');
    await expect(heroTitle).toContainText('Bring your friends!');

    // Hero lead text mentions creating, sharing and joining
    const heroLead = page.locator('.hero-lead');
    await expect(heroLead).toContainText('create custom games');
    await expect(heroLead).toContainText('share room codes');

    // Sekai (world) Hanko seal
    const heroHanko = page.locator('.hanko-hero');
    await expect(heroHanko).toBeVisible();
    await expect(heroHanko).toContainText('世界');
  });

  test('Showcase section appears before How it works in page flow', async ({ page }) => {
    await page.goto('./');
    const sections = page.locator('main > section');
    const ids = await sections.evaluateAll((els) => els.map((el) => el.id));
    expect(ids).toEqual(['top', 'showcase', 'how', 'download']);
  });

  test('Hero CTA "Get Started Now" targets download section', async ({ page }) => {
    await page.goto('./');
    const cta = page.locator('#cta-get-started');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '#download');
    await expect(cta).toHaveText('Get Started Now');

    // Clicking CTA navigates to #download
    await cta.click();
    await expect(page.locator('#download')).toBeInViewport();
  });

  test('How it works section details open-source client, generative systems, multiplayer servers and starter templates', async ({ page }) => {
    await page.goto('./');
    const howSection = page.locator('#how');
    await expect(howSection).toBeVisible();

    // 3 Pillars
    await expect(howSection.getByRole('heading', { name: 'Open-source client' })).toBeVisible();
    await expect(howSection.getByRole('heading', { name: 'Custom generative systems' })).toBeVisible();
    await expect(howSection.getByRole('heading', { name: 'Multiplayer servers' })).toBeVisible();

    // Verification of MIT & engine details
    await expect(howSection.getByText(/Godot Engine 4/i).first()).toBeVisible();
    await expect(howSection.getByText(/Jolt Physics/i).first()).toBeVisible();

    // Starter templates moved to how-it-works
    const templates = howSection.locator('.templates');
    await expect(templates).toBeVisible();
    await expect(templates.getByText('Start from a template')).toBeVisible();
    await expect(templates.getByText('Action RPG')).toBeVisible();
    await expect(templates.getByText('Sandbox RPG')).toBeVisible();
    await expect(templates.getByText('Voxel survival')).toBeVisible();
    await expect(templates.getByText('4X strategy')).toBeVisible();
    await expect(templates.getByText('Arena shooter')).toBeVisible();
    await expect(templates.getByText('Tycoon & racer')).toBeVisible();
  });

  test('Showcase section displays interactive template carousel with relative sources', async ({ page }) => {
    await page.goto('./');
    const showcase = page.locator('#showcase');
    await expect(showcase).toBeVisible();

    // Template selector tabs
    const tabs = showcase.locator('.showcase-tab');
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(0)).toHaveClass(/is-active/);
    await expect(tabs.nth(0)).toContainText('Voxel Survival');

    // Initial slide badge and prompt
    const badge = showcase.locator('#showcase-badge');
    await expect(badge).toHaveText('Voxel Survival');

    const title = showcase.locator('#showcase-title');
    await expect(title).toHaveText('Voxelhaven: Nightfall Defense');

    const result = showcase.locator('#showcase-result');
    await expect(result).toHaveText('Result: Voxelhaven Night Siege');

    const promptBubble = showcase.locator('#showcase-prompt');
    await expect(promptBubble).toBeVisible();
    await expect(promptBubble).toContainText('cubic voxel world');

    // Video player initial sources (strictly relative per Rule 2.3)
    const video = page.locator('#demo-showcase-video');
    await expect(video).toBeVisible();
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/voxel-night-defense.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/voxel-night-defense.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/voxel-night-defense-poster.jpg');

    // Next button navigates to slide 2: Track Racer
    const nextBtn = showcase.locator('#showcase-next');
    await nextBtn.click();

    await expect(tabs.nth(1)).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Track Racer');
    await expect(title).toHaveText('Bedroom Floor Grand Prix');
    await expect(result).toHaveText('Result: Bedroom Floor Grand Prix');
    await expect(promptBubble).toContainText('toy cars in a bedroom floor setting');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/bedroom-racer.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/bedroom-racer.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/bedroom-racer-poster.jpg');

    // Switching via tab click: jump directly to Space Mystery FPS (index 2)
    const mysteryTab = showcase.locator('#tab-spaceport-mystery');
    await mysteryTab.click();

    await expect(mysteryTab).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Space Mystery FPS');
    await expect(title).toHaveText('Orbital Precinct: Cold Case');
    await expect(result).toHaveText('Result: Orbital Precinct Investigation');
    await expect(promptBubble).toContainText('murder in a space port');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/spaceport-mystery.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/spaceport-mystery.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/spaceport-mystery-poster.jpg');

    // Switching via dot click: jump to Ancient Greece RTS (index 4)
    const dots = showcase.locator('.carousel-dot');
    await expect(dots).toHaveCount(5);
    await dots.nth(4).click();

    await expect(dots.nth(4)).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Ancient Greece RTS');
    await expect(result).toHaveText('Result: Olympus Ascendant Polis War');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/ancient-greece-rts.webm');

    // Previous button goes back to Medieval RPG (index 3)
    const prevBtn = showcase.locator('#showcase-prev');
    await prevBtn.click();
    await expect(badge).toHaveText('Medieval RPG');

    // Copy Prompt button copies prompt and gives visual feedback
    const copyBtn = showcase.locator('#copy-prompt-btn');
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(copyBtn).toHaveClass(/is-copied/);
    await expect(copyBtn.locator('.copy-text')).toHaveText('Copied!');

    // Invariant Rule 2.3 check across all 5 showcases: none use leading slash
    for (let i = 0; i < 5; i++) {
      await dots.nth(i).click();
      const webmSrc = await video.locator('source[type="video/webm"]').getAttribute('src');
      const mp4Src = await video.locator('source[type="video/mp4"]').getAttribute('src');
      const posterSrc = await video.getAttribute('poster');

      expect(webmSrc?.startsWith('./showcase/')).toBeTruthy();
      expect(webmSrc?.startsWith('/showcase/')).toBeFalsy();

      expect(mp4Src?.startsWith('./showcase/')).toBeTruthy();
      expect(mp4Src?.startsWith('/showcase/')).toBeFalsy();

      expect(posterSrc?.startsWith('./showcase/')).toBeTruthy();
      expect(posterSrc?.startsWith('/showcase/')).toBeFalsy();
    }
  });

  test('Download section offers 96WorldsLauncher for Windows, macOS, Linux', async ({ page }) => {
    await page.goto('./');
    const dlSection = page.locator('#download');
    await expect(dlSection).toBeVisible();

    // Windows card
    const winDl = dlSection.locator('a[download="96WorldsLauncher-win64.exe"]');
    await expect(winDl).toBeVisible();
    await expect(winDl.locator('.os-name')).toHaveText('Windows');

    // macOS card
    const macDl = dlSection.locator('a[download="96WorldsLauncher-macOS.dmg"]');
    await expect(macDl).toBeVisible();
    await expect(macDl.locator('.os-name')).toHaveText('macOS');

    // Linux card
    const linuxDl = dlSection.locator('a[download="96WorldsLauncher-x86_64.AppImage"]');
    await expect(linuxDl).toBeVisible();
    await expect(linuxDl.locator('.os-name')).toHaveText('Linux');
  });

  test('Discord community links display "Coming soon" state', async ({ page }) => {
    await page.goto('./');
    const navDiscord = page.locator('.discord-link.is-soon');
    await expect(navDiscord).toBeVisible();
    await expect(navDiscord.locator('.soon-ribbon')).toContainText(/Coming soon/i);

    const communityCard = page.locator('.community-card.is-soon');
    await expect(communityCard).toBeVisible();
    await expect(communityCard.locator('.soon-banner')).toContainText(/Coming soon/i);
  });

  test('Language selector switches between English, Brazilian Portuguese and Japanese', async ({ page }) => {
    await page.goto('./');
    const langSelect = page.locator('#lang-select');
    await expect(langSelect).toBeVisible();

    // Switch to Japanese
    await langSelect.selectOption('ja');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page).toHaveTitle(/96worlds\.gg — 世界を創る。ルールを書く。仲間を呼ぼう！/i);
    await expect(page.locator('.hero-title')).toContainText('世界を創る。');
    await expect(page.locator('#cta-get-started')).toHaveText('今すぐ始める');

    // Switch to Brazilian Portuguese
    await langSelect.selectOption('pt-BR');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page).toHaveTitle(/96worlds\.gg — Crie um mundo. Escreva as regras. Traga seus amigos!/i);
    await expect(page.locator('.hero-title')).toContainText('Crie um mundo.');
    await expect(page.locator('#cta-get-started')).toHaveText('Comece agora');

    // Switch back to English
    await langSelect.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.hero-title')).toContainText('Create a world.');
    await expect(page.locator('#cta-get-started')).toHaveText('Get Started Now');
  });

  test('Defaults to system theme and toggles user override', async ({ page }) => {
    // 1. Without click, html has no data-theme override (defaults strictly to system)
    await page.goto('./');
    const htmlEl = page.locator('html');
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);

    // 2. Emulating dark mode applies dark styling by default
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('.theme-to-light')).toBeVisible();

    // 3. Triggering theme toggle adds explicit user override
    const themeBtn = page.locator('#theme-toggle');
    await themeBtn.click();
    await expect(htmlEl).toHaveAttribute('data-theme', 'light');

    // 4. Triggering again reverts back to system default (removes data-theme)
    await themeBtn.click();
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);
  });

  test('Web Studio page is linked and provides Sign-In, Admin Gifting, Generator, and Play-in-Browser Touch Controller', async ({ page }) => {
    // Mock backend API calls cleanly so tests are deterministic and fast
    await page.route('**/health', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', active_realms: 2 }) }),
    );
    await page.route('**/api/worlds', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          runtime: 'workerd',
          worlds: [
            {
              world_id: 'wld_demo1',
              room_code: 'W96-1001',
              title: 'Sky Citadel Arena',
              cartridge_id: 'template-action-rpg',
              active_players: 2,
              max_players: 8,
              runtime: 'workerd',
            },
          ],
        }),
      }),
    );
    await page.route('**/api/auth/google', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'test_admin_jwt',
          user: { id: 'usr_admin', email: 'admin@96worlds.gg', name: 'Admin', credits_remaining: 250, is_admin: true },
        }),
      }),
    );
    await page.route('**/api/admin/users', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ users: [{ key: 'usr_admin', credits_remaining: 250 }] }),
      }),
    );
    await page.route('**/api/admin/credits/gift', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, new_balance: 300 }),
      }),
    );
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'usr_admin', email: 'admin@96worlds.gg', name: 'Admin', credits_remaining: 300, is_admin: true }),
      }),
    );

    await page.goto('./');
    const studioLink = page.locator('#nav-studio');
    await expect(studioLink).toBeVisible();
    await expect(studioLink).toHaveAttribute('href', './studio.html');

    await page.goto('./studio.html');
    await expect(page).toHaveTitle(/Web Studio — 96worlds\.gg/i);
    await expect(page.getByRole('heading', { name: 'Web Studio', exact: true })).toBeVisible();
    await expect(page.locator('#world-gen-form')).toBeVisible();

    // Sign in as admin creator and verify Admin Credit Gifting console appears
    await page.locator('#auth-email-input').fill('admin@96worlds.gg');
    await page.locator('#btn-creator-signin').click();
    await expect(page.locator('#auth-admin-badge')).toBeVisible();
    await expect(page.locator('#admin-console-panel')).toBeVisible();
    await expect(page.locator('#studio-credits-badge')).toContainText('250');

    // Gift credits
    await page.locator('#btn-admin-gift').click();
    await expect(page.locator('#admin-gift-feedback')).toContainText('Granted 50 credits');

    // Play in Browser + Touch Controller toggle
    const playBtn = page.locator('[data-play-index="0"]');
    await expect(playBtn).toBeVisible();
    await playBtn.click();
    await expect(page.locator('#player-stage-section')).toBeVisible();
    await expect(page.locator('#player-world-title')).toHaveText('Sky Citadel Arena');

    const touchToggle = page.locator('#btn-toggle-touch');
    await expect(touchToggle).toBeVisible();
    if ((await touchToggle.getAttribute('aria-pressed')) !== 'true') {
      await touchToggle.click();
    }
    await expect(page.locator('#touch-controller-overlay')).toBeVisible();
    await expect(page.locator('#virtual-stick')).toBeVisible();
    await expect(page.locator('[data-touch-action="ATTACK"]')).toBeVisible();
    await expect(page.locator('[data-touch-action="JUMP"]')).toBeVisible();
  });

  test('Mobile viewports have zero horizontal overflow across showcase and page flow', async ({ page }) => {
    for (const width of [320, 375, 390, 414]) {
      await page.setViewportSize({ width, height: 844 });
      for (const target of ['./', './studio.html']) {
        await page.goto(target);

        const overflow = await page.evaluate(() => {
          const docW = document.documentElement.clientWidth;
          const scrollW = document.documentElement.scrollWidth;
          const bodyScrollW = document.body.scrollWidth;
          return {
            docW,
            scrollW,
            bodyScrollW,
            hasHorizontalScroll: scrollW > docW || bodyScrollW > docW,
          };
        });

        expect(overflow.hasHorizontalScroll, `Horizontal overflow on ${target} at ${width}px: scrollWidth=${overflow.scrollW}, clientWidth=${overflow.docW}`).toBeFalsy();
      }
    }
  });
});
