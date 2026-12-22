# 🦷 DenCT — Dental CBCT & DICOM Viewer with Implant Planning for React

[![npm](https://img.shields.io/npm/v/dental-cbct-viewer?style=for-the-badge&logo=npm&color=CB3837)](https://www.npmjs.com/package/dental-cbct-viewer)
[![npm downloads](https://img.shields.io/npm/dm/dental-cbct-viewer?style=for-the-badge&color=CB3837)](https://www.npmjs.com/package/dental-cbct-viewer)
[![Live demo](https://img.shields.io/badge/live_demo-open-0EA5E9?style=for-the-badge&logo=vercel)](https://dental-cbct-viewer.vercel.app)
[![License](https://img.shields.io/badge/license-MIT-orange?style=for-the-badge)](https://github.com/ZoliQua/Dental-CBCT-Viewer/blob/main/LICENSE)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.23458076-1682D4?style=for-the-badge)](https://doi.org/10.5281/zenodo.23458076)
[![React](https://img.shields.io/badge/React-18%20%7C%2019-61DAFB?style=for-the-badge&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)

**DenCT is an open-source, embeddable dental CBCT / CT DICOM viewer and guided implant planner for React + TypeScript.** It reconstructs a **panoramic (OPG)** view along the dental arch, renders the jaw in **true 3D**, plans implants with **nerve / sinus / neighbour safety clearances**, and exports a **3D-printable surgical drill guide (STL)** — entirely **in the browser, with no upload**.

**▶ [Try the live demo](https://dental-cbct-viewer.vercel.app)** (an anonymized sample CBCT, on its own or paired with intraoral scans) · 📖 [API reference](API.md) · 🧪 [Next.js example](examples/nextjs/) · 🌐 Docs: 🇨🇿 [Čeština](lang/README-cs.md) · 🇩🇰 [Dansk](lang/README-da.md) · 🇩🇪 [Deutsch](lang/README-de.md) · 🇬🇧 [English](lang/README-en.md) · 🇪🇸 [Español](lang/README-es.md) · 🇫🇷 [Français](lang/README-fr.md) · 🇭🇺 [Magyar](lang/README-hu.md) · 🇳🇴 [Norsk](lang/README-nb.md) · 🇵🇱 [Polski](lang/README-pl.md) · 🇵🇹 [Português](lang/README-pt.md) · 🇸🇰 [Slovenčina](lang/README-sk.md) · 🇫🇮 [Suomi](lang/README-fi.md) · 🇸🇪 [Svenska](lang/README-sv.md) · 🇷🇺 [Русский](lang/README-ru.md) · 🇺🇦 [Українська](lang/README-uk.md)

### Panoramic view — OPG, cross-section and 3D with a planned implant
[![DenCT panoramic view: panoramic OPG reconstruction of a dental CBCT with a planned implant, the axial arch curve, the perpendicular cross-section and a 3D view showing where the cross-section cuts](https://raw.githubusercontent.com/ZoliQua/Dental-CBCT-Viewer/main/screenshots/panoramic-view.jpg)](https://dental-cbct-viewer.vercel.app)

### 3D view — true-3D volume rendering with linked axial / sagittal / coronal MPR
[![DenCT 3D view: translucent X-ray volume rendering of a dental CBCT with intersecting slice planes, a planned implant and linked axial, sagittal and coronal MPR views](https://raw.githubusercontent.com/ZoliQua/Dental-CBCT-Viewer/main/screenshots/3d-view.jpg)](https://dental-cbct-viewer.vercel.app)

---

## ✨ Features

**Viewing**
- 🩻 **MPR** (axial / sagittal / coronal) with linked crosshairs and window/level synced across every view
- 🧊 **True-3D volume rendering** — render presets incl. a translucent **X-ray** mode, colormaps, one-click **Low / Medium / High** quality, intersecting slice planes, crop box, mouse-wheel zoom, and an **upper / lower jaw filter** that cuts the volume at the occlusal plane (detected from the scan, and not offered when only one arch is in the field of view)
- 🦷 **Panoramic (OPG) reconstruction** along a draggable dental-arch curve — let **Auto arch** estimate the arch from the scan, or **Draw arch** to click a new one point by point — plus tiltable, perpendicular **cross-sections**
- 🔀 **Panoramic layout with swappable panes**: blow the cross-section or the 3D view up to the big slot and back; the 3D pane marks **where the cross-section cuts**
- 😁 **3D IO view** — the CBCT with the patient's **intraoral scans** on it, one layer per arch, each with its own toggle; the view appears in the switcher as soon as an arch scan is loaded
- 🗂️ **Multi-study** — DICOM folders, `.dcm` files, **GALILEOS** and **OneVolume / Morita** exports, and **ZIP archives** of DICOM slices (e.g. Vatech `DCM_FILE.CT`) in a series tree; each study keeps its own plan

**Implant planning**
- 🎯 **Guided implant planning** — true 3D implant bodies with drill sleeve and osteotomy axis, shown consistently in every view
- ⚠️ **Safety clearances** to the marked mandibular nerve, the maxillary sinus and neighbouring implants
- 🦴 **Bone quality** at the implant site (Misch D1–D5, indicative — from uncalibrated CBCT gray values)
- 👑 **Prosthetically-driven (backward) planning** — **Plan from crown** derives an implant from a wax-up / tooth-setup mesh, detects upper vs lower jaw from bone density, and shows the **screw-access** channel on the cross-section
- 📏 **Measurements** — length, angle, ROI **mean ± SD HU**, HU probe, and an **HU profile** along a line; values appear in the layers list and the PDF

**Surgical guide & export**
- 🖨️ **3D-printable drill guide (STL)** built with constructive solid geometry (`manifold-3d`), with an optional **metal-sleeve seat** and shoulder **drill stop**
- ✅ **Pre-export guide checks** — thin walls, narrow drill channels, fragile webs between bores, and a drill path that reaches the nerve or sinus past the implant apex
- 🧩 **Surface-scan import** (STL / OBJ / PLY, several at once) — the arch is recognised from the file name, then paired to the CBCT by **landmark registration**: 3–8 pairs picked on the axial slice **or straight on the 3D rendering**, each pair's residual shown so a mis-click is obvious
- 🎯 **Radiopaque marker (fiducial) registration** — auto-detects marker beads in the CT and draws them to click, snaps a scan-side click to the bead's fitted centre, and catches mis-paired markers by their constellation. This is what makes a scan-to-CBCT pairing trustworthy; markerless surface matching does not resolve it (see the CHANGELOG)
- 📐 **Predicted error at the implant** — the registration panel estimates the target error at each planned implant's apex from the marker layout, and warns when the markers lie on one line or are bunched too tightly to hold the far end of the arch — failures the landmark residual does not show
- 🔩 **Metal check before you register** — restorations scatter the reconstruction into bright streaks across the very tooth surfaces a scan would be matched against. The registration panel sweeps the volume for material denser than any tissue and reports how much it found and in how many places, so a scan that cannot be surface-matched is recognised as such rather than trusted
- 🖼️ **Image export** (PNG / JPG) and a configurable **PDF report**; plan save / load as JSON — a saved plan carries each scan's **registration**, so reopening a case does not mean picking the landmarks again

**Integration & privacy**
- 🔒 **100% local** — parsing, rendering and exports run in the browser; **nothing is uploaded**
- ⚛️ React 18 / 19 component with an **imperative ref API**, controlled props and callbacks, and a React-free **`/core`** of the geometry / safety math
- 🧰 **Editions** — `features={{ implantPlanning: false }}` turns the planner into a pure imaging viewer (or `drillGuide: false` keeps implants but drops guided surgery); `branding`, `theme` and `autosave` let a host own the promotion, the theme and plan persistence
- 🌐 15 UI languages (CS / DA / DE / EN / ES / FI / FR / HU / NB / PL / PT / RU / SK / SV / UK), picked from the browser / OS language by default · 🌓 self-scoped dark mode that never restyles the host page

> The exported guide is for verification on a printed model — tissue fit needs a **registered surface scan**, and the sleeve seat must be checked against your own sleeve kit before any use.

## 💡 Use cases

- Embedding a **CBCT viewer** in dental practice-management, treatment-planning or quoting software
- Teaching and research on **implant planning**, **panoramic reconstruction** and guided surgery
- Prototyping **surgical-guide** workflows without a desktop planning suite
- A lightweight, private way to review a **dental cone-beam CT** scan in the browser

---

## 📦 Installation

```bash
npm install dental-cbct-viewer react react-dom
```

**Requirements:** React **18 or 19** (peer dependency); a bundler that supports the `exports` field, ESM, Web Workers and WASM (Vite, webpack 5, Next.js, Rollup). The heavy imaging libraries (Cornerstone3D, vtk.js, jsPDF, dicom-parser) are regular dependencies and are installed for you.

> **⚠️ Cross-origin isolation.** The DICOM decode workers use `SharedArrayBuffer`, so the **host page must be served** with:
> ```
> Cross-Origin-Opener-Policy: same-origin
> Cross-Origin-Embedder-Policy: require-corp
> ```
> Without these headers, image decoding will not run.

## 🚀 Quick start

Render `DicomViewer` and import the stylesheet **once**:

```tsx
import { DicomViewer } from "dental-cbct-viewer";
import "dental-cbct-viewer/style.css";

export function Planner() {
  return (
    <div style={{ height: "100vh" }}>
      <DicomViewer lang="en" />
    </div>
  );
}
```

The viewer fills its parent, so give it a sized container. Dark mode is the default and is scoped to the viewer's own root — it never touches the host page's theme.

## 🎛️ Imperative API (ref)

```tsx
import { useRef } from "react";
import { DicomViewer, type DicomViewerHandle } from "dental-cbct-viewer";
import "dental-cbct-viewer/style.css";

function App() {
  const ref = useRef<DicomViewerHandle>(null);

  return (
    <>
      <button onClick={() => ref.current?.loadSample()}>Load sample</button>
      <button onClick={() => ref.current?.exportPdf()}>Export PDF</button>
      <DicomViewer
        ref={ref}
        initialLayout="1+3"
        onImplantsChange={(implants) => console.log(implants.length, "implants")}
        onPlanChange={(plan) => localStorage.setItem("plan", JSON.stringify(plan))}
      />
    </>
  );
}
```

**Handle methods:** `getImplants`, `addImplant`, `updateImplant`, `removeImplant`, `getPlan`, `loadPlan`, `loadStudy(files)`, `loadScans(files)`, `loadSample`, `setLayout`, `setActiveView`, `exportPdf`, `exportGuideStl`, `openSettings`, `openHelp`, `startTour`.

**Props:** `patientId`, `patientName`, `initialPlan`, `initialLayout`, `lang`, `onPlanChange`, `onImplantsChange`, `className`, `embedded`, `autosave`, `features`, `branding`, `theme`. Full signatures and the edition rules are in the [API reference](API.md).

## 🧩 Framework-free core (`/core`)

Pure, React-free building blocks run in Node, tests or your own logic — the implant data model + system catalog and all the geometry/analysis math:

```ts
import {
  IMPLANT_SYSTEMS, getImplantSystem,   // implant catalog
  implantWorldAxis, evaluateImplant,   // geometry + nerve/sinus/neighbour safety
  classifyBone, sampleImplantBoneHU,   // Misch D1–D5 bone quality
} from "dental-cbct-viewer/core";
```

The heavy CSG kernel (drill-guide Boolean via `manifold-3d`) is loaded lazily, so importing `/core` for the geometry/safety helpers stays light.

## ⚙️ Notes for host bundlers

- **Vite:** works out of the box (set the COOP/COEP headers in `server.headers` / `preview.headers`).
- **Next.js / webpack 5:** render the viewer in a **client component** (`"use client"`) — it reads the DOM on mount. Ensure the COOP/COEP headers above are set (e.g. via `next.config.js` headers). Worker/WASM assets are pre-bundled into the package. A complete example lives in [`examples/nextjs/`](examples/nextjs/).

## 🔒 Security & privacy

- **No network egress.** The viewer never uploads scans or patient data — all parsing, rendering and exports happen in the browser. It contacts no analytics or third-party host; the only `fetch` is for its own bundled sample asset. Exported PDF/PNG/STL/plan files are user-initiated downloads.
- **Untrusted input is bounded.** Decompression enforces an output budget (gzip-bomb safe), the native-volume decoders validate geometry against hard caps before allocating, and plan JSON is parsed with a strict field allowlist (no prototype pollution).
- **Content-Security-Policy.** The hosted demo ships a strict CSP (`connect-src 'self'`, `object-src 'none'`, no `unsafe-eval` for scripts). When you embed the component, **set an appropriate CSP on your host page** — the library needs `script-src 'wasm-unsafe-eval'` and `worker-src blob:` for the WASM decode workers, plus the COOP/COEP headers from [Installation](#-installation).

## 🤝 Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). `npm test` runs the unit tests (Vitest) and `npm run test:e2e` the browser smoke tests (Playwright). If DenCT is useful to you, a ⭐ on [GitHub](https://github.com/ZoliQua/Dental-CBCT-Viewer) helps others find it.

## 📚 Citation

If DenCT contributes to work you publish, please cite it. The repository carries a
[`CITATION.cff`](CITATION.cff), so GitHub's **Cite this repository** button renders
BibTeX or APA for you, and every release is archived on Zenodo.

> Dul, Z. *DenCT — Dental CBCT & DICOM Viewer with Guided Implant Planning.*
> Zenodo. https://doi.org/10.5281/zenodo.23458076

Cite the **concept DOI** [`10.5281/zenodo.23458076`](https://doi.org/10.5281/zenodo.23458076)
for the software in general — it always resolves to the latest archived release. To pin the
exact version you used, cite that release's own DOI
([`10.5281/zenodo.24484034`](https://doi.org/10.5281/zenodo.24484034) for v1.5.0).

## 📄 License & disclaimer

MIT © Zoltán Dul. Bundled Roboto font under Apache-2.0 (see [`LICENSE`](LICENSE)).

> **Medical disclaimer:** research/demonstration software only — **not** a certified medical device and **not** for clinical diagnosis, treatment planning, precise measurement or implant workflows.
