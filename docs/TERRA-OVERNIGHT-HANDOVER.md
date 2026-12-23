# TERRA Overnight Autonomous Hardening Handover

Branch: `polish/terra-overnight` (branched from `main` @ `d9e2137`). `main` and `origin/main` remain untouched at `d9e2137`. No merge, push, deployment, dependency install, or `package-lock.json` change was performed.

## Loaded skills

- `C:\Users\Skidig\.agents\skills\tdd\SKILL.md` (global TDD skill)
- `C:\Users\Skidig\.agents\skills\systematic-debugging\SKILL.md` (global systematic-debugging skill)
- Also loaded in Hermes via `skill_view`: `C:\Users\Skidig\AppData\Local\hermes\skills\software-development\test-driven-development\SKILL.md` and `C:\Users\Skidig\AppData\Local\hermes\skills\software-development\systematic-debugging\SKILL.md`
- `supabase` and `supabase-postgres-best-practices` were not loaded.

TDD was practiced without adding dependencies: a pure Node verification harness (`scripts/verify-release.mjs`, `node:*` built-ins + `zlib` only) was written first, run RED against the untouched code, then driven GREEN by the scoped fixes. `systematic-debugging` root-cause discipline was applied to the preview HTTP probe (see Notes).

## Commits (`main` @ `d9e2137` → `polish/terra-overnight`)

1. `693bd34` — `chore: add zero-dependency release verification script`
2. `8534695` — `chore: prune dead font and duplicate CSS, add SEO and deploy config`
3. `0e5bb2d` — `feat: add no-JS fallback, rAF scroll coalescing, and tabpanel focus`
4. Final commit on `polish/terra-overnight` — `docs: add overnight hardening handover` (this file)

Working tree is clean; `git diff main...HEAD --check` passes.

## Red → Green log

- **Batch 1 (RED after `npm run build`)**: `npm run verify:release` exited `1` with `2 passed, 7 failed`:
  - `[FAIL] F-04` `public/fonts/cormorant-garamond-latin.woff2` still present.
  - `[FAIL] F-10` 2 base `::selection` blocks found (dead duplicate override).
  - `[FAIL] F-01` `dist/index.html` contained no `<noscript>` block.
  - `[FAIL] F-02` missing `og:image:width`, `og:image:height`, `og:image:alt` (and `public/robots.txt` absent).
  - `[FAIL] F-11` `vercel.json` `framework` was `undefined`.
  - `[FAIL] F-08` `App.tsx` scroll/resize handler did not coalesce via `requestAnimationFrame`.
  - `[FAIL] F-12` Anatomy tabpanel missing `tabIndex={-1}`.
  - `[PASS] anchors` `7` anchors resolved (`#anatomy`, `#closing`, `#main-content`, `#materiality`, `#philosophy`, `#space`, `#top`).
  - `[PASS] manifest` desktop `96/96` frames `= 8,054,676 B`, mobile `48/48` frames `= 2,091,116 B`, exact; `public/` + `dist/` mirrors verified.
- **After Batch 2**: `6 passed, 3 failed` (F-01, F-08, F-12 remaining). Gate `typecheck && lint && build` passed.
- **Batch 3 (GREEN)**: `typecheck && lint && build && verify:release` all exited `0`; `verify:release` reported `9 passed, 0 failed, 9 total`.

## Dead-font grep proof

```
$ grep -rn "cormorant-garamond-latin" src index.html
(exit 1, no output — ZERO references)
$ git rm public/fonts/cormorant-garamond-latin.woff2
rm 'public/fonts/cormorant-garamond-latin.woff2'
```

The WOFF2 was deleted only after the zero-reference proof: `37,640 B` removed from `public/fonts/` and `dist/fonts/`.

## Rollbacks, blockers, notes

- **Rollbacks / blocked batches: none.** No batch reached the 3-strike limit; no committed work was reverted.
- Preview server hygiene: the standalone HTTP probe terminated its `npx vite preview --port 5189 --strictPort` process in `finally`; the long-running browser-probe server was killed and its remaining child process (`PID 18064` listener on `[::1]:5189`) was terminated with `taskkill /T /F`. Port `5189` is closed (verified).
- `vite preview` SPA fallback behavior (root-cause finding, not a code defect): missing asset paths return `200 text/html` (`index.html`, `4,244 B`) for a generic `Accept: */*` request. A realistic `Accept: font/woff2` font request returns a real `404` with `0 B` (confirmed). Live Vercel response behavior remains to be checked on an authorized preview/deployment.

