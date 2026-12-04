import type { DrawingContext } from '../core/context';
import {
  InvalidOptionError,
  POSITIVE,
  checkedArray,
  checkedNumber,
  checkedObject,
  checkedText,
  optionalChoice,
  optionalNumber,
} from '../core/errors';
import type { ColorInput } from '../theme/types';
import { withDrawingState } from './drawing-state';
import type { LineCap } from './shapes';
import { LINE_CAPS, applyPaint, resolvePaintColors } from './shapes';

/**
 * One step of a path, in absolute coordinates. `parseSvgPath` reduces every SVG command to these four: `H` and `V`
 * become `L`, `S`, `Q` and `T` become `C`, and an arc `A` becomes one `C` per quarter turn at most.
 */
export type PathCommand =
  | {
      /** Starts a subpath at (`x`, `y`). */
      type: 'M';
      /** Horizontal position of the new point. */
      x: number;
      /** Vertical position of the new point. */
      y: number;
    }
  | {
      /** A straight line from the current point to (`x`, `y`). */
      type: 'L';
      /** Horizontal position of the end point. */
      x: number;
      /** Vertical position of the end point. */
      y: number;
    }
  | {
      /** A cubic Bézier curve from the current point to (`x`, `y`), with two control points. */
      type: 'C';
      /** Horizontal position of the first control point. */
      x1: number;
      /** Vertical position of the first control point. */
      y1: number;
      /** Horizontal position of the second control point. */
      x2: number;
      /** Vertical position of the second control point. */
      y2: number;
      /** Horizontal position of the end point. */
      x: number;
      /** Vertical position of the end point. */
      y: number;
    }
  | {
      /** Closes the subpath with a line back to its start. */
      type: 'Z';
    };

/** How two segments of a stroke are joined: pointed, rounded or cut flat. */
export type LineJoin = 'miter' | 'round' | 'bevel';

const LINE_JOINS = ['miter', 'round', 'bevel'] as const satisfies readonly LineJoin[];

/** Options of `drawSvgPath`: the square it is drawn in, in mm, and how the path is painted. */
export interface SvgPathOptions {
  /** Left edge (mm) of the square, from the left of the page. */
  x: number;
  /** Top edge (mm) of the square, from the top of the page. */
  y: number;
  /** Side (mm) of the square the `viewBox` is fitted in. */
  size: number;
  /**
   * The part of the path's coordinate space shown, as `[minX, minY, width, height]`. It is scaled to fit the square,
   * keeping its proportions and centered in it, as an SVG `viewBox` is. Default: `[0, 0, 24, 24]`.
   */
  viewBox?: readonly [minX: number, minY: number, width: number, height: number];
  /** Fill color: a palette token or a hex color. The fill rule is nonzero. Default: no fill. */
  fill?: ColorInput;
  /** Outline color: a palette token or a hex color. Default: no outline. */
  stroke?: ColorInput;
  /** Width of the outline, in units of the `viewBox` (1.5 for a Lucide icon), not in mm. Default: 1. */
  lineWidth?: number;
  /** How the ends of an open subpath are cut. Default: `'butt'`. */
  lineCap?: LineCap;
  /** How the corners of the outline are joined. Default: `'miter'`. */
  lineJoin?: LineJoin;
}

/** How many numbers one group of arguments of each command holds. `z` takes none. */
const ARITY = new Map([
  ['m', 2],
  ['l', 2],
  ['h', 1],
  ['v', 1],
  ['c', 6],
  ['s', 4],
  ['q', 4],
  ['t', 2],
  ['a', 7],
  ['z', 0],
]);

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

interface Point {
  x: number;
  y: number;
}

/** How far a cubic's control point stands from its end, as a multiple of the radius, for an arc of `delta` radians. */
const handle = (delta: number) => (4 / 3) * Math.tan(delta / 4);

/**
 * The cubic segments of an elliptical arc from (`x1`, `y1`) to (`x2`, `y2`), as the SVG specification defines it
 * (implementation notes, F.6.5 and F.6.6): radii taken as absolute values and enlarged when too small, a line for a
 * radius of 0, nothing for two equal end points. Each segment covers a quarter turn at most.
 */
