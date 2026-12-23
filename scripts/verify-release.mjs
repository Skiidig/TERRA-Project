#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEXT_SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|css|html|json)$/
const results = []

function abs(rel) {
  return path.join(ROOT, rel)
}

function exists(rel) {
  return fs.existsSync(abs(rel))
}

function readText(rel) {
  return fs.readFileSync(abs(rel), 'utf8')
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function check(id, label, fn) {
  try {
    const detail = fn()
    results.push({ id, label, ok: true, detail: detail ?? '' })
  } catch (error) {
    results.push({
      id,
      label,
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    })
  }
}

function walkFiles(dir) {
  const base = path.isAbsolute(dir) ? dir : abs(dir)
  if (!fs.existsSync(base)) return []
  const out = []
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    const full = path.join(base, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

function relPath(file) {
  return path.relative(ROOT, file).replaceAll('\\', '/')
}

function countMatches(text, regex) {
  return (text.match(regex) ?? []).length
}

function findTokenHits(files, token) {
  const hits = []
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    if (!text.includes(token)) continue
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.includes(token)) hits.push(`${relPath(file)}:${index + 1}`)
    })
  }
  return hits
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findMeta(html, attr, value) {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? []
  const attrPattern = new RegExp(`\\b${attr}\\s*=\\s*["']${escapeRegex(value)}["']`, 'i')
  for (const tag of tags) {
    if (!attrPattern.test(tag)) continue
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)
    return content ? content[1] : ''
  }
  return null
}

