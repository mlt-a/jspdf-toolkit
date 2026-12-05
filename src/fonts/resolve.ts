import type { Font, jsPDF } from 'jspdf';

import { ASCENT_RATIO, DESCENT_RATIO } from '../core/constants';
import type { FontFallbacks, FontStyle } from './types';

/** Faces declared to fall back on purpose, by lowercase family name: what `resolveFace` takes to stay silent. */
export type ExpectedFaces = ReadonlyMap<string, ReadonlySet<FontStyle>>;

/** The `fontFallbacks` option, indexed for `resolveFace`: family names lowercased, a family listed twice merged. */
export function expectedFaces(fallbacks: FontFallbacks | undefined): ExpectedFaces {
  const expected = new Map<string, Set<FontStyle>>();
  for (const [family, styles] of Object.entries(fallbacks ?? {})) {
    const key = family.toLowerCase();
    const known = expected.get(key) ?? new Set<FontStyle>();
    for (const style of styles) known.add(style);
    expected.set(key, known);
  }
  return expected;
}

interface FontListCache {
  list: Record<string, string[]> | null;
}

const caches = new WeakMap<jsPDF, FontListCache>();

/**
 * The font list of `doc`, rebuilt only after jsPDF has published `addFont`. Every route that registers a face,
 * `registerFonts` or a direct `doc.addFont`, goes through that event, so a face added later is still seen.
 */
function fontList(doc: jsPDF): Record<string, string[]> {
  let cache = caches.get(doc);
  if (cache === undefined) {
    const created: FontListCache = { list: null };
    doc.internal.events.subscribe('addFont', () => {
      created.list = null;
    });
    caches.set(doc, created);
    cache = created;
  }
  cache.list ??= doc.getFontList();
  return cache.list;
}

/** The registered family names of `doc`, built-in ones included. */
export function fontFamilies(doc: jsPDF): string[] {
  return Object.keys(fontList(doc));
}

function facesOf(doc: jsPDF, family: string): readonly string[] {
  const fonts = fontList(doc);
  // Own keys only: a family named `constructor` is no registered one.
  const own = (key: string) => (Object.hasOwn(fonts, key) ? fonts[key] : undefined);
  return own(family) ?? own(family.toLowerCase()) ?? [];
}

/** Whether `family` has at least one registered face, built-in fonts included. */
export function hasFamily(doc: jsPDF, family: string): boolean {
  return facesOf(doc, family).length > 0;
}

/** Whether `family` has a registered `style` face, built-in fonts included: what `resolveFace` would not replace. */
export function hasFace(doc: jsPDF, family: string, style: FontStyle): boolean {
  return facesOf(doc, family).includes(style);
}

/**
 * The registered face of `family` closest to `style`: italic falls back to normal, bold italic to bold, bold
 * to normal. jsPDF would otherwise throw on a family without that face, such as Inter without its italic file.
 * `onWarn` receives one message per fallback taken, except for a face `expected` lists for the family (see
 * `fontFallbacks`): that step is taken in silence, and each step is judged on its own face. `italic` listed also
 * covers `bolditalic`; `bold` does not cover it, nor does `bolditalic` cover `bold`.
 */
export function resolveFace(
  doc: jsPDF,
  family: string,
  style: FontStyle,
  onWarn: (message: string) => void,
  expected?: ExpectedFaces,
): FontStyle {
  if (style === 'normal' || hasFace(doc, family, style)) return style;

  const resolved = resolveFace(doc, family, style === 'bolditalic' ? 'bold' : 'normal', onWarn, expected);
  const declared = expected?.get(family.toLowerCase());
  // A family declared without italic lacks the bold italic too: one declaration, not two.
  if (declared?.has(style) || (style === 'bolditalic' && declared?.has('italic'))) return resolved;
  onWarn(
    style === 'italic'
      ? `Font family "${family}" has no italic face: italic text is drawn upright`
      : `Font family "${family}" has no ${style} face: drawn as ${resolved}`,
  );
  return resolved;
}

/**
 * Ascent and descent of the `style` face of `family`, as shares of the font size. A font file publishes its own
 * (jsPDF reads `ascender` and `decender` in thousandths of an em); a built-in font publishes none and takes the
 * ratios of the built-in blocks. Pass a face that exists: see `resolveFace`.
 */
export function fontMetrics(doc: jsPDF, family: string, style: FontStyle): { ascent: number; descent: number } {
  // jsPDF's `getFont` takes a family and a style; its typings omit them.
  const getFont = doc.getFont as unknown as (this: jsPDF, family: string, style: string) => Font;
  const { ascender, decender } = getFont.call(doc, family, style).metadata;
  if (typeof ascender !== 'number' || typeof decender !== 'number') {
    return { ascent: ASCENT_RATIO, descent: DESCENT_RATIO };
  }
  return { ascent: ascender / 1000, descent: Math.abs(decender) / 1000 };
}