function arcToCubics(
  from: Point,
  [rx0, ry0, rotation, large, sweep]: [number, number, number, boolean, boolean],
  to: Point,
): PathCommand[] {
  if (from.x === to.x && from.y === to.y) return [];
  let rx = Math.abs(rx0);
  let ry = Math.abs(ry0);
  if (rx === 0 || ry === 0) return [{ type: 'L', x: to.x, y: to.y }];

  const phi = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  // The start point in the frame of the ellipse, half the chord from its center.
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const tooSmall = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (tooSmall > 1) {
    rx *= Math.sqrt(tooSmall);
    ry *= Math.sqrt(tooSmall);
  }
  const sides = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  // Two ellipses pass through both points: the flags pick the one on the large or small side, left or right.
  const root = Math.sqrt(Math.max(0, (rx * rx * ry * ry - sides) / sides)) * (large === sweep ? -1 : 1);
  const cx1 = (root * rx * y1) / ry;
  const cy1 = (-root * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;

  const start = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  const end = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx);
  let span = end - start;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  if (sweep && span < 0) span += 2 * Math.PI;

  const count = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9));
  const delta = span / count;
  const k = handle(delta);
  /** The point of the ellipse that (`px`, `py`) is on the unit circle. */
  const onEllipse = (px: number, py: number): Point => ({
    x: cx + rx * cos * px - ry * sin * py,
    y: cy + rx * sin * px + ry * cos * py,
  });
  const commands: PathCommand[] = [];
  for (let i = 0; i < count; i++) {
    const a = start + i * delta;
    const b = a + delta;
    const c1 = onEllipse(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a));
    const c2 = onEllipse(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b));
    // The last segment ends on the given point, not on its rounded twin.
    const stop = i === count - 1 ? to : onEllipse(Math.cos(b), Math.sin(b));
    commands.push({ type: 'C', x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: stop.x, y: stop.y });
  }
  return commands;
}

/** Reads the path data `d` as `PathCommand`s. `what` names `d` in an error. */
function parsePath(what: string, d: string): PathCommand[] {
  checkedText(what, d);
  const commands: PathCommand[] = [];
  let at = 0;
  const fail = (rule: string): never => {
    throw new InvalidOptionError(`Invalid ${what}: ${JSON.stringify(d.slice(at, at + 12))} at ${at} — must be ${rule}`);
  };
  const skip = () => {
    while (at < d.length && /[\s,]/.test(d[at])) at++;
  };
  const number = (): number => {
    skip();
    NUMBER.lastIndex = at;
    const found = NUMBER.exec(d);
    if (found === null) return fail('a number');
    const value = Number(found[0]);
    if (!Number.isFinite(value)) return fail('a finite number');
    at = NUMBER.lastIndex;
    return value;
  };
  // The flags of an arc are one character each, and need no separator after them ("a1 1 0 00.5.5").
  const flag = (): boolean => {
    skip();
    if (d[at] !== '0' && d[at] !== '1') return fail('a flag, 0 or 1');
    return d[at++] === '1';
  };
  const moreNumbers = () => {
    skip();
    return at < d.length && /[-+.\d]/.test(d[at]);
  };

  // The current point, the start of the subpath, and the control point a following S or T reflects.
  let cur: Point = { x: 0, y: 0 };
  let start: Point = cur;
  let cubic: Point | null = null;
  let quad: Point | null = null;

  skip();
  while (at < d.length) {
    const letter = d[at];
    const lower = letter.toLowerCase();
    const arity = ARITY.get(lower);
    if (arity === undefined) fail('a command letter: M, L, H, V, C, S, Q, T, A or Z');
    if (commands.length === 0 && lower !== 'm') fail('a path that starts with M or m');
    at++;
    if (arity === 0) {
      commands.push({ type: 'Z' });
      cur = start;
      cubic = quad = null;
      skip();
      continue;
    }
    const relative = letter === lower;
    // What follows the first pair of a moveto are linetos.
    let op = lower;
    do {
      const origin = relative ? cur : { x: 0, y: 0 };
      const point = (): Point => ({ x: origin.x + number(), y: origin.y + number() });
      const reflect = (control: Point | null): Point =>
        control === null ? cur : { x: 2 * cur.x - control.x, y: 2 * cur.y - control.y };
      const lastCubic: Point | null = cubic;
      const lastQuad: Point | null = quad;
      cubic = quad = null;
      let next: Point;
      if (op === 'm' || op === 'l') {
        next = point();
        commands.push({ type: op === 'm' ? 'M' : 'L', ...next });
        if (op === 'm') start = next;
      } else if (op === 'h') {
        next = { x: origin.x + number(), y: cur.y };
        commands.push({ type: 'L', ...next });
      } else if (op === 'v') {
        next = { x: cur.x, y: origin.y + number() };
        commands.push({ type: 'L', ...next });
      } else if (op === 'c' || op === 's') {
        const c1 = op === 'c' ? point() : reflect(lastCubic);
        const c2 = point();
        next = point();
        commands.push({ type: 'C', x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, ...next });
        cubic = c2;
      } else if (op === 'q' || op === 't') {
        const control: Point = op === 'q' ? point() : reflect(lastQuad);
        next = point();
        // The cubic with the same curve: its control points are two thirds of the way from each end to the control.
        commands.push({
          type: 'C',
          x1: cur.x + (2 / 3) * (control.x - cur.x),
          y1: cur.y + (2 / 3) * (control.y - cur.y),
          x2: next.x + (2 / 3) * (control.x - next.x),
          y2: next.y + (2 / 3) * (control.y - next.y),
          ...next,
        });
        quad = control;
      } else {
        const radii: [number, number, number] = [number(), number(), number()];
        const large = flag();
        const sweep = flag();
        next = point();
        commands.push(...arcToCubics(cur, [...radii, large, sweep], next));
      }
      cur = next;
      if (op === 'm') op = 'l';
    } while (moreNumbers());
  }
  if (commands.length === 0) fail('a path that starts with M or m');
  return commands;
}

