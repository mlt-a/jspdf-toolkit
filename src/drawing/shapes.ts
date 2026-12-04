import type { jsPDF } from 'jspdf';

import { ARROW, LINE_WIDTH } from '../core/constants';
import type { DrawingContext } from '../core/context';
import {
  InvalidOptionError,
  POSITIVE,
  checkedArray,
  checkedBox,
  checkedNumber,
  checkedObject,
  checkedPoint,
  optionalBoolean,
  optionalChoice,
  optionalNumber,
} from '../core/errors';
import { resolveColor, resolveOptionalColor } from '../theme/colors';
import type { ColorInput } from '../theme/types';
import { withDrawingState, withStroke } from './drawing-state';

/** Corner radii (mm) of a rectangle. A corner left out is square. */
export interface CornerRadii {
  /** Top left corner. Default: 0. */
  tl?: number;
  /** Top right corner. Default: 0. */
  tr?: number;
  /** Bottom right corner. Default: 0. */
  br?: number;
  /** Bottom left corner. Default: 0. */
  bl?: number;
}

/** Fill and outline of a closed shape: at least one of the two is set. */
interface ShapePaint {
  /** Fill color: a palette token or a hex color. Default: no fill. */
  fill?: ColorInput;
  /** Outline color: a palette token or a hex color. Default: no outline. */
  stroke?: ColorInput;
  /** Width (mm) of the outline. Default: 0.3. */
  lineWidth?: number;
}

/** Options of `drawRect`: position and size in mm, free colors. */
export interface RectOptions extends ShapePaint {
  /** Left edge (mm), from the left of the page. */
  x: number;
  /** Top edge (mm), from the top of the page. */
  y: number;
  /** Width (mm). */
  width: number;
  /** Height (mm). */
  height: number;
  /**
   * Corner radius (mm): one number for every corner, or `{ tl, tr, br, bl }` to round some only (the ends of a
   * segmented bar). Radii that do not fit the sides are scaled down together, as CSS does. Default: 0.
   */
  radius?: number | CornerRadii;
}

/** Options of `drawCircle`: center and radius in mm, free colors. */
export interface CircleOptions extends ShapePaint {
  /** Horizontal center (mm), from the left of the page. */
  cx: number;
  /** Vertical center (mm), from the top of the page. */
  cy: number;
  /** Radius (mm). */
  radius: number;
}

/** How the end of an open line is cut: flat at the end point, rounded, or squared past it by half the line width. */
export type LineCap = 'butt' | 'round' | 'square';

/** The caps a line takes, for the options that name one. */
export const LINE_CAPS = ['butt', 'round', 'square'] as const satisfies readonly LineCap[];

/** Options of `drawLine`: end points in mm. */
export interface LineOptions {
  /** Horizontal start (mm), from the left of the page. */
  x1: number;
  /** Vertical start (mm), from the top of the page. */
  y1: number;
  /** Horizontal end (mm), from the left of the page. */
  x2: number;
  /** Vertical end (mm), from the top of the page. */
  y2: number;
  /** Line color: a palette token or a hex color. Default: the `text` color of the theme. */
  color?: ColorInput;
  /** Line width (mm). Default: 0.3. */
  lineWidth?: number;
  /** How the ends are cut. Default: `'butt'`. */
  cap?: LineCap;
  /** Dash and gap lengths (mm), repeated in turn: 0 or more, not all 0. Default: a solid line. */
  dash?: number[];
}

/** Size of an arrowhead. */
export interface ArrowHead {
  /** Length (mm) along the line. Default: 6 times the line width. */
  length?: number;
  /** Width (mm) across the line. Default: 5 times the line width. */
  width?: number;
}

