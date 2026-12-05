import { SVG_PATH } from '../core/constants';
import type { DrawingContext } from '../core/context';
import {
  InvalidOptionError,
  POSITIVE,
  checkedArray,
  checkedChoice,
  checkedNumber,
  checkedObject,
  checkedText,
  optionalChoice,
  optionalLineWidth,
} from '../core/errors';
import type { ColorInput } from '../theme/types';
import { LINE_CAPS, LINE_JOINS, type LineCap, type LineJoin, withDrawingState } from './drawing-state';
import { handle, type Point } from './geometry';
import { applyPaint, resolvePaintColors, type Mode } from './paint';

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

/** The command letters of the SVG grammar, lower case. */
const COMMANDS = 'mlhvcsqtaz';

/** A number as SVG writes it; sticky, so it is read at `lastIndex`. */
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const SEPARATOR = /[\s,]/;
const NUMBER_START = /[-+.\d]/;

/** The origin of absolute coordinates; a relative command is measured from the current point instead. */
const ORIGIN: Readonly<Point> = Object.freeze({ x: 0, y: 0 });

/** The cubic curve from the current point to `to`, with control points `c1` and `c2`. */
const cubicTo = (c1: Point, c2: Point, to: Point): PathCommand => ({
  type: 'C',
  x1: c1.x,
  y1: c1.y,
  x2: c2.x,
  y2: c2.y,
  x: to.x,
  y: to.y,
});

/** The point two thirds of the way from `from` to `to`: where a quadratic's control point sits for a cubic. */
const twoThirds = (from: Point, to: Point): Point => ({
  x: from.x + (2 / 3) * (to.x - from.x),
  y: from.y + (2 / 3) * (to.y - from.y),
});

/** An elliptical arc, as the flags and radii of an SVG `A` command give it. */
interface Arc {
  rx: number;
  ry: number;
  /** Rotation of the ellipse, in degrees. */
  rotation: number;
  /** Takes the larger of the two arcs. */
  large: boolean;
  /** Turns clockwise on the page. */
  sweep: boolean;
}

/**
 * Adds to `commands` the cubic segments of the elliptical `arc` from `from` to `to`, as the SVG specification defines it
 * (implementation notes, F.6.5 and F.6.6): radii taken as absolute values and enlarged when too small, a line for a
 * radius of 0, nothing for two equal end points. Each segment covers a quarter turn at most.
 */
