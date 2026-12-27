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

// ── Compressed DICOM and character sets ────────────────────────────────
// The bundled sample is a raw volume, so these synthetic series (no patient
// data) are what exercises the DICOM decode path: the decode worker, the
// lazily imported WASM codecs and the metadata reader.

/** Pixels of slice `k` as Cornerstone holds them, read in the page (dev server). */
async function slicePixels(page: import('@playwright/test').Page, k: number): Promise<number[] | string> {
  return page.evaluate(async (k) => {
    // The module instance the app uses: the one the dev server served.
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /@cornerstonejs_core\.js/.test(n));
    if (!url) return 'no cornerstone module (not the dev server?)';
    const cs = await import(/* @vite-ignore */ url);
    const vol = cs.cache.getVolumes()[0];
    if (!vol) return 'no volume in the cache';
    const img = cs.cache.getImage(vol.imageIds[k]);
    if (!img) return `slice ${k} not in the cache`;
    return Array.from(img.voxelManager.getScalarData() as ArrayLike<number>);
  }, k);
}

for (const kind of ['RLE', 'JPEG-LS', 'JPEG 2000'] as const) {
  test(`opens a ${kind} series and decodes it bit for bit`, async ({ page }) => {
    const { phantomSlices, phantomPixels, rleEncoding } = await import('../tests/syntheticDicom');
    const { codecEncodings } = await import('../tests/codecEncodings');
    const codecs = await codecEncodings();
    const encoding = kind === 'RLE' ? rleEncoding : kind === 'JPEG-LS' ? codecs.jpegLs : codecs.jpeg2000;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && /Volume creation failed|decodeTask/.test(m.text())) errors.push(m.text()); });

    const SIZE = 64, N = 12;
    const files = phantomSlices({ slices: N, size: SIZE, encoding }).map((data, k) => ({
      name: `CT${String(k + 1).padStart(4, '0')}.dcm`, mimeType: 'application/dicom', buffer: Buffer.from(data),
    }));

    await page.goto('/');
    await page.locator('input[type="file"]').first().setInputFiles(files);
    await expect(page.getByText(`CT · ${N} images`).first()).toBeVisible({ timeout: 60_000 });
    // The slice counter appears only once the volume is built.
    await expect(page.getByText(new RegExp(`\\d+ / ${N}$`)).first()).toBeVisible({ timeout: 60_000 });

    for (const k of [0, N - 1]) {
      await expect.poll(async () => {
        const got = await slicePixels(page, k);
        return typeof got === 'string' ? got : got.every((v, n) => v === phantomPixels(SIZE, k)[n]) ? 'equal' : 'differs';
      }, { timeout: 30_000 }).toBe('equal');
    }
    expect(errors, `unexpected errors:\n${errors.join('\n')}`).toEqual([]);
  });
}

test('opens a series whose character set is written as "utf-8" and shows its accents', async ({ page }) => {
  const { phantomSlices } = await import('../tests/syntheticDicom');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && /Volume creation failed|character set/i.test(m.text())) errors.push(m.text()); });

  // Non-standard label, as a Dentium export writes it, and text outside Latin-1.
  const description = 'Árvíztűrő fúrás';
  const files = phantomSlices({ slices: 8, size: 32, charset: 'utf-8', seriesDescription: new TextEncoder().encode(description) })
    .map((data, k) => ({ name: `CT${k + 1}.dcm`, mimeType: 'application/dicom', buffer: Buffer.from(data) }));

  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles(files);
  await expect(page.getByText(description).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/\d+ \/ 8$/).first()).toBeVisible({ timeout: 60_000 });
  expect(errors, `unexpected errors:\n${errors.join('\n')}`).toEqual([]);
});

// ── Drill guide ────────────────────────────────────────────────────────