/**
 * Reads SVG path data (the `d` of a `<path>`) as absolute `M`, `L`, `C` and `Z` commands. It takes every command of the
 * SVG grammar, upper case (absolute) or lower case (relative): `M L H V C S Q T A Z`. A line after a moveto, a command
 * repeated without its letter, arc flags written with no separator and numbers like `.5.5` or `1e-3` are read as SVG
 * reads them. Arcs become cubic curves, one per quarter turn at most; an arc with a radius of 0 becomes a line and one
 * with equal end points is dropped. Throws an `InvalidOptionError` for text that is not path data.
 *
 * @example
 * ```ts
 * import { parseSvgPath } from '@mlt-a/jspdf-toolkit';
 *
 * // A half circle of radius 5: two cubic curves.
 * const commands = parseSvgPath('M5 12a5 5 0 0 1 10 0');
 * ```
 */
export function parseSvgPath(d: string): PathCommand[] {
  return parsePath('parseSvgPath d', d);
}

/** The viewBox checked: four numbers, the size above 0. */
function checkedViewBox(what: string, viewBox: SvgPathOptions['viewBox']): [number, number, number, number] {
  if (viewBox === undefined) return [0, 0, 24, 24];
  checkedArray(what, viewBox);
  if (viewBox.length !== 4) {
    throw new InvalidOptionError(`Invalid ${what}: ${viewBox.length} values — must be [minX, minY, width, height]`);
  }
  return viewBox.map((value, index) => checkedNumber(`${what}[${index}]`, value, index < 2 ? {} : POSITIVE)) as [
    number,
    number,
    number,
    number,
  ];
}

/**
 * Draws SVG paths in a square of `size` mm: one path data string, or several (the `<path>` elements of an icon). The
 * `viewBox` is fitted to the square, so an icon drawn for 24 units is scaled to any size. Each path is filled with
 * `fill` and outlined with `stroke`: set at least one, else it throws an `InvalidOptionError`. `lineWidth` is in units
 * of the `viewBox`, so the outline scales with the icon. Nothing is clipped to the square. Returns the Y under it.
 *
 * @example
 * ```ts
 * import { drawSvgPath } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * // A Lucide icon, 24 units wide, stroked 1.5 units.
 * drawSvgPath(doc, ['M20 6 9 17l-5-5'], {
 *   x: doc.margins.left,
 *   y,
 *   size: 8,
 *   stroke: 'primary',
 *   lineWidth: 1.5,
 *   lineCap: 'round',
 *   lineJoin: 'round',
 * });
 * ```
 */
export function drawSvgPath(ctx: DrawingContext, d: string | string[], options: SvgPathOptions): number {
  const what = 'drawSvgPath';
  checkedObject(what, options);
  const x = checkedNumber(`${what} x (mm)`, options.x);
  const y = checkedNumber(`${what} y (mm)`, options.y);
  const size = checkedNumber(`${what} size (mm)`, options.size, POSITIVE);
  const [minX, minY, width, height] = checkedViewBox(`${what} viewBox`, options.viewBox);
  const lineWidth = optionalNumber(`${what} lineWidth`, options.lineWidth, POSITIVE) ?? 1;
  const cap = optionalChoice(`${what} lineCap`, options.lineCap, LINE_CAPS) ?? 'butt';
  const join = optionalChoice(`${what} lineJoin`, options.lineJoin, LINE_JOINS) ?? 'miter';
  const colors = resolvePaintColors(ctx, what, options);
  const data = typeof d === 'string' ? [d] : checkedArray(`${what} d`, d);
  if (data.length === 0) {
    throw new InvalidOptionError(`Invalid ${what} d: an empty array — must hold at least one path`);
  }
  const paths = data.map((path, index) => parsePath(`${what} d[${index}]`, path));

  // One uniform scale for both axes, the view box centered in the square (SVG's xMidYMid meet).
  const scale = size / Math.max(width, height);
  const left = x + (size - width * scale) / 2 - minX * scale;
  const top = y + (size - height * scale) / 2 - minY * scale;
  const px = (value: number) => left + value * scale;
  const py = (value: number) => top + value * scale;

  return withDrawingState(ctx, () => {
    const { doc } = ctx;
    const mode = applyPaint(doc, { ...colors, lineWidth: lineWidth * scale });
    if (colors.stroke !== undefined) {
      doc.setLineCap(cap);
      doc.setLineJoin(join);
    }
    for (const commands of paths) {
      for (const command of commands) {
        if (command.type === 'M') doc.moveTo(px(command.x), py(command.y));
        else if (command.type === 'L') doc.lineTo(px(command.x), py(command.y));
        else if (command.type === 'C') {
          doc.curveTo(px(command.x1), py(command.y1), px(command.x2), py(command.y2), px(command.x), py(command.y));
        } else doc.close();
      }
      if (mode === 'F') doc.fill();
      else if (mode === 'S') doc.stroke();
      else doc.fillStroke();
    }
    return y + size;
  });
}
