import { PT_TO_MM, ascentMm, descentMm, lineHeightMm } from '../core/constants';
import type { DrawingContext } from '../core/context';
import {
  POSITIVE,
  checkedNumber,
  checkedObject,
  checkedText,
  optionalBoolean,
  optionalChoice,
  optionalNumber,
  unknownOption,
} from '../core/errors';
import { hasFamily } from '../fonts/resolve';
import { parseRichInline } from '../text/markup';
import { resolveOptionalColor } from '../theme/colors';
import type { ColorInput } from '../theme/types';
import { withDrawingState } from './drawing-state';
import type { TextFlowRun } from './rich';
import { drawFlow, layoutAlignedFlow, layoutFlow } from './rich';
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
export type TextBoxAlign = 'left' | 'center' | 'right' | 'justify';

const TEXT_BOX_ALIGNS = ['left', 'center', 'right', 'justify'] as const satisfies readonly TextBoxAlign[];

/** Options of `measureTextBox`: what decides where the text breaks and how tall it is. */
export interface TextBoxMeasureOptions {
  /** Width (mm) of the box: the lines wrap to it, `charSpace` counted. Above 0. */
  width: number;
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
   * number from 0. Give the metrics of the font to place the text where a browser does. Default: the ascent the
   * built-in blocks use, 0.72.
   */
  ascent?: number;
  /** Depth of the font's descent below the baseline, as a share of `size`: a finite number from 0. Default: 0.22. */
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

type Lines = ReturnType<typeof layoutAlignedFlow>['lines'];

/** Everything `measureTextBox` and `drawTextBox` read, checked and resolved once so both agree. */
interface Resolved {
  runs: TextFlowRun[];
  /** Distance (mm) between two baselines. */
  lineHeight: number;
  /** Distance (mm) from the top of a line to its baseline: half the leading, as CSS sets it, and the ascent. */
  baseline: number;
  width: number;
  align: TextBoxAlign;
  charSpace: number;
  maxLines?: number;
  ellipsis: boolean;
}

const ELLIPSIS = '…';

function resolveTextBox(
  ctx: DrawingContext,
  what: string,
  value: string,
  options: TextBoxMeasureOptions & { color?: ColorInput },
): Resolved {
  checkedText(`${what} text`, value);
  checkedObject(what, options);
  const width = checkedNumber(`${what} width (mm)`, options.width, POSITIVE);
  const font = checkedObject(`${what} font`, options.font);
  const family = checkedText(`${what} font family`, font.family);
  if (!hasFamily(ctx.doc, family))
    throw unknownOption(`${what} font family`, family, Object.keys(ctx.doc.getFontList()));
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

  const lineHeight = lineHeightMm(size, factor);
  const ascent = ascentShare === undefined ? ascentMm(size) : ascentShare * size * PT_TO_MM;
  const descent = descentShare === undefined ? descentMm(size) : descentShare * size * PT_TO_MM;
  const base = {
    family,
    size,
    color: resolveOptionalColor(ctx.theme, options.color, 'text'),
    charSpace: charSpace * PT_TO_MM,
  };
  // One style per emphasis: `layoutFlow` merges what looks the same, and a face missing from the family warns once.
  const styleOf = (extraBold: boolean | undefined, extraItalic: boolean | undefined): TextStyle => ({
    ...base,
    fontStyle: resolveFontStyle(
      ctx,
      family,
      fontFace(ctx.theme.typography, bold || !!extraBold, italic || !!extraItalic),
    ),
  });
  let runs: TextFlowRun[] = [];
  if (value !== '') {
    runs = markup
      ? parseRichInline(value).map((run) => ({ text: run.text, style: styleOf(run.bold, run.italic) }))
      : [{ text: value, style: styleOf(false, false) }];
  }

  return {
    runs,
    lineHeight,
    baseline: (lineHeight - (ascent + descent)) / 2 + ascent,
    width,
    align,
    charSpace: base.charSpace,
    maxLines,
    ellipsis,
  };
}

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

/** The lines `resolved` makes of its runs: wrapped, justified, then cut to `maxLines`. */
function layoutLines(ctx: DrawingContext, resolved: Resolved): Lines {
  const { runs, lineHeight, width, maxLines } = resolved;
  if (runs.length === 0) return [];
  const flow = { width, lineHeight };
  const justify = resolved.align === 'justify';
  const full = layoutAlignedFlow(ctx, runs, flow, justify);
  if (maxLines === undefined || full.lines.length <= maxLines) return full.lines;
  if (!resolved.ellipsis) return full.lines.slice(0, maxLines);

  // The longest start whose `…` still leaves `maxLines` lines. More text never makes fewer lines, so halving finds it.
  let low = 0;
  let high = runs.reduce((sum, run) => sum + run.text.length, 0) - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (layoutFlow(ctx, cutRuns(runs, middle), flow).lines.length <= maxLines) low = middle;
    else high = middle - 1;
  }
  return layoutAlignedFlow(ctx, cutRuns(runs, low), flow, justify).lines;
}

