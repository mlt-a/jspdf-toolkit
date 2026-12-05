import { PT_TO_MM, TEXT_ALIGNS, lineHeightMm } from '../core/constants';
import type { TextAlign } from '../core/constants';
import type { DrawingContext } from '../core/context';
import {
  InvalidOptionError,
  POSITIVE,
  checkedNumber,
  checkedObject,
  checkedPoint,
  checkedText,
  optionalBoolean,
  optionalChoice,
  optionalNumber,
  unknownOption,
} from '../core/errors';
import { fontFamilies, fontMetrics, hasFamily } from '../fonts/resolve';
import { parseRichInline } from '../text/markup';
import { resolveOptionalColor } from '../theme/colors';
import type { ColorInput } from '../theme/types';
import { withDrawingState } from './drawing-state';
import type { FlowOptions, TextFlowRun } from './rich';
import { drawFlow, justifyFlow, layoutFlow } from './rich';
import { ELLIPSIS, longestStart } from './text-lines';
import { resolveFontStyle } from './text-style';
import type { TextStyle } from './text-style';
import { fontFace } from './text-style';

/** The font of a text box: any registered family, and the face asked of it. */
export interface TextBoxFont {
  /** A family registered with the `fonts` document option (or a built-in one), whatever the theme names. */
  family: string;
  /** Bold face, through `theme.typography.weights`. Default: `false`. */
  bold?: boolean;
  /** Italic style on top of the weight. Default: `false`. */
  italic?: boolean;
}

/** The alignments of a text box: the three of a line, and `'justify'`. */
export type TextBoxAlign = TextAlign | 'justify';

/** Where a block of lines sits in the `height` of a text box. */
export type TextBoxVAlign = 'top' | 'middle' | 'bottom';

const TEXT_BOX_VALIGNS = ['top', 'middle', 'bottom'] as const satisfies readonly TextBoxVAlign[];

const TEXT_BOX_ALIGNS = [...TEXT_ALIGNS, 'justify'] as const satisfies readonly TextBoxAlign[];

/** Options of `measureTextBox`: what decides where the text breaks and how tall it is. */
export interface TextBoxMeasureOptions {
  /**
   * Width (mm) of the box: the lines wrap to it, `charSpace` counted. Above 0. Default: none, so only `\n` breaks a
   * line, and the box is as wide as its widest line.
   */
  width?: number;
  /** Family, weight and slant of the text. */
  font: TextBoxFont;
  /** Font size (pt): a finite number above 0. */
  size: number;
  /** Distance between two baselines, as a multiple of `size`: a finite number above 0. Default: the theme `lineHeightFactor`. */
  lineHeight?: number;
  /** Space (pt) added after every letter: a finite number, negative to tighten. It counts in the wrap and the width. Default: 0. */
  charSpace?: number;
  /**
   * Alignment of the lines in the box. `'justify'` stretches the typed spaces of every line but the last one of each
   * paragraph (the end of the text, or the line before a `\n`), and the last line of a text cut by `ellipsis`; the
   * words keep their own face and `charSpace`. Default: `'left'`.
   */
  align?: TextBoxAlign;
  /** Most lines the box takes: an integer from 1. The rest of the text is cut. Default: no limit. */
  maxLines?: number;
  /** With `maxLines`: ends the last line in `…` when text was cut, the longest start that fits. Default: `false`. */
  ellipsis?: boolean;
  /** Reads `**bold**` and `*italic*` in the text as emphasis, as `richText` does, `\*` writing a star. Default: `false`. */
  markup?: boolean;
  /**
   * Height of the font's ascent above the baseline, as a share of `size`, to set the baseline in its line: a finite
   * number from 0. Default: the ascender the font file publishes; a built-in font takes the ascent the built-in
   * blocks use.
   */
  ascent?: number;
  /**
   * Depth of the font's descent below the baseline, as a share of `size`: a finite number from 0. Default: the
   * descender the font file publishes; a built-in font takes the descent the built-in blocks use.
   */
  descent?: number;
}

/** Options of `drawTextBox`: the options of `measureTextBox`, a position and a color. */
export interface TextBoxOptions extends TextBoxMeasureOptions {
  /** Left edge (mm) of the box, from the left of the page. */
  x: number;
  /** Top edge (mm) of the box, from the top of the page. */
  y: number;
  /** Text color: a palette token or a hex color. Default: the `text` color of the theme. */
  color?: ColorInput;
  /** Height (mm) of the box, above 0: the lines are placed in it as `valign` says, in one layout. Default: the box is as tall as its lines. */
  height?: number;
  /**
   * With `height`: where the block of lines sits in the box, `'top'`, `'middle'` or `'bottom'`. A block taller than
   * the box overflows the side it is not anchored to, both sides when `'middle'`. Setting it without `height` throws.
   * Default: `'top'`.
   */
  valign?: TextBoxVAlign;
}

