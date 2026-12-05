import type { jsPDF } from 'jspdf';

import { LINE_WIDTH } from '../core/constants';
import type { DrawingContext } from '../core/context';
import { InvalidOptionError, optionalLineWidth } from '../core/errors';
import { resolveColor } from '../theme/colors';
import type { ColorInput } from '../theme/types';
import type { LineCap, LineJoin } from './drawing-state';

/** The jsPDF paint style: fill, stroke, or both. */
export type Mode = 'F' | 'S' | 'FD';

/** The colors, outline width and, when set, cap and join of a closed shape, resolved. */
export interface Paint {
  fill?: string;
  stroke?: string;
  /** Width (mm) of the outline. */
  lineWidth: number;
  /** How the ends of an open subpath are cut. Left as it is when absent. */
  cap?: LineCap;
  /** How the corners of the outline are joined. Left as it is when absent. */
  join?: LineJoin;
}

/** The colors a closed shape is given. */
interface PaintColors {
  fill?: ColorInput;
  stroke?: ColorInput;
}

/** `value` as a hex color, or `undefined` when it is left out. */
const optionalColor = (ctx: DrawingContext, value: ColorInput | undefined): string | undefined =>
  value === undefined ? undefined : resolveColor(ctx.theme, value);

/** The colors of a closed shape, resolved: at least one of `fill` and `stroke` is set, else an `InvalidOptionError`. */
export function resolvePaintColors(
  ctx: DrawingContext,
  what: string,
  options: PaintColors,
): Pick<Paint, 'fill' | 'stroke'> {
  const fill = optionalColor(ctx, options.fill);
  const stroke = optionalColor(ctx, options.stroke);
  if (fill === undefined && stroke === undefined) {
    throw new InvalidOptionError(`Invalid ${what} fill and stroke: both left out — must set at least one`);
  }
  return { fill, stroke };
}

/** The colors and line width of a closed shape, checked: at least one of `fill` and `stroke` is set. */
export function resolvePaint(ctx: DrawingContext, what: string, options: PaintColors & { lineWidth?: number }): Paint {
  const lineWidth = optionalLineWidth(`${what} lineWidth (mm)`, options.lineWidth, LINE_WIDTH.normal);
  return { ...resolvePaintColors(ctx, what, options), lineWidth };
}

/**
 * Sets the colors `paint` asks for, and with an outline its width, cap and join, and returns the jsPDF paint style. The
 * fill is set every time: text may have changed it.
 */
export function applyPaint(doc: jsPDF, { fill, stroke, lineWidth, cap, join }: Paint): Mode {
  if (fill !== undefined) doc.setFillColor(fill);
  if (stroke !== undefined) {
    doc.setDrawColor(stroke);
    doc.setLineWidth(lineWidth);
    if (cap !== undefined) doc.setLineCap(cap);
    if (join !== undefined) doc.setLineJoin(join);
  }
  if (fill !== undefined && stroke !== undefined) return 'FD';
  return fill === undefined ? 'S' : 'F';
}