/** Options of `drawArrow`: end points in mm, the tip at (`x2`, `y2`). */
export interface ArrowOptions {
  /** Horizontal start (mm), from the left of the page. */
  x1: number;
  /** Vertical start (mm), from the top of the page. */
  y1: number;
  /** Horizontal tip (mm), from the left of the page. */
  x2: number;
  /** Vertical tip (mm), from the top of the page. */
  y2: number;
  /** Color of the line and of the head: a palette token or a hex color. Default: the `text` color of the theme. */
  color?: ColorInput;
  /** Line width (mm). Default: 0.3. */
  lineWidth?: number;
  /** Size of the filled triangular head. A head longer than the line is shortened to fit. */
  head?: ArrowHead;
  /** Puts a head at the start too. Default: `false`. */
  double?: boolean;
}

type Mode = 'F' | 'S' | 'FD';

interface Paint {
  fill?: string;
  stroke?: string;
  lineWidth: number;
}

/** The colors of a closed shape, resolved: at least one of `fill` and `stroke` is set, else an `InvalidOptionError`. */
export function resolvePaintColors(
  ctx: DrawingContext,
  what: string,
  options: Pick<ShapePaint, 'fill' | 'stroke'>,
): Pick<Paint, 'fill' | 'stroke'> {
  const fill = options.fill === undefined ? undefined : resolveColor(ctx.theme, options.fill);
  const stroke = options.stroke === undefined ? undefined : resolveColor(ctx.theme, options.stroke);
  if (fill === undefined && stroke === undefined) {
    throw new InvalidOptionError(`Invalid ${what} fill and stroke: both left out — must set at least one`);
  }
  return { fill, stroke };
}

/** The colors and line width of a closed shape, checked: at least one of `fill` and `stroke` is set. */
function resolvePaint(ctx: DrawingContext, what: string, options: ShapePaint): Paint {
  const lineWidth = optionalNumber(`${what} lineWidth (mm)`, options.lineWidth, POSITIVE) ?? LINE_WIDTH.normal;
  return { ...resolvePaintColors(ctx, what, options), lineWidth };
}

/** Sets the colors `paint` asks for and returns the jsPDF paint style. The fill is set every time: text may have changed it. */
export function applyPaint(doc: jsPDF, { fill, stroke, lineWidth }: Paint): Mode {
  if (fill !== undefined) doc.setFillColor(fill);
  if (stroke !== undefined) {
    doc.setDrawColor(stroke);
    doc.setLineWidth(lineWidth);
  }
  if (fill !== undefined && stroke !== undefined) return 'FD';
  return fill === undefined ? 'S' : 'F';
}