const lineWidth = (line: Lines[number]): number => {
  const last = line.fragments.at(-1);
  return last === undefined ? 0 : last.x + last.width;
};

const lineText = (line: Lines[number]): string =>
  line.fragments.map((fragment, index) => (index > 0 && fragment.spaced ? ' ' : '') + fragment.text).join('');

function metricsOf(lines: Lines, lineHeight: number): TextBoxMetrics {
  return {
    height: lines.length * lineHeight,
    lineCount: lines.length,
    lines: lines.map(lineText),
    width: Math.max(0, ...lines.map(lineWidth)),
  };
}

/**
 * Measures a block of text without drawing it: the height, the lines and the width `drawTextBox` gives the same
 * text and options (`x`, `y` and `color` aside). Throws an `InvalidOptionError` for a text that is no string, a number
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
 * ```
 */
export function measureTextBox(ctx: DrawingContext, text: string, options: TextBoxMeasureOptions): TextBoxMetrics {
  const resolved = resolveTextBox(ctx, 'measureTextBox', text, options);
  return metricsOf(layoutLines(ctx, resolved), resolved.lineHeight);
}

/**
 * Draws a block of text at a position, `y` at the top of its first line, and returns its metrics. The family is any
 * registered one, the size is in points, and a line sits in its line height as CSS sets it: the baseline is
 * `(lineHeight × size − (ascent + descent)) / 2 + ascent` under the top of the line, so a position read off a web
 * page carries over. `\n` breaks a line. With `markup`, `**bold**` and `*italic*` are set inline in the same flow as
 * `richText`. Moves neither the position nor the page, and leaves the font, colors and fill as it found them.
 * `measureTextBox` gives the same metrics without drawing. Throws an `InvalidOptionError` like it, and for a position
 * that is not a finite number; an `InvalidColorError` for a color that is neither a palette token nor a hex color.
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
 * ```
 */
export function drawTextBox(ctx: DrawingContext, text: string, options: TextBoxOptions): TextBoxMetrics {
  const what = 'drawTextBox';
  checkedObject(what, options);
  const x = checkedNumber(`${what} x (mm)`, options.x);
  const y = checkedNumber(`${what} y (mm)`, options.y);
  const resolved = resolveTextBox(ctx, what, text, options);
  const lines = layoutLines(ctx, resolved);
  const { lineHeight, baseline, width, align } = resolved;
  withDrawingState(ctx, () => {
    lines.forEach((line, index) => {
      const free = width - lineWidth(line);
      const offset = align === 'center' ? free / 2 : align === 'right' ? free : 0;
      drawFlow(ctx, { lines: [line], height: lineHeight }, x + offset, y + index * lineHeight, baseline);
    });
  });
  return metricsOf(lines, lineHeight);
}