## Final verification (real outputs)

`npm run typecheck`, `npm run lint`, `npm run build`, `npm run verify:release` — all exit `0` on final tree.

```
dist/index.html                 4.24 kB │ gzip:   1.29 kB
dist/assets/index-CEhOqiuw.css 26.31 kB │ gzip:   5.53 kB
dist/assets/index-DQlKshkC.js  398.11 kB │ gzip: 132.99 kB
```

`verify:release` (exact `zlib` gzip level 9):

| Artifact | Baseline (RED) | Final (GREEN) | Delta |
| --- | ---: | ---: | ---: |
| JS raw | 397,923 B | 398,111 B | +188 B |
| JS gzip-9 | 132,601 B | 132,665 B | +64 B |
| CSS raw | 24,791 B | 26,308 B | +1,517 B |
| CSS gzip-9 | 5,339 B | 5,508 B | +169 B |
| `dist/` files | 189 | 189 | 0 (font −1, robots.txt +1) |
| `dist/` total bytes | 15,673,893 B | 15,639,962 B | −33,931 B |

`dist/` total delta composition: `−37,640` dead font + `23` `robots.txt` + `1,981` `index.html` + `1,517` CSS + `188` JS = `−33,931 B`. No raster, icon, AVIF, or Blender `v2-004b` assets changed (`public/anatomy-sequence/v2-004b` diff vs `main` is empty; manifest byte totals match exactly).

### Preview HTTP probe (`npx vite preview --port 5189 --strictPort`)

- `GET /` → `200`, `4,244 B`, `text/html`
- `GET /robots.txt` → `200`, `23 B`, `text/plain`
- `GET /images/hero.webp` → `200`, `159,428 B`, `image/webp`
- `GET /anatomy-sequence/v2-004b/manifest.json` → `200`, `14,932 B`, `application/json` (actual manifest path per `src/anatomy/sequences.ts`)
- `GET /fonts/cormorant-garamond-latin.woff2` (`Accept: font/woff2`) → `404`, `0 B`

### Local browser probes (headless Chromium, built `dist/` on the preview server)

- **Horizontal overflow**: `375×812`, `1024×768`, `1440×900`, `3440×1440` → `overflowX: false` at every viewport (`documentElement.scrollWidth === clientWidth`: `360`, `1009`, `1425`, `3425`; classic 15 px scrollbar deducted from `innerWidth`).
- **JS-disabled fallback**: `Emulation.setScriptExecutionDisabled` on the built site rendered the `<noscript>` DOM/AX tree — heading `Architecture, distilled.`, poster `/images/hero.webp` with descriptive alt, links `Philosophy / Materiality / Anatomy / Space / Pavilion`, caption, and note; screenshot visually confirmed styled, readable layout (no unstyled HTML, no horizontal overflow). Full interactive React app does not render, as expected.
- **`#closing` dark-header trigger** (`1440×900`, `headerHeight = 65`, threshold `81`): `closingTop 92.64` → `is-on-dark: false` (header `rgb(245, 244, 240)` / `rgb(23, 26, 24)`); `closingTop 76.64` → `is-on-dark: true` (header `rgb(23, 26, 24)` / `rgb(245, 244, 240)`); `closingTop 140.64` → back to `false`. `requestAnimationFrame` confirmed active (`visibilityState: visible`, two-frame delta `8.8 ms`).
- **F-06 `.hero-headline` at `1024×768`**: `white-space: nowrap` active (desktop `>= 64rem`), `font-size 59.392px`, letter-spacing `-2.2569px`; text bounding width `548.11 px` inside `.hero-title-block` `555.31 px` → `7.20 px` spare; `.hero-aside` starts at `641.39 px` → `47.20 px` gap; no overlap, no document overflow. For context: `1440×900` text `770.81` vs column `796.09` (`25.28 px` spare), `3440×1440` `775.25` vs `846.13` (`70.88 px` spare); `375×812` uses normal wrapping (`38px` font, `211.45 px` text width). Breakpoint was **not** changed; visual review at `1024px`/`1280px` remains owner-gated.