function findCanonical(html) {
  const tags = html.match(/<link\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    if (!/\brel\s*=\s*["']canonical["']/i.test(tag)) continue
    const href = tag.match(/\bhref\s*=\s*["']([^"']*)["']/i)
    return href ? href[1] : ''
  }
  return null
}

// F-04 — Dead font guard
check('F-04', 'Dead font guard (absent in public/dist, zero references in src/index.html)', () => {
  const publicFont = 'public/fonts/cormorant-garamond-latin.woff2'
  const distFont = 'dist/fonts/cormorant-garamond-latin.woff2'
  assert(!exists(publicFont), `unused font still present: ${publicFont}`)
  assert(!exists(distFont), `unused font still emitted: ${distFont}`)

  const scanFiles = walkFiles('src').filter((file) => TEXT_SOURCE_EXT.test(file))
  scanFiles.push(abs('index.html'))
  const hits = findTokenHits(scanFiles, 'cormorant-garamond-latin')
  assert(
    hits.length === 0,
    `found ${hits.length} reference(s) to cormorant-garamond-latin: ${hits.join(', ')}`,
  )
  return 'font absent in public/ and dist/; 0 references in src/ and index.html'
})

// F-10 — Duplicate CSS guard
check('F-10', 'Duplicate ::selection CSS guard', () => {
  const css = readText('src/style.css')
  const baseBlocks = countMatches(css, /^::selection\s*\{/gm)
  const charcoalOverrides = countMatches(css, /\.section-charcoal\s+::selection/g)
  const footerOverrides = countMatches(css, /\.site-footer\s+::selection/g)
  assert(
    baseBlocks === 1,
    `expected exactly 1 base ::selection block, found ${baseBlocks} (dead duplicate override)`,
  )
  assert(
    charcoalOverrides === 1 && footerOverrides === 1,
    `expected 1 dark ::selection override each, found .section-charcoal=${charcoalOverrides}, .site-footer=${footerOverrides}`,
  )
  return `1 base ::selection block + 1 charcoal/footer override (${countMatches(css, /::selection/g)} selector tokens)`
})

// F-01 — No-JS fallback
check('F-01', 'No-JS <noscript> fallback in dist/index.html', () => {
  assert(exists('dist/index.html'), 'dist/index.html missing — run npm run build first')
  const html = readText('dist/index.html')
  const match = html.match(/<noscript\b[^>]*>([\s\S]*?)<\/noscript>/i)
  assert(match, 'dist/index.html contains no <noscript> block')
  const content = match[1]

  const heading = content.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)
  const headingText = heading ? heading[1].replace(/<[^>]+>/g, '').trim() : ''
  assert(headingText.length > 0, '<noscript> is missing a non-empty heading')

  const imgTag = content.match(/<img\b[^>]*>/i)
  assert(imgTag, '<noscript> is missing a poster <img>')
  const srcMatch = imgTag[0].match(/\bsrc\s*=\s*["']([^"']+)["']/i)
  assert(srcMatch, '<noscript> poster <img> has no src')
  const posterSrc = srcMatch[1]
  const posterPublicPath = posterSrc.startsWith('/') ? `public${posterSrc}` : `public/${posterSrc}`
  assert(exists(posterPublicPath), `<noscript> poster asset missing: ${posterPublicPath}`)

  for (const anchor of ['philosophy', 'materiality', 'anatomy', 'closing']) {
    assert(
      new RegExp(`href\\s*=\\s*["']#${anchor}["']`, 'i').test(content),
      `<noscript> missing section anchor #${anchor}`,
    )
  }
  return `heading "${headingText}" + poster ${posterSrc} + anchors #philosophy #materiality #anatomy #closing present`
})

// F-02 / F-11 — SEO metadata, robots.txt and sitemap integrity
check('F-02', 'SEO metadata + robots.txt present without missing sitemap reference', () => {
  assert(exists('dist/index.html'), 'dist/index.html missing — run npm run build first')
  const html = readText('dist/index.html')
  const issues = []

  const ogUrl = findMeta(html, 'property', 'og:url')
  if (!ogUrl || !ogUrl.startsWith('https://')) issues.push('og:url')
  const canonical = findCanonical(html)
  if (!canonical || !canonical.startsWith('https://')) issues.push('canonical')
  const ogImage = findMeta(html, 'property', 'og:image')
  if (!ogImage) issues.push('og:image')
  const ogWidth = findMeta(html, 'property', 'og:image:width')
  if (ogWidth !== '1376') issues.push(`og:image:width (expected 1376, got ${ogWidth ?? 'missing'})`)
  const ogHeight = findMeta(html, 'property', 'og:image:height')
  if (ogHeight !== '768') issues.push(`og:image:height (expected 768, got ${ogHeight ?? 'missing'})`)
  const ogAlt = findMeta(html, 'property', 'og:image:alt')
  if (!ogAlt || ogAlt.trim().length < 20) issues.push('og:image:alt')
  const twitterCard = findMeta(html, 'name', 'twitter:card')
  if (!twitterCard) issues.push('twitter:card')
  assert(issues.length === 0, `missing/invalid SEO tags: ${issues.join(', ')}`)

  for (const robots of ['public/robots.txt', 'dist/robots.txt']) {
    assert(exists(robots), `${robots} missing`)
    const body = readText(robots)
    assert(body.trim().length > 0, `${robots} is empty`)
    assert(/^\s*User-agent\s*:/im.test(body), `${robots} missing User-agent directive`)
    const sitemaps = [...body.matchAll(/^\s*Sitemap\s*:\s*(\S+)\s*$/gim)].map((m) => m[1])
    for (const sitemap of sitemaps) {
      const pathPart = sitemap.replace(/^https?:\/\/[^/]+\//, '').replace(/^\//, '')
      assert(
        exists(`public/${pathPart}`) && exists(`dist/${pathPart}`),
        `${robots} references missing sitemap: ${sitemap}`,
      )
    }
  }
  return `og:url, canonical, og:image (${ogWidth}x${ogHeight} + alt), twitter:card present; robots.txt present in public/ + dist/ without missing sitemap reference`
})

// F-11 — Deploy config guard
check('F-11', 'Deploy config guard (vercel.json)', () => {
  let config
  try {
    config = JSON.parse(readText('vercel.json'))
  } catch (error) {
    throw new Error(
      `vercel.json invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  assert(
    config.framework === 'vite',
    `vercel.json framework expected "vite", got ${JSON.stringify(config.framework)}`,
  )
  assert(
    config.outputDirectory === 'dist',
    `vercel.json outputDirectory expected "dist", got ${JSON.stringify(config.outputDirectory)}`,
  )

  const expectedHeaders = new Map([
    ['/anatomy-sequence/v2-004b/(.*)', 'public, max-age=31536000, immutable'],
    ['/images/(.*)', 'public, max-age=3600, stale-while-revalidate=86400'],
    ['/fonts/(.*)', 'public, max-age=86400, stale-while-revalidate=604800'],
  ])
  const headers = Array.isArray(config.headers) ? config.headers : []
  for (const [source, expected] of expectedHeaders) {
    const rule = headers.find((entry) => entry?.source === source)
    assert(rule, `vercel.json missing header rule for ${source}`)
    const cacheControl = rule.headers?.find(
      (header) => typeof header?.key === 'string' && header.key.toLowerCase() === 'cache-control',
    )
    assert(
      cacheControl && cacheControl.value === expected,
      `vercel.json Cache-Control mismatch for ${source}: expected "${expected}", got ${JSON.stringify(cacheControl?.value)}`,
    )
  }
  return `framework=vite, outputDirectory=dist, ${expectedHeaders.size} cache header rules preserved`
})

// F-08 — Scroll/resize rAF coalescing guard
check('F-08', 'App scroll/resize rAF coalescing with cancelAnimationFrame cleanup', () => {
  const app = readText('src/App.tsx')
  const scrollIdx = app.indexOf("addEventListener('scroll'")
  assert(scrollIdx !== -1, 'scroll listener not found in src/App.tsx')
  const effectStart = app.lastIndexOf('useEffect(() => {', scrollIdx)
  assert(effectStart !== -1, 'scroll listener is not inside a useEffect block')
  const effectEnd = app.indexOf('  }, [])', scrollIdx)
  assert(effectEnd !== -1, 'could not locate scroll effect cleanup boundary')
  const block = app.slice(effectStart, effectEnd)

  assert(block.includes("addEventListener('resize'"), 'resize listener missing from scroll effect')
  assert(/\brequestAnimationFrame\s*\(/.test(block), 'scroll/resize handler does not coalesce via requestAnimationFrame')
  assert(/\bcancelAnimationFrame\s*\(/.test(block), 'cleanup does not call cancelAnimationFrame')
  assert(/y\s*>\s*24\b/.test(block), 'scrolled threshold "y > 24" was not preserved')
  assert(
    /headerHeight\s*\+\s*16\b/.test(block),
    '#closing dark-lead threshold "headerHeight + 16" was not preserved',
  )
  return 'scroll/resize coalesced via requestAnimationFrame + cancelAnimationFrame cleanup; thresholds y > 24 and headerHeight + 16 preserved'
})

// F-12 — Tabpanel focusability
check('F-12', 'Anatomy tabpanel focusability (tabIndex={-1})', () => {
  const source = readText('src/anatomy/DesignAnatomySection.tsx')
  const roleIdx = source.indexOf('role="tabpanel"')
  assert(roleIdx !== -1, 'role="tabpanel" not found in DesignAnatomySection.tsx')
  const tagStart = source.lastIndexOf('<div', roleIdx)
  const tagEnd = source.indexOf('>', roleIdx)
  assert(tagStart !== -1 && tagEnd !== -1, 'could not isolate tabpanel opening tag')
  const tag = source.slice(tagStart, tagEnd + 1)
  assert(/tabIndex\s*=\s*\{\s*-1\s*\}/.test(tag), 'tabpanel is missing tabIndex={-1}')
  return 'tabpanel opening tag includes tabIndex={-1}'
})

// Anchor resolution across src/
check('anchors', 'All #anchor links in src/ resolve to rendered section IDs', () => {
  const sourceFiles = walkFiles('src').filter((file) => TEXT_SOURCE_EXT.test(file))
  const anchors = new Set()
  const ids = new Set()

  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, 'utf8')
    for (const match of text.matchAll(/href\s*=\s*["']#([A-Za-z][\w-]*)["']/g)) anchors.add(match[1])
    for (const match of text.matchAll(/href\s*=\s*\{\s*["'`]#([A-Za-z][\w-]*)["'`]\s*\}/g)) anchors.add(match[1])
    for (const match of text.matchAll(/ctaHref\s*:\s*["']#([A-Za-z][\w-]*)["']/g)) anchors.add(match[1])
    for (const match of text.matchAll(/\bid\s*=\s*["']([A-Za-z][\w-]*)["']/g)) ids.add(match[1])
  }

  const navSource = readText('src/content/v2Content.ts')
  const navMatch = navSource.match(/export const navigationItems[^=]*=\s*\[([\s\S]*?)\]/)
  assert(navMatch, 'could not parse navigationItems from src/content/v2Content.ts')
  const navIds = [...navMatch[1].matchAll(/\bid\s*:\s*['"]([A-Za-z][\w-]*)['"]/g)].map((m) => m[1])
  assert(navIds.length > 0, 'navigationItems contains no ids')
  for (const id of navIds) anchors.add(id)

  const unresolved = [...anchors].filter((anchor) => !ids.has(anchor)).sort()
  assert(
    unresolved.length === 0,
    `unresolved anchors: ${unresolved.map((anchor) => `#${anchor}`).join(', ')}`,
  )
  const sorted = [...anchors].sort().map((anchor) => `#${anchor}`)
  return `${anchors.size} anchors resolved (${sorted.join(', ')})`
})

// Anatomy manifest & untouched master frame integrity
check('manifest', 'Anatomy v2-004b manifest + desktop/mobile frame byte integrity', () => {
  const manifestPath = 'public/anatomy-sequence/v2-004b/manifest.json'
  assert(exists(manifestPath), `${manifestPath} missing`)
  const manifest = JSON.parse(readText(manifestPath))
  const expectations = [
    { id: 'desktop', frames: 96, totalBytes: 8054676 },
    { id: 'mobile', frames: 48, totalBytes: 2091116 },
  ]
  const notes = []

  for (const expectation of expectations) {
    const variant = manifest.variants?.[expectation.id]
    assert(variant, `manifest missing variant ${expectation.id}`)
    assert(
      variant.frameCount === expectation.frames,
      `${expectation.id} frameCount expected ${expectation.frames}, got ${variant.frameCount}`,
    )
    assert(
      Array.isArray(variant.frames) && variant.frames.length === expectation.frames,
      `${expectation.id} frames.length expected ${expectation.frames}, got ${variant.frames?.length}`,
    )
    assert(
      variant.totalBytes === expectation.totalBytes,
      `${expectation.id} manifest totalBytes expected ${expectation.totalBytes}, got ${variant.totalBytes}`,
    )

    let total = 0
    for (const [index, frame] of variant.frames.entries()) {
      assert(
        typeof frame.url === 'string' &&
          frame.url.startsWith(`/anatomy-sequence/v2-004b/${expectation.id}/`),
        `${expectation.id}[${index}] unexpected url ${JSON.stringify(frame.url)}`,
      )
      const publicFile = `public${frame.url}`
      assert(exists(publicFile), `${publicFile} missing`)
      const publicSize = fs.statSync(abs(publicFile)).size
      assert(
        publicSize === frame.bytes,
        `${publicFile} size ${publicSize} != manifest bytes ${frame.bytes}`,
      )
      const distFile = `dist${frame.url}`
      assert(exists(distFile), `${distFile} missing — run npm run build first`)
      const distSize = fs.statSync(abs(distFile)).size
      assert(
        distSize === frame.bytes,
        `${distFile} size ${distSize} != manifest bytes ${frame.bytes}`,
      )
      total += publicSize
    }
    assert(
      total === expectation.totalBytes,
      `${expectation.id} summed frame bytes ${total} != expected ${expectation.totalBytes}`,
    )
    notes.push(`${expectation.id} ${variant.frames.length}/${expectation.frames} frames = ${total} B exact`)
  }
  return `${notes.join('; ')}; public/ + dist/ mirrors verified`
})

// Report
const passed = results.filter((result) => result.ok).length
const failed = results.length - passed
for (const result of results) {
  process.stdout.write(`${result.ok ? '[PASS]' : '[FAIL]'} ${result.id} — ${result.label}\n`)
  process.stdout.write(`       ${result.detail}\n`)
}
process.stdout.write(`\nChecks: ${passed} passed, ${failed} failed, ${results.length} total\n`)

// dist/ size report
process.stdout.write('\ndist/ bundle report\n')
if (exists('dist')) {
  const distFiles = walkFiles('dist')
  const jsFiles = distFiles.filter((file) => file.endsWith('.js'))
  const cssFiles = distFiles.filter((file) => file.endsWith('.css'))
  const summarize = (label, files) => {
    if (files.length === 0) {
      process.stdout.write(`  ${label}: 0 files\n`)
      return
    }
    let rawTotal = 0
    let gzipTotal = 0
    for (const file of files) {
      const bytes = fs.readFileSync(file)
      const raw = bytes.length
      const gzip9 = zlib.gzipSync(bytes, { level: 9 }).length
      rawTotal += raw
      gzipTotal += gzip9
      process.stdout.write(
        `  ${label} ${relPath(file)}: raw=${raw} B gzip-9=${gzip9} B\n`,
      )
    }
    process.stdout.write(
      `  ${label} TOTAL (${files.length} file${files.length === 1 ? '' : 's'}): raw=${rawTotal} B gzip-9=${gzipTotal} B\n`,
    )
  }
  summarize('JS', jsFiles)
  summarize('CSS', cssFiles)
  process.stdout.write(`  dist/ file count: ${distFiles.length}\n`)
} else {
  process.stdout.write('  dist/ not found — run npm run build first\n')
}

process.exitCode = failed > 0 ? 1 : 0