interface Radii {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

/** The four radii, checked, and scaled down together when two of them are wider than the side they share (as CSS). */
function resolveRadii(what: string, radius: RectOptions['radius'], width: number, height: number): Radii {
  const name = `${what} radius (mm)`;
  let radii: Radii;
  if (radius === undefined) {
    radii = { tl: 0, tr: 0, br: 0, bl: 0 };
  } else if (typeof radius === 'object') {
    checkedObject(name, radius, 'a number');
    const corner = (key: keyof CornerRadii) => optionalNumber(`${name} ${key}`, radius[key], { min: 0 }) ?? 0;
    radii = { tl: corner('tl'), tr: corner('tr'), br: corner('br'), bl: corner('bl') };
  } else {
    const all = checkedNumber(name, radius, { min: 0 });
    radii = { tl: all, tr: all, br: all, bl: all };
  }
  const scale = Math.min(
    1,
    width / (radii.tl + radii.tr),
    width / (radii.bl + radii.br),
    height / (radii.tl + radii.bl),
    height / (radii.tr + radii.br),
  );
  return scale === 1
    ? radii
    : { tl: radii.tl * scale, tr: radii.tr * scale, br: radii.br * scale, bl: radii.bl * scale };
}

/** Distance of a Bézier control point from its end, as a share of the radius, for a quarter circle. */
const KAPPA = (4 / 3) * (Math.SQRT2 - 1);

/** A quarter-circle corner as one relative cubic segment, or nothing for a square corner. */
const corner = (radius: number, segment: number[]): number[][] => (radius === 0 ? [] : [segment]);

/** The outline of a rectangle with a radius of its own at each corner: the relative segments `jsPDF.lines` takes. */
function roundedOutline(width: number, height: number, { tl, tr, br, bl }: Radii): number[][] {
  const k = KAPPA;
  return [
    [width - tl - tr, 0],
    ...corner(tr, [k * tr, 0, tr, tr - k * tr, tr, tr]),
    [0, height - tr - br],
    ...corner(br, [0, k * br, -(br - k * br), br, -br, br]),
    [-(width - br - bl), 0],
    ...corner(bl, [-k * bl, 0, -bl, -(bl - k * bl), -bl, -bl]),
    [0, -(height - bl - tl)],
    ...corner(tl, [0, -k * tl, tl - k * tl, -tl, tl, -tl]),
  ];
}

/**
 * Draws a rectangle in free colors, `y` at its top. It is filled with `fill` and outlined with `stroke`: set at least
 * one, else it throws an `InvalidOptionError`. Returns the Y under it.
 *
 * @example
 * ```ts
 * import { drawRect } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * // A bar rounded at its left end only.
 * drawRect(doc, { x: doc.margins.left, y, width: 60, height: 6, radius: { tl: 3, bl: 3 }, fill: '#2563EB' });
 * ```
 */
export function drawRect(ctx: DrawingContext, options: RectOptions): number {
  const what = 'drawRect';
  const { x, y, width, height } = checkedBox(what, options);
  const radii = resolveRadii(what, options.radius, width, height);
  const paint = resolvePaint(ctx, what, options);
  return withDrawingState(ctx, () => {
    const { doc } = ctx;
    const mode = applyPaint(doc, paint);
    const { tl, tr, br, bl } = radii;
    if (tl !== tr || tr !== br || br !== bl) {
      doc.lines(roundedOutline(width, height, radii), x + tl, y, [1, 1], mode, true);
    } else if (tl === 0) {
      doc.rect(x, y, width, height, mode);
    } else {
      doc.roundedRect(x, y, width, height, tl, tl, mode);
    }
    return y + height;
  });
}

/**
 * Draws a circle in free colors. It is filled with `fill` and outlined with `stroke`: set at least one, else it throws
 * an `InvalidOptionError`. Returns the Y under it.
 *
 * @example
 * ```ts
 * import { drawCircle } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * drawCircle(doc, { cx: doc.margins.left + 5, cy: y + 5, radius: 5, fill: 'primary', stroke: '#FFFFFF' });
 * ```
 */
export function drawCircle(ctx: DrawingContext, options: CircleOptions): number {
  const what = 'drawCircle';
  checkedObject(what, options);
  const cx = checkedNumber(`${what} cx (mm)`, options.cx);
  const cy = checkedNumber(`${what} cy (mm)`, options.cy);
  const radius = checkedNumber(`${what} radius (mm)`, options.radius, POSITIVE);
  const paint = resolvePaint(ctx, what, options);
  return withDrawingState(ctx, () => {
    const { doc } = ctx;
    doc.circle(cx, cy, radius, applyPaint(doc, paint));
    return cy + radius;
  });
}

/** `dash` when it is a list of lengths, 0 or more, one at least above 0. */
function checkedDash(what: string, dash: number[]): number[] {
  checkedArray(what, dash);
  for (const length of dash) checkedNumber(`${what} length`, length, { min: 0 });
  if (dash.every((length) => length === 0)) {
    throw new InvalidOptionError(`Invalid ${what}: [${dash.join(', ')}] — must hold a length above 0`);
  }
  return dash;
}

/**
 * Draws a straight line between two points. Returns the Y of its lower end.
 *
 * @example
 * ```ts
 * import { drawLine } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * drawLine(doc, { x1: doc.margins.left, y1: y, x2: doc.margins.left + 60, y2: y, dash: [1, 1.5], cap: 'round' });
 * ```
 */
export function drawLine(ctx: DrawingContext, options: LineOptions): number {
  const what = 'drawLine';
  checkedObject(what, options);
  const from = checkedPoint(`${what} start`, { x: options.x1, y: options.y1 });
  const to = checkedPoint(`${what} end`, { x: options.x2, y: options.y2 });
  const width = optionalNumber(`${what} lineWidth (mm)`, options.lineWidth, POSITIVE) ?? LINE_WIDTH.normal;
  const cap = optionalChoice(`${what} cap`, options.cap, LINE_CAPS) ?? 'butt';
  const dash = options.dash === undefined ? undefined : checkedDash(`${what} dash`, options.dash);
  const color = resolveOptionalColor(ctx.theme, options.color, 'text');
  return withDrawingState(ctx, () => {
    withStroke(ctx, { color, width, dash }, () => {
      ctx.doc.setLineCap(cap);
      ctx.doc.line(from.x, from.y, to.x, to.y);
    });
    return Math.max(from.y, to.y);
  });
}

type Triangle = [x1: number, y1: number, x2: number, y2: number, x3: number, y3: number];

/**
 * Draws a line ending in a filled triangular head at (`x2`, `y2`), and at (`x1`, `y1`) too with `double`. The line stops
 * at the base of the head, so the tip stays sharp. Throws an `InvalidOptionError` when both ends are the same point.
 * Returns the Y of the lowest point drawn.
 *
 * @example
 * ```ts
 * import { drawArrow } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * drawArrow(doc, { x1: doc.margins.left, y1: y, x2: doc.margins.left + 40, y2: y, color: 'primary', double: true });
 * ```
 */
export function drawArrow(ctx: DrawingContext, options: ArrowOptions): number {
  const what = 'drawArrow';
  checkedObject(what, options);
  const from = checkedPoint(`${what} start`, { x: options.x1, y: options.y1 });
  const to = checkedPoint(`${what} end`, { x: options.x2, y: options.y2 });
  const width = optionalNumber(`${what} lineWidth (mm)`, options.lineWidth, POSITIVE) ?? LINE_WIDTH.normal;
  const head = options.head === undefined ? {} : checkedObject(`${what} head`, options.head);
  const headLength = optionalNumber(`${what} head length (mm)`, head.length, POSITIVE) ?? ARROW.headLength * width;
  const headWidth = optionalNumber(`${what} head width (mm)`, head.width, POSITIVE) ?? ARROW.headWidth * width;
  const double = optionalBoolean(`${what} double`, options.double) ?? false;
  const color = resolveOptionalColor(ctx.theme, options.color, 'text');
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length === 0) {
    throw new InvalidOptionError(`Invalid ${what} end: the same point as the start — must be another point`);
  }