### F-12 eyebrow contrast (pure Node WCAG 2.x sRGB math)

`--color-timber-deep` is `#6b543f` (`relative luminance 0.098253`); `--color-ivory` `#f5f4f0` (`0.904051`).

| Pair | Ratio | AA normal (≥4.5) | AA large (≥3.0) |
| --- | ---: | --- | --- |
| `#6b543f` on ivory `#f5f4f0` | **6.4353:1** | PASS | PASS |
| `#6b543f` on white `#ffffff` | 7.0825:1 | PASS | PASS |
| `#6b543f` on stone `#ebe7dc` | 5.7322:1 | PASS | PASS |
| `#6b543f` on charcoal `#171a18` | 2.4763:1 | FAIL | FAIL |

Section eyebrows use `--color-timber-deep` on ivory/white/stone (all PASS AA normal for 12 px bold text); the dark closing eyebrow uses `.eyebrow-on-dark` (`#b89d82` on `#171a18`), which computes to `6.8343:1` (PASS). `--color-ink-muted #4a4e4b` on ivory/white is `7.6861:1` / `8.4591:1` (PASS).

## Batch 4 — V1 legacy readiness (read-only audit)

Legacy V1 files inspected: `src/SceneViewport.tsx`, `src/VillaBlockout.tsx`, `src/TropicalLandscape.tsx`, `src/VillaMaterials.ts`, `src/cinematicCamera.ts` (plus V1-only `src/content/editorial.ts`).

- Imports stay inside the legacy cluster (`three`, `@react-three/fiber`, `@react-three/drei`, `three-stdlib` types, `gsap`, and each other). Active V3 code (`src/main.tsx` → `src/App.tsx` → anatomy/content/lib modules) has **ZERO** imports from any of these files.
- Production bundle scan (`dist/assets/index-DQlKshkC.js`): `SceneViewport`, `VillaBlockout`, `TropicalLandscape`, `VillaMaterials`, `cinematicCamera`, `WebGLRenderer`, `THREE.WebGL`, `@react-three`, and `OrbitControls` are all **absent**.
- `package.json` still declares `three`, `@react-three/fiber`, `@react-three/drei`, and dev `@types/three`; removal would require an npm install / lockfile update and was intentionally not performed. No legacy files were deleted, archived, or modified.

## Morning owner checklist

- [ ] Review `git log main..polish/terra-overnight` / `git diff main...HEAD`; authorize merge, push, Vercel preview/deploy, or further edits. Nothing has been pushed or deployed.
- [ ] **F-06 visual review:** inspect `.hero-headline` at `1024px` and `1280px` before changing the `64rem` nowrap breakpoint; at `1024px` the text has only `7.20 px` spare, and the breakpoint/hero crop were intentionally untouched.
- [ ] **Owner media/tuning decisions (not modified):** dedicated `1200×630` OG crop (currently `hero.webp` `1376×768` with accurate width/height/alt metadata), `apple-touch-icon` / raster OG / `material-glass` AVIF creation, `v2-004b` Blender master assets, `LENIS_LERP`, anatomy `tau`, runway `px` heights, and hero `object-position` crops. `v2-004b` frame totals were re-verified byte-exact (`8,054,676 B` / `2,091,116 B`).
- [ ] **Deploy validation after authorization:** confirm Vercel honors `framework: vite` + `outputDirectory: dist`, cache headers, `robots.txt`, and missing-font `404` on a Preview deployment (local `vite preview` SPA fallback masks missing paths as `200 text/html` for generic `Accept`).
- [ ] **V1 cleanup (future, separate approval):** remove the 5 legacy V1 files + `src/content/editorial.ts` (V1-only copy), prune V1-only CSS if any, remove `three` / `@react-three/fiber` / `@react-three/drei` / `@types/three` with an authorized npm install + lockfile refresh, then re-run `verify:release` and browser smoke checks.
- [ ] **Pending real-device checks:** physical iOS Safari / Android Chrome touch + decoding and live Core Web Vitals remain unverified in this environment; add a sitemap only if a sitemap file is later created (`robots.txt` intentionally omits `Sitemap:`).
