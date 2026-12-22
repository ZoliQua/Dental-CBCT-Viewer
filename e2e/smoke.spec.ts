import { test, expect } from '@playwright/test';

/**
 * Critical-path smoke test: the app boots, the bundled sample loads into a real
 * Cornerstone volume, and the viewports mount across layouts. This guards the
 * viewport internals (which the unit tests can't reach) against regressions in
 * the loader / rendering-engine wiring.
 */

test.beforeEach(async ({ page }) => {
  // Pre-agree the disclaimer banner so it never overlaps the loader.
  await page.addInitScript(() => localStorage.setItem('disclaimer-agreed', '1'));
});

test('loads the sample and mounts the MPR + panoramic views', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await expect(page).toHaveTitle(/DenCT/);

  // Landing → load the bundled sample.
  const sample = page.getByTestId('load-sample');
  await expect(sample).toBeVisible();
  await sample.click();

  // The study lands in the left-panel series tree (generous timeout: ~16 MB
  // download + volume build).
  await expect(page.getByText('CBCT sample', { exact: false }).first()).toBeVisible({ timeout: 60_000 });

  // 2D view uses a 2D canvas (headless-safe): an axial viewport must mount.
  await page.getByRole('button', { name: '2D view' }).click();
  await expect(page.locator('[data-vp]').first()).toBeVisible();

  // Panoramic view reconstructs the OPG onto its own canvas.
  await page.getByRole('button', { name: 'Panoramic view' }).click();
  await expect(page.locator('[data-vp="PANORAMA"]')).toBeVisible();

  // The auto-arch control (added for the panoramic reconstruction) is present.
  await expect(page.getByRole('button', { name: /Auto arch/i })).toBeVisible();

  // Export entry point is available once a study is open.
  await expect(page.getByRole('button', { name: /Export/i })).toBeVisible();

  expect(errors, `unexpected page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('switches to 2D view and cycles axial / sagittal / coronal', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('load-sample').click();
  await expect(page.getByText('CBCT sample', { exact: false }).first()).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: '2D view' }).click();
  const vp = page.locator('[data-vp]').first();
  await expect(vp).toBeVisible();

  // The in-image view switcher cycles the MPR planes; each should keep a
  // viewport mounted (data-vp reflects the active plane).
  for (const plane of ['Sagittal', 'Coronal', 'Axial']) {
    const btn = page.getByRole('button', { name: plane, exact: true });
    if (await btn.count()) {
      await btn.first().click();
      await expect(page.locator('[data-vp]').first()).toBeVisible();
    }
  }
});

test('loads the CT + IO scan sample into the 3D IO view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByTestId('load-sample-io').click();

  // ~19 MB: the volume plus both decimated arch scans.
  await expect(page.getByText('CBCT + IO scan sample', { exact: false }).first()).toBeVisible({ timeout: 90_000 });

  // Loading arch scans reveals the IO view and opens it.
  const ioView = page.getByRole('button', { name: '3D IO view' });
  await expect(ioView).toBeVisible();
  await expect(page.locator('[data-vp="3D"]')).toBeVisible();

  // One toggle per loaded arch, in place of the slice-plane buttons.
  await expect(page.getByRole('button', { name: 'Upper jaw', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lower jaw', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Grayscale' })).toHaveCount(0);

  expect(errors, `unexpected page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('does not offer the 3D IO view without an intraoral scan', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('load-sample').click();
  await expect(page.getByText('CBCT sample', { exact: false }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: '3D IO view' })).toHaveCount(0);
});

test('opens a ZIP archive of DICOM slices, whatever its extension', async ({ page }) => {
  const { makeZip, phantomSlices } = await import('../tests/syntheticDicom');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // A synthetic phantom series (no patient data), zipped the way a scanner
  // export is: one file, a non-.zip extension, slices under a folder.
  const slices = phantomSlices({ slices: 12, size: 64 });
  const zip = makeZip(slices.map((data, k) => ({ name: `CT/CT${String(k + 1).padStart(4, '0')}.dcm`, data, method: 8 as const })));

  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'DCM_FILE.CT', mimeType: 'application/octet-stream', buffer: Buffer.from(zip) });

  // The series lands in the tree with all its slices, and a viewport mounts.
  await expect(page.getByText('CT · 12 images').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-vp]').first()).toBeVisible();
  expect(errors, `unexpected page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('draws a new arch point by point, and Escape keeps the old one', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByTestId('load-sample').click();
  await expect(page.getByText('CBCT sample', { exact: false }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Panoramic view' }).click();

  // The editor sits on the axial pane, next to the axial viewport.
  const axialPane = page.locator('[data-vp="AXIAL"]').locator('..');
  const handles = axialPane.locator('svg circle[r="7"]');
  await expect(handles).toHaveCount(9); // the default arch

  const draw = page.getByRole('button', { name: /Draw arch/i });
  const box = (await axialPane.boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });

  // Escape abandons a drawing and leaves the existing arch as it was.
  await draw.click();
  await expect(page.getByTestId('arch-draw')).toBeVisible();
  await page.mouse.click(at(0.3, 0.6).x, at(0.3, 0.6).y);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('arch-draw')).toHaveCount(0);
  await expect(handles).toHaveCount(9);

  // Four clicks, the last one a double-click that finishes the arch.
  await draw.click();
  const finish = page.getByRole('button', { name: 'Finish' });
  await expect(finish).toBeDisabled();
  for (const [fx, fy] of [[0.7, 0.65], [0.6, 0.4], [0.4, 0.4]] as const) {
    await page.mouse.click(at(fx, fy).x, at(fx, fy).y);
  }
  await expect(page.getByText('3 points')).toBeVisible();
  await page.mouse.dblclick(at(0.3, 0.65).x, at(0.3, 0.65).y);
  await expect(page.getByTestId('arch-draw')).toHaveCount(0);
  await expect(handles).toHaveCount(4);

  expect(errors, `unexpected page errors:\n${errors.join('\n')}`).toEqual([]);
});