  // Unit direction of the line, and heads sized to the room: two heads share the line.
  const ux = (to.x - from.x) / length;
  const uy = (to.y - from.y) / length;
  const heads = double ? 2 : 1;
  const size = Math.min(headLength, length / heads);
  const half = headWidth / 2;
  /** The head whose tip is `tip`, its base `size` back along the line, toward `sign` times its direction. */
  const triangle = (tip: { x: number; y: number }, sign: 1 | -1): Triangle => {
    const baseX = tip.x - sign * ux * size;
    const baseY = tip.y - sign * uy * size;
    return [tip.x, tip.y, baseX - uy * half, baseY + ux * half, baseX + uy * half, baseY - ux * half];
  };
  const triangles = double ? [triangle(to, 1), triangle(from, -1)] : [triangle(to, 1)];

  return withDrawingState(ctx, () => {
    const { doc } = ctx;
    // Nothing is left of the line when the heads take all of it.
    if (length > size * heads) {
      const start = double ? { x: from.x + ux * size, y: from.y + uy * size } : from;
      withStroke(ctx, { color, width }, () => {
        doc.setLineCap('butt');
        doc.line(start.x, start.y, to.x - ux * size, to.y - uy * size);
      });
    }
    doc.setFillColor(color);
    for (const [x1, y1, x2, y2, x3, y3] of triangles) doc.triangle(x1, y1, x2, y2, x3, y3, 'F');
    return Math.max(from.y, to.y, ...triangles.flatMap(([, , , y2, , y3]) => [y2, y3]));
  });
}