/** What a text box takes: the same numbers from `measureTextBox` and from `drawTextBox`. */
export interface TextBoxMetrics {
  /** Height (mm) of the lines: `lineCount` times the distance between two baselines. 0 for no text. */
  height: number;
  /** Number of lines drawn, after `maxLines`. */
  lineCount: number;
  /** The text of each line as laid out: without markup, a space where words of two faces meet, `…` when cut. */
  lines: string[];
  /** Width (mm) of the widest line, `charSpace` between its letters but not after the last. */
  width: number;
}

type Layout = ReturnType<typeof justifyFlow>;
type Lines = Layout['lines'];

/** Everything `measureTextBox` and `drawTextBox` read, checked and resolved once so both agree. */
interface Resolved {
  runs: TextFlowRun[];
  /** Distance (mm) between two baselines. */
  lineHeight: number;
  /** Distance (mm) from the top of a line to its baseline: half the leading, as CSS sets it, and the ascent. */
  baseline: number;
  /** Width (mm) the lines wrap to: `undefined` for none. */
  width?: number;
  align: TextBoxAlign;
  maxLines?: number;
  ellipsis: boolean;
}

/** Checks the options both functions share, then resolves them. `options` is an object; `color` is the text color. */
function resolveTextBox(
  ctx: DrawingContext,
  what: string,
  value: string,
  options: TextBoxMeasureOptions,
  color: string,
): Resolved {
  checkedText(`${what} text`, value);
  const width = optionalNumber(`${what} width (mm)`, options.width, POSITIVE);
  const font = checkedObject(`${what} font`, options.font);
  const family = checkedText(`${what} font family`, font.family);
  if (!hasFamily(ctx.doc, family)) throw unknownOption(`${what} font family`, family, fontFamilies(ctx.doc));
  const bold = optionalBoolean(`${what} font bold`, font.bold) ?? false;
  const italic = optionalBoolean(`${what} font italic`, font.italic) ?? false;
  const size = checkedNumber(`${what} size (pt)`, options.size, POSITIVE);
  const factor =
    optionalNumber(`${what} lineHeight`, options.lineHeight, POSITIVE) ?? ctx.theme.typography.lineHeightFactor;
  const charSpace = optionalNumber(`${what} charSpace (pt)`, options.charSpace) ?? 0;
  const align = optionalChoice(`${what} align`, options.align, TEXT_BOX_ALIGNS) ?? 'left';
  const maxLines = optionalNumber(`${what} maxLines`, options.maxLines, { min: 1, integer: true });
  const ellipsis = optionalBoolean(`${what} ellipsis`, options.ellipsis) ?? false;
  const markup = optionalBoolean(`${what} markup`, options.markup) ?? false;
  const ascentShare = optionalNumber(`${what} ascent`, options.ascent, { min: 0 });
  const descentShare = optionalNumber(`${what} descent`, options.descent, { min: 0 });

  // One style per emphasis: `layoutFlow` merges what looks the same, and a face missing from the family warns once.
  const styles = new Map<number, TextStyle>();
  const styleOf = (extraBold: boolean | undefined, extraItalic: boolean | undefined): TextStyle => {
    const key = (extraBold ? 2 : 0) + (extraItalic ? 1 : 0);
    let style = styles.get(key);
    if (style === undefined) {
      const face = fontFace(ctx.theme.typography, bold || !!extraBold, italic || !!extraItalic);
      style = {
        family,
        size,
        color,
        charSpace: charSpace * PT_TO_MM,
        fontStyle: resolveFontStyle(ctx, family, face),
      };
      styles.set(key, style);
    }
    return style;
  };
  const plain = styleOf(false, false);
  let runs: TextFlowRun[] = [];
  if (value !== '') {
    runs = markup
      ? parseRichInline(value).map((run) => ({ text: run.text, style: styleOf(run.bold, run.italic) }))
      : [{ text: value, style: plain }];
  }

  const metrics = fontMetrics(ctx.doc, family, plain.fontStyle);
  const ascent = (ascentShare ?? metrics.ascent) * size * PT_TO_MM;
  const descent = (descentShare ?? metrics.descent) * size * PT_TO_MM;
  const lineHeight = lineHeightMm(size, factor);
  return {
    runs,
    lineHeight,
    baseline: (lineHeight - (ascent + descent)) / 2 + ascent,
    width,
    align,
    maxLines,
    ellipsis,
  };
}