function arcTo(commands: PathCommand[], from: Point, { rx: rx0, ry: ry0, rotation, large, sweep }: Arc, to: Point) {
  if (from.x === to.x && from.y === to.y) return;
  let rx = Math.abs(rx0);
  let ry = Math.abs(ry0);
  if (rx === 0 || ry === 0) {
    commands.push({ type: 'L', x: to.x, y: to.y });
    return;
  }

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

  // A span that is not a number (radii too large to square) still yields one segment, which the caller rejects.
  const turns = Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9);
  const count = turns >= 1 ? turns : 1;
  const delta = span / count;
  const k = handle(delta);
  /** The point of the ellipse that (`px`, `py`) is on the unit circle. */
  const onEllipse = (px: number, py: number): Point => ({
    x: cx + rx * cos * px - ry * sin * py,
    y: cy + rx * sin * px + ry * cos * py,
  });
  for (let i = 0; i < count; i++) {
    const a = start + i * delta;
    const b = a + delta;
    const c1 = onEllipse(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a));
    const c2 = onEllipse(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b));
    // The last segment ends on the given point, not on its rounded twin.
    commands.push(cubicTo(c1, c2, i === count - 1 ? to : onEllipse(Math.cos(b), Math.sin(b))));
  }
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
    while (at < d.length && SEPARATOR.test(d[at])) at++;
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
    return at < d.length && NUMBER_START.test(d[at]);
  };

  // The current point, the start of the subpath, and whether the command being read is relative to the current point.
  let cur: Point = ORIGIN;
  let start: Point = ORIGIN;
  let relative = false;
  // The last control point of a curve, and the command that drew it: S and T reflect it after a C or S, a Q or T.
  let control: Point = ORIGIN;
  let previous = '';
  const base = (): Point => (relative ? cur : ORIGIN);
  const point = (): Point => ({ x: base().x + number(), y: base().y + number() });
  const reflect = (after: string): Point =>
    after.includes(previous) ? { x: 2 * cur.x - control.x, y: 2 * cur.y - control.y } : cur;

  skip();
  if (d[at]?.toLowerCase() !== 'm') fail('a path that starts with M or m');
  while (at < d.length) {
    const letter = d[at];
    // What follows the first pair of a moveto are linetos.
    let op = letter.toLowerCase();
    if (!COMMANDS.includes(op)) fail('a command letter: M, L, H, V, C, S, Q, T, A or Z');
    at++;
    relative = letter === op;
    if (op === 'z') {
      commands.push({ type: 'Z' });
      cur = start;
      previous = op;
      skip();
      continue;
    }
    do {
      let next: Point;
      switch (op) {
        case 'm':
        case 'l':
          next = point();
          commands.push({ type: op === 'm' ? 'M' : 'L', ...next });
          if (op === 'm') start = next;
          break;
        case 'h':
          next = { x: base().x + number(), y: cur.y };
          commands.push({ type: 'L', ...next });
          break;
        case 'v':
          next = { x: cur.x, y: base().y + number() };
          commands.push({ type: 'L', ...next });
          break;
        case 'c':
        case 's': {
          const c1 = op === 'c' ? point() : reflect('cs');
          control = point();
          next = point();
          commands.push(cubicTo(c1, control, next));
          break;
        }
        case 'q':
        case 't': {
          control = op === 'q' ? point() : reflect('qt');
          next = point();
          // The cubic with the same curve: its control points are two thirds of the way from each end to the control.
          commands.push(cubicTo(twoThirds(cur, control), twoThirds(next, control), next));
          break;
        }
        default: {
          const arc: Arc = { rx: number(), ry: number(), rotation: number(), large: flag(), sweep: flag() };
          next = point();
          arcTo(commands, cur, arc, next);
        }
      }
      cur = next;
      previous = op;
      if (op === 'm') op = 'l';
    } while (moreNumbers());
  }
  // A sum or an arc can overflow though every number read is finite: the PDF would hold "Infinity" or "NaN".
  const finite = commands.every((command) =>
    FIELDS[command.type].every((key) => Number.isFinite((command as unknown as Record<string, number>)[key])),
  );
  if (!finite) throw new InvalidOptionError(`Invalid ${what}: a coordinate out of range — must be a finite number`);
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

/** The numbers each type of command holds, besides its `type`. */
const FIELDS = {
  M: ['x', 'y'],
  L: ['x', 'y'],
  C: ['x1', 'y1', 'x2', 'y2', 'x', 'y'],
  Z: [],
} as const satisfies Record<PathCommand['type'], readonly string[]>;
const COMMAND_TYPES = Object.keys(FIELDS) as PathCommand['type'][];

/** A path already parsed, checked: commands with finite numbers, the first one an `M`. */
function checkedCommands(what: string, commands: readonly PathCommand[]): readonly PathCommand[] {
  checkedArray(what, commands);
  commands.forEach((command, index) => {
    const name = `${what}[${index}]`;
    checkedObject(name, command);
    const type = checkedChoice(`${name} type`, command.type, COMMAND_TYPES);
    for (const key of FIELDS[type])
      checkedNumber(`${name} ${key}`, (command as unknown as Record<string, number>)[key]);
  });
  if (commands[0]?.type !== 'M') {
    const found = commands.length === 0 ? 'an empty array' : `a first command of type ${commands[0].type}`;
    throw new InvalidOptionError(`Invalid ${what}: ${found} — must be a path that starts with an M command`);
  }
  return commands;
}

/** `d` as a list of paths, each as commands: path data read, commands checked, before anything is drawn. */
function resolvePaths(what: string, d: Parameters<typeof drawSvgPath>[1]): readonly (readonly PathCommand[])[] {
  const list: readonly unknown[] = typeof d === 'string' ? [d] : checkedArray(what, d);
  if (list.length === 0) {
    throw new InvalidOptionError(`Invalid ${what}: an empty array — must hold at least one path`);
  }
  // Commands are objects: a list that starts with a string or a list is several paths, else it is one parsed path.
  const paths = typeof list[0] === 'string' || Array.isArray(list[0]) ? list : [list];
  return paths.map((path, index) =>
    typeof path === 'string'
      ? parsePath(`${what}[${index}]`, path)
      : checkedCommands(`${what}[${index}]`, path as readonly PathCommand[]),
  );
}