/** Triangles of a binary STL, after checking its framing. */
function readStl(buf: Buffer): Float32Array[] {
  const n = buf.readUInt32LE(80);
  expect(buf.length, 'binary STL size = 84 + 50 × triangles').toBe(84 + 50 * n);
  const tris: Float32Array[] = [];
  for (let t = 0; t < n; t++) {
    const o = 84 + 50 * t + 12; // skip the normal
    tris.push(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => buf.readFloatLE(o + 4 * i))));
  }
  return tris;
}

test('exports a closed, watertight drill guide for a guided implant', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // No scan is loaded, so the export asks for an explicit go-ahead.
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.type()); void d.accept(); });

  await page.goto('/');
  await page.getByTestId('load-sample').click();
  await expect(page.getByText('CBCT sample', { exact: false }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Panoramic view' }).click();

  // Place one implant on the cross-section, leave placement mode, open it.
  const cross = page.locator('[data-vp="CROSS"]');
  await expect(cross).toBeVisible();
  await page.waitForTimeout(1500); // the cross-section image is computed after mount
  await page.getByRole('button', { name: '+ Implant' }).first().click();
  const box = (await cross.boundingBox())!;
  const at = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.6 };
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(at.x, at.y);

  const popup = page.getByTestId('implant-edit');
  const guided = popup.getByText('Guided surgery').locator('..').locator('input[type="checkbox"]');
  await guided.check();
  await expect(guided).toBeChecked();
  await popup.getByTitle('Close', { exact: true }).click();

  await page.getByRole('button', { name: /Export/i }).first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 90_000 }),
    page.getByRole('button', { name: 'Drill guide (STL)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^guide_.*\.stl$/);
  expect(dialogs).toEqual(['confirm']);

  const fs = await import('node:fs');
  const tris = readStl(fs.readFileSync((await download.path())!));
  expect(tris.length).toBeGreaterThan(100);

  // Watertight: with vertices welded by position, every edge is shared by
  // exactly two triangles, once in each direction (consistent orientation).
  const key = (t: Float32Array, i: number) => `${t[3 * i].toFixed(4)},${t[3 * i + 1].toFixed(4)},${t[3 * i + 2].toFixed(4)}`;
  const edges = new Map<string, number>();
  for (const t of tris) {
    for (const flat of t) expect(Number.isFinite(flat)).toBe(true);
    for (let e = 0; e < 3; e++) {
      const a = key(t, e), b = key(t, (e + 1) % 3);
      if (a === b) continue; // degenerate sliver
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  const open = [...edges].filter(([k, n]) => {
    const [a, b] = k.split('|');
    return n !== 1 || edges.get(`${b}|${a}`) !== 1;
  });
  expect(open.length, 'edges without exactly one opposite twin').toBe(0);
  expect(errors, `unexpected page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('refuses a series with an unreadable slice, and says so', async ({ page }) => {
  const { phantomSlices } = await import('../tests/syntheticDicom');
  const { codecEncodings } = await import('../tests/codecEncodings');
  const { jpegLs } = await codecEncodings();
  // Slice 6 of 12 carries a corrupt JPEG-LS stream; the last one is fine,
  // which is the case Cornerstone's own load status does not report.
  let n = 0;
  const encoding = {
    ...jpegLs,
    encode: (px: Int16Array, size: number) => (n++ === 5 ? new Uint8Array([0xff, 0xd8, 0xff, 0xf7, 1, 2, 3, 4]) : jpegLs.encode(px, size)),
  };
  const files = phantomSlices({ slices: 12, size: 32, encoding })
    .map((data, k) => ({ name: `CT${k + 1}.dcm`, mimeType: 'application/dicom', buffer: Buffer.from(data) }));

  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles(files);
  await expect(page.getByText('CT · 12 images').first()).toBeVisible({ timeout: 60_000 });
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('could not be built', { timeout: 60_000 });
  await alert.getByRole('button', { name: 'Close' }).click();
  await expect(alert).toHaveCount(0);
});