const lineWidth = (line: Lines[number]): number => {
  const last = line.fragments.at(-1);
  return last === undefined ? 0 : last.x + last.width;
};

const lineText = (line: Lines[number]): string =>
  line.fragments.map((fragment, index) => (index > 0 && fragment.spaced ? ' ' : '') + fragment.text).join('');

/** The runs' first `count` characters, ended by `…` in the face of the last one kept: the start `maxLines` allows. */
function cutRuns(runs: TextFlowRun[], count: number): TextFlowRun[] {
  const kept: TextFlowRun[] = [];
  let left = count;
  for (const run of runs) {
    if (left <= 0) break;
    const text = run.text.slice(0, left);
    left -= text.length;
    kept.push({ ...run, text });
  }
  // A space before the `…` would show as a gap: the cut start loses its trailing spaces, even across runs.
  for (let last = kept.at(-1); last !== undefined; last = kept.at(-1)) {
    const text = last.text.trimEnd();
    if (text !== '') {
      kept[kept.length - 1] = { ...last, text };
      break;
    }
    kept.pop();
  }
  return [...kept, { text: ELLIPSIS, style: (kept.at(-1) ?? runs[0]).style }];
}

/** The layout of the longest start of the text whose `…` still leaves `maxLines` lines. */
function layoutWithEllipsis(
  ctx: DrawingContext,
  runs: TextFlowRun[],
  full: Layout,
  maxLines: number,
  flow: FlowOptions,
): Layout {
  const lettersOf = (line: Lines[number]) => lineText(line).replace(/\s/g, '').length;
  // No start reaches the last letter of line `maxLines + 1`: it alone would already take that many lines. A blank
  // line there holds no letter, so every letter before it may stay.
  let letters = full.lines.slice(0, maxLines + 1).reduce((sum, line) => sum + lettersOf(line), 0);
  const reach = lettersOf(full.lines[maxLines]) > 0 ? 1 : 0;
  const source = runs.map((run) => run.text).join('');
  let end = 0;
  while (letters > 0) if (!/\s/.test(source[end++])) letters--;

  // The halving keeps the last start that fit: the longest one, whose layout is the answer.
  let kept: Layout | undefined;
  const count = longestStart(end - reach, (start) => {
    const layout = layoutFlow(ctx, cutRuns(runs, start), flow);
    if (layout.lines.length > maxLines) return false;
    kept = layout;
    return true;
  });
  if (kept !== undefined) return kept;
  // Not even `…` fits a line (a box narrower than a glyph): it is cut like any other text, to `maxLines`.
  const alone = layoutFlow(ctx, cutRuns(runs, count), flow);
  return { ...alone, lines: alone.lines.slice(0, maxLines) };
}

/** The lines `resolved` makes of its runs: wrapped, cut to `maxLines`, then justified. */
function layoutLines(ctx: DrawingContext, resolved: Resolved): Lines {
  const { runs, lineHeight, width, maxLines } = resolved;
  if (runs.length === 0) return [];
  const flow = { width: width ?? Infinity, lineHeight };
  let layout = layoutFlow(ctx, runs, flow);
  if (maxLines !== undefined && layout.lines.length > maxLines) {
    layout = resolved.ellipsis
      ? layoutWithEllipsis(ctx, runs, layout, maxLines, flow)
      : { ...layout, lines: layout.lines.slice(0, maxLines) };
  }
  if (resolved.align !== 'justify') return layout.lines;
  // Without a width the lines stretch to the widest one.
  const room = width ?? Math.max(0, ...layout.lines.map(lineWidth));
  return justifyFlow(ctx, layout, { ...flow, width: room }).lines;
}

/** The lines of a box, each one moved to its alignment, and the metrics measured on their natural width. */
function layoutTextBox(ctx: DrawingContext, resolved: Resolved): { lines: Lines; metrics: TextBoxMetrics } {
  const { lineHeight, align } = resolved;
  const natural = layoutLines(ctx, resolved);
  const widths = natural.map(lineWidth);
  const width = resolved.width ?? Math.max(0, ...widths);
  const share = align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
  const lines =
    share === 0
      ? natural
      : natural.map((line, index) => {
          const offset = (width - widths[index]) * share;
          return { ...line, fragments: line.fragments.map((fragment) => ({ ...fragment, x: fragment.x + offset })) };
        });
  return {
    lines,
    metrics: {
      height: lines.length * lineHeight,
      lineCount: lines.length,
      lines: natural.map(lineText),
      width: Math.max(0, ...widths),
    },
  };
}