/** The viewBox checked: four numbers, the size above 0. */
function checkedViewBox(what: string, viewBox: SvgPathOptions['viewBox']): readonly [number, number, number, number] {
  if (viewBox === undefined) return SVG_PATH.viewBox;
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

/** The jsPDF call that paints the path built so far, for each paint style. */
const PAINT = { F: 'fill', S: 'stroke', FD: 'fillStroke' } as const satisfies Record<Mode, string>;

/**
 * Draws SVG paths in a square of `size` mm: one path data string, several (the `<path>` elements of an icon), or paths
 * `parseSvgPath` has already read (one list of commands, or a list of them), so an icon drawn many times is parsed once.
 * The `viewBox` is fitted to the square, so an icon drawn for 24 units is scaled to any size. Each path is filled with
 * `fill` and outlined with `stroke`: set at least one, else it throws an `InvalidOptionError`. `lineWidth` is in units
 * of the `viewBox`, so the outline scales with the icon. Nothing is clipped to the square. Returns the Y under it.
 *
 * @example
 * ```ts
 * import { drawSvgPath, parseSvgPath } from '@mlt-a/jspdf-toolkit';
 *
 * const y = doc.getYPos();
 * // A Lucide icon, 24 units wide, stroked 1.5 units.
 * const check = parseSvgPath('M20 6 9 17l-5-5');
 * const style = { size: 8, stroke: 'primary', lineWidth: 1.5, lineCap: 'round', lineJoin: 'round' } as const;
 * // Parsed once, drawn twice.
 * drawSvgPath(doc, check, { ...style, x: doc.margins.left, y });
 * drawSvgPath(doc, check, { ...style, x: doc.margins.left + 12, y });
 * ```
 */
export function drawSvgPath(
  ctx: DrawingContext,
  d: string | readonly PathCommand[] | readonly (string | readonly PathCommand[])[],
  options: SvgPathOptions,
): number {
  const what = 'drawSvgPath';
  checkedObject(what, options);
  const x = checkedNumber(`${what} x (mm)`, options.x);
  const y = checkedNumber(`${what} y (mm)`, options.y);
  const size = checkedNumber(`${what} size (mm)`, options.size, POSITIVE);
  const [minX, minY, width, height] = checkedViewBox(`${what} viewBox`, options.viewBox);
  const lineWidth = optionalLineWidth(`${what} lineWidth`, options.lineWidth, SVG_PATH.lineWidth);
  const cap = optionalChoice(`${what} lineCap`, options.lineCap, LINE_CAPS) ?? 'butt';
  const join = optionalChoice(`${what} lineJoin`, options.lineJoin, LINE_JOINS) ?? 'miter';
  const colors = resolvePaintColors(ctx, what, options);
  const paths = resolvePaths(`${what} d`, d);

  // One uniform scale for both axes, the view box centered in the square (SVG's xMidYMid meet).
  const scale = size / Math.max(width, height);
  const left = x + (size - width * scale) / 2 - minX * scale;
  const top = y + (size - height * scale) / 2 - minY * scale;
  const px = (value: number) => left + value * scale;
  const py = (value: number) => top + value * scale;

  return withDrawingState(ctx, () => {
    const { doc } = ctx;
    const mode = applyPaint(doc, { ...colors, lineWidth: lineWidth * scale, cap, join });
    for (const commands of paths) {
      for (const command of commands) {
        if (command.type === 'M') doc.moveTo(px(command.x), py(command.y));
        else if (command.type === 'L') doc.lineTo(px(command.x), py(command.y));
        else if (command.type === 'C') {
          doc.curveTo(px(command.x1), py(command.y1), px(command.x2), py(command.y2), px(command.x), py(command.y));
        } else doc.close();
      }
      doc[PAINT[mode]]();
    }
    return y + size;
  });
}