/**
 * Measures a block of text without drawing it: the height, the lines and the width `drawTextBox` gives the same
 * text and options (`x`, `y`, `color`, `height` and `valign` aside). Without a `width`, only `\n` breaks a line, and the
 * width measured is the widest line: the size of a label, with no width to guess. Throws an `InvalidOptionError` for a text that is no string, a number
 * option that is not a finite number in its range, a font family that is not registered, an `align` it does not take,
 * or a flag that is no boolean, before anything is measured.
 *
 * @example
 * ```ts
 * import { measureTextBox } from '@mlt-a/jspdf-toolkit';
 *
 * const { height, lineCount } = measureTextBox(doc, 'A **bold** claim, set to the point.', {
 *   width: 60,
 *   font: { family: doc.theme.typography.fontFamily },
 *   size: 11,
 *   lineHeight: 1.5,
 *   markup: true,
 * });
 *
 * // No width: the label is as wide as it is, to size what goes around it.
 * const label = measureTextBox(doc, 'QUARTERLY REVIEW', {
 *   font: { family: doc.theme.typography.fontFamily, bold: true },
 *   size: 7,
 *   charSpace: 1.2,
 * });
 * const pillWidth = label.width + 6;
 * ```
 */
export function measureTextBox(ctx: DrawingContext, text: string, options: TextBoxMeasureOptions): TextBoxMetrics {
  const what = 'measureTextBox';
  const resolved = resolveTextBox(ctx, what, text, checkedObject(what, options), ctx.theme.colors.text);
  return layoutTextBox(ctx, resolved).metrics;
}

/**
 * Draws a block of text at a position, `y` at the top of its first line, and returns its metrics. The family is any
 * registered one, the size is in points, and a line sits in its line height as CSS sets it: the baseline is
 * `(lineHeight × size − (ascent + descent)) / 2 + ascent` under the top of the line, so a position read off a web
 * page carries over. `\n` breaks a line. With `markup`, `**bold**` and `*italic*` are set inline in the same flow as
 * `richText`. Moves neither the position nor the page, and leaves the font, colors and fill as it found them.
 * `measureTextBox` gives the same metrics without drawing. With a `height`, the block of lines sits in that box as
 * `valign` says, in one layout. Without a `width`, only `\n` breaks a line, and `align` works within the widest line.
 * Throws an `InvalidOptionError` like it, and for a position that is not a finite number, a `height` that is not above
 * 0, a `valign` that is none of the three, or a `valign` set without a `height`; an `InvalidColorError` for a color that is neither a palette token nor a hex color.
 *
 * @example
 * ```ts
 * import { drawTextBox } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * const { height } = drawTextBox(doc, 'A **bold** claim,\nset to the point.', {
 *   x: doc.margins.left,
 *   y,
 *   width: 60,
 *   font: { family: doc.theme.typography.fontFamily },
 *   size: 11,
 *   lineHeight: 1.5,
 *   charSpace: 0.2,
 *   markup: true,
 *   color: 'primary',
 * });
 * doc.endBlock(y + height);
 *
 * // A label centered in a 10 mm tall bar, in one call.
 * drawTextBox(doc, 'QUARTERLY REVIEW', {
 *   x: doc.margins.left,
 *   y: doc.getYPos(),
 *   width: 60,
 *   height: 10,
 *   valign: 'middle',
 *   align: 'center',
 *   font: { family: doc.theme.typography.fontFamily, bold: true },
 *   size: 7,
 *   charSpace: 1.2,
 * });
 * ```
 */
export function drawTextBox(ctx: DrawingContext, text: string, options: TextBoxOptions): TextBoxMetrics {
  const what = 'drawTextBox';
  const { x, y } = checkedPoint(what, options);
  const height = optionalNumber(`${what} height (mm)`, options.height, POSITIVE);
  const valign = optionalChoice(`${what} valign`, options.valign, TEXT_BOX_VALIGNS);
  if (valign !== undefined && height === undefined) {
    throw new InvalidOptionError(`Invalid ${what} valign: ${valign} — must be set together with a height`);
  }
  const color = resolveOptionalColor(ctx.theme, options.color, 'text');
  const resolved = resolveTextBox(ctx, what, text, options, color);
  const { lines, metrics } = layoutTextBox(ctx, resolved);
  // The block sits in its box in one layout: the free room above it is none, half or all of what the lines leave.
  const free = height === undefined ? 0 : height - metrics.height;
  const top = y + (valign === 'middle' ? free / 2 : valign === 'bottom' ? free : 0);
  withDrawingState(ctx, () => drawFlow(ctx, { lines, height: metrics.height }, x, top, resolved.baseline));
  return metrics;
}
