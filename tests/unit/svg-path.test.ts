import { describe, expect, it } from 'vitest';

import { InvalidOptionError } from '../../src/core/errors';
import type { PathCommand, SvgPathOptions } from '../../src/drawing/svg-path';
import { drawSvgPath, parseSvgPath } from '../../src/drawing/svg-path';
import { curves, drawingState, makeDoc, marksOf, near, pageStream, sameColor, setForeignState } from './helpers';

/** The curve of a quarter turn: how far a control point stands from its end, as a multiple of the radius. */
const K = (4 / 3) * (Math.SQRT2 - 1);

type Cubic = Extract<PathCommand, { type: 'C' }>;

/** A curve with its control points rounded to the thousandth, to read and compare them. */
const rounded = (commands: PathCommand[]) =>
  commands.map((command) =>
    Object.fromEntries(
      Object.entries(command).map(([key, value]) => [
        key,
        typeof value === 'number' ? Math.round(value * 1000) / 1000 : value,
      ]),
    ),
  );

const cubicsOf = (commands: PathCommand[]) => commands.filter((command): command is Cubic => command.type === 'C');

describe('parseSvgPath', () => {
  it('reads absolute moves, lines, horizontals and verticals', () => {
    expect(parseSvgPath('M1 2 L3 4 H10 V20')).toEqual([
      { type: 'M', x: 1, y: 2 },
      { type: 'L', x: 3, y: 4 },
      { type: 'L', x: 10, y: 4 },
      { type: 'L', x: 10, y: 20 },
    ]);
  });

  it.each([
    ['moves, lines, horizontals and verticals', 'm1 2 l2 2 h7 v16', 'M1 2 L3 4 H10 V20'],
    ['cubic curves', 'M0 0 c1 2 3 4 5 6', 'M0 0 C1 2 3 4 5 6'],
    ['smooth cubic curves', 'M0 0 c1 2 3 4 5 6 s4 2 5 4', 'M0 0 C1 2 3 4 5 6 S9 8 10 10'],
    ['quadratic curves', 'M0 0 q3 6 6 0', 'M0 0 Q3 6 6 0'],
    ['smooth quadratic curves', 'M0 0 Q3 6 6 0 t6 0', 'M0 0 Q3 6 6 0 T12 0'],
    ['arcs', 'M2 3 a5 5 0 0 1 10 0', 'M2 3 A5 5 0 0 1 12 3'],
  ])('reads %s relative to the current point as it reads them absolute', (_what, relative, absolute) => {
    expect(parseSvgPath(relative)).toEqual(parseSvgPath(absolute));
  });

  it('takes the first moveto of a relative path as absolute', () => {
    expect(parseSvgPath('m5 5')).toEqual([{ type: 'M', x: 5, y: 5 }]);
  });

  it('reads a cubic curve with its two control points', () => {
    expect(parseSvgPath('M0 0 C1 2 3 4 5 6')[1]).toEqual({ type: 'C', x1: 1, y1: 2, x2: 3, y2: 4, x: 5, y: 6 });
  });

  it('reflects the last control point for a smooth cubic, and takes the current point after anything else', () => {
    expect(parseSvgPath('M0 0 C1 2 3 4 5 6 S9 8 10 10')[2]).toEqual({
      type: 'C',
      x1: 7,
      y1: 8,
      x2: 9,
      y2: 8,
      x: 10,
      y: 10,
    });
    expect(parseSvgPath('M1 1 L5 5 S9 8 10 10')[2]).toEqual({ type: 'C', x1: 5, y1: 5, x2: 9, y2: 8, x: 10, y: 10 });
  });

  it('reads a quadratic curve as the cubic that draws the same curve', () => {
    expect(rounded(parseSvgPath('M0 0 Q3 6 6 0'))[1]).toEqual({ type: 'C', x1: 2, y1: 4, x2: 4, y2: 4, x: 6, y: 0 });
  });

  it('reflects the last control point for a smooth quadratic, and takes the current point otherwise', () => {
    // Q ends at (6, 0) with the control (3, 6): T reflects it to (9, -6).
    expect(rounded(parseSvgPath('M0 0 Q3 6 6 0 T12 0'))[2]).toEqual({
      type: 'C',
      x1: 8,
      y1: -4,
      x2: 10,
      y2: -4,
      x: 12,
      y: 0,
    });
    // After a line, the control point is the current point: the curve is a straight line.
    expect(rounded(parseSvgPath('M0 0 L6 0 T12 0'))[2]).toEqual({ type: 'C', x1: 6, y1: 0, x2: 8, y2: 0, x: 12, y: 0 });
  });

  it('does not reflect a quadratic control point for a cubic, nor the other way round', () => {
    expect(parseSvgPath('M0 0 Q3 6 6 0 S9 8 10 10')[2]).toMatchObject({ x1: 6, y1: 0 });
    expect(parseSvgPath('M0 0 C1 2 3 4 5 6 T10 10')[2]).toMatchObject({ x1: 5, y1: 6 });
  });

  it('does not reflect across a close', () => {
    expect(parseSvgPath('M0 0 C1 2 3 4 5 6 Z S9 8 10 10')[3]).toMatchObject({ x1: 0, y1: 0 });
  });

  it('closes a subpath and starts the next one from its start', () => {
    expect(parseSvgPath('M2 3 L10 3 L10 9 Z l1 1')).toEqual([
      { type: 'M', x: 2, y: 3 },
      { type: 'L', x: 10, y: 3 },
      { type: 'L', x: 10, y: 9 },
      { type: 'Z' },
      { type: 'L', x: 3, y: 4 },
    ]);
    expect(parseSvgPath('M2 3 z m5 5')[2]).toEqual({ type: 'M', x: 7, y: 8 });
  });

  it('repeats a command with no letter, a moveto continuing as a lineto', () => {
    expect(parseSvgPath('M0 0 10 0 10 10')).toEqual([
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 10, y: 0 },
      { type: 'L', x: 10, y: 10 },
    ]);
    expect(parseSvgPath('m1 1 2 2 3 3')).toEqual([
      { type: 'M', x: 1, y: 1 },
      { type: 'L', x: 3, y: 3 },
      { type: 'L', x: 6, y: 6 },
    ]);
    expect(parseSvgPath('M0 0 H1 2 V3 4')).toEqual([
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 1, y: 0 },
      { type: 'L', x: 2, y: 0 },
      { type: 'L', x: 2, y: 3 },
      { type: 'L', x: 2, y: 4 },
    ]);
    expect(parseSvgPath('M0 0 c1 1 1 1 1 1 1 1 1 1 1 1')).toHaveLength(3);
  });

  it('reads numbers as SVG writes them', () => {
    expect(parseSvgPath('M.5.5L-1-2 L+1.5e1,2E-1 M1.,2')).toEqual([
      { type: 'M', x: 0.5, y: 0.5 },
      { type: 'L', x: -1, y: -2 },
      { type: 'L', x: 15, y: 0.2 },
      { type: 'M', x: 1, y: 2 },
    ]);
    expect(parseSvgPath('  M\n1\t2 ,\n L 3,4  ')).toHaveLength(2);
  });

  describe('arcs', () => {
    it.each([
      ['a quarter circle', 'M10 0 A10 10 0 0 1 0 10', 1],
      ['a half circle', 'M0 0 a5 5 0 0 1 10 0', 2],
      ['the small arc, counterclockwise', 'M10 0 A10 10 0 0 0 0 10', 1],
      ['the large arc, clockwise', 'M10 0 A10 10 0 1 1 0 10', 3],
      ['the large arc, counterclockwise', 'M10 0 A10 10 0 1 0 0 10', 3],
      ['an arc repeated without its letter', 'M0 0 a5 5 0 0 1 10 0 5 5 0 0 1 10 0', 4],
    ])('turns %s into curves of a quarter turn at most', (_what, d, count) => {
      expect(cubicsOf(parseSvgPath(d))).toHaveLength(count);
    });

    it('draws a quarter circle with the control points of a quarter turn', () => {
      // From (10, 0) to (0, 10) around the origin, clockwise on the page.
      const [arc] = cubicsOf(parseSvgPath('M10 0 A10 10 0 0 1 0 10'));
      expect(arc.x1).toBeCloseTo(10);
      expect(arc.y1).toBeCloseTo(10 * K);
      expect(arc.x2).toBeCloseTo(10 * K);
      expect(arc.y2).toBeCloseTo(10);
      expect(arc).toMatchObject({ x: 0, y: 10 });
    });

    it.each([
      ['clockwise above the chord', 'M0 0 a5 5 0 0 1 10 0', -5],
      ['counterclockwise under the chord', 'M0 0 A5 5 0 0 0 10 0', 5],
    ])('meets at the top of a half circle, %s', (_what, d, top) => {
      const [first, second] = cubicsOf(parseSvgPath(d));
      expect(first.x).toBeCloseTo(5);
      expect(first.y).toBeCloseTo(top);
      expect(second).toMatchObject({ x: 10, y: 0 });
    });

    it.each([
      ['large, clockwise', 'M10 0 A10 10 0 1 1 0 10', { x: 10, y: 10 }],
      ['large, counterclockwise', 'M10 0 A10 10 0 1 0 0 10', { x: 0, y: 0 }],
    ])('goes round the center of the circle for the %s arc', (_what, d, center) => {
      for (const { x, y } of cubicsOf(parseSvgPath(d))) expect(Math.hypot(x - center.x, y - center.y)).toBeCloseTo(10);
    });

    it('takes the short way counterclockwise round (10, 10)', () => {
      const [arc] = cubicsOf(parseSvgPath('M10 0 A10 10 0 0 0 0 10'));
      expect(arc.x1).toBeCloseTo(10 - 10 * K);
      expect(arc.y1).toBeCloseTo(0);
    });

    it('rotates the ellipse', () => {
      // Rotated a quarter turn, the 10 by 5 ellipse is 5 wide and 10 tall around (0, 10).
      const [arc] = cubicsOf(parseSvgPath('M0 0 A10 5 90 0 1 5 10'));
      expect(arc.x1).toBeCloseTo(5 * K);
      expect(arc.y1).toBeCloseTo(0);
      expect(arc.x2).toBeCloseTo(5);
      expect(arc.y2).toBeCloseTo(10 - 10 * K);
      expect(arc).toMatchObject({ x: 5, y: 10 });
    });

    it.each([
      ['enlarges radii that are too small for the end points', 'M0 0 A1 1 0 0 1 10 0', 'M0 0 A5 5 0 0 1 10 0'],
      ['takes the absolute value of a negative radius', 'M10 0 A-10 -10 0 0 1 0 10', 'M10 0 A10 10 0 0 1 0 10'],
      ['reads flags with no separator after them', 'M0 0a1 1 0 00.5.5', 'M0 0 a1 1 0 0 0 0.5 0.5'],
    ])('%s', (_what, d, same) => {
      expect(rounded(parseSvgPath(d))).toEqual(rounded(parseSvgPath(same)));
    });

    it('reads flags separated by a comma', () => {
      expect(parseSvgPath('M0 0 a1 1 0 0,0 .5.5')).toHaveLength(2);
    });

    it.each([
      ['a line for a radius of 0 across', 'M0 0 A0 5 0 0 1 10 0', { type: 'L', x: 10, y: 0 }],
      ['a line for a radius of 0 down', 'M0 0 A5 0 0 0 1 10 3', { type: 'L', x: 10, y: 3 }],
      ['nothing between equal end points', 'M3 4 A5 5 0 0 1 3 4', undefined],
      ['nothing between equal end points, relative', 'M3 4 a5 5 0 1 0 0 0', undefined],
    ])('draws %s', (_what, d, drawn) => {
      expect(parseSvgPath(d).slice(1)).toEqual(drawn === undefined ? [] : [drawn]);
    });

    it('ends on the given point, whatever the rounding', () => {
      expect(cubicsOf(parseSvgPath('M0.1 0.2 A3 3 30 0 1 0.7 0.9')).at(-1)).toMatchObject({ x: 0.7, y: 0.9 });
    });

    it('takes the current point, not a reflected control point, after an arc', () => {
      expect(parseSvgPath('M0 0 A5 5 0 0 1 10 0 S12 3 14 0').at(-1)).toMatchObject({ x1: 10, y1: 0 });
    });
  });

  describe('errors', () => {
    it.each([
      ['an empty string', ''],
      ['white space', ' \n '],
      ['a path that starts with a line', 'L1 1'],
      ['a path that starts with a close', 'Z'],
      ['an unknown command', 'M1 1 X2 2'],
      ['a stray number after a close', 'M1 1 Z 2'],
      ['a stray character', 'M1 1 # 2'],
      ['a missing number', 'M1'],
      ['a command with no number', 'M1 1 L'],
      ['a lone sign', 'M1 1 L - 2'],
      ['a number too large', 'M1 1 L1e999 2'],
      ['a sum too large', 'M1e308 0 l1e308 0'],
      ['an arc too large', 'M0 0 A1e160 1e160 0 0 1 10 0'],
      ['a flag that is no flag', 'M0 0 A1 1 0 2 0 1 1'],
      ['a missing flag', 'M0 0 A1 1 0'],
      ['an arc cut short', 'M0 0 A1 1 0 0 1 5'],
    ])('throws for %s', (_label, d) => {
      expect(() => parseSvgPath(d)).toThrow(InvalidOptionError);
    });

    it('names the path and the place of the error', () => {
      expect(() => parseSvgPath('M1 1 X2 2')).toThrow('Invalid parseSvgPath d: "X2 2" at 5 — must be a command letter');
      expect(() => parseSvgPath('')).toThrow('must be a path that starts with M or m');
      expect(() => parseSvgPath(5 as never)).toThrow('Invalid parseSvgPath d: 5 — must be a string');
    });
  });
});

describe('drawSvgPath', () => {
  it('strokes a path scaled from its viewBox to the square, and returns the Y under the square', () => {
    const doc = makeDoc();
    // Scale 1: a 24 mm square for the 24 units.
    expect(drawSvgPath(doc, 'M2 2 L22 12', { x: 10, y: 20, size: 24, stroke: '#AA0000' })).toBe(44);
    const { fills, strokes } = marksOf(doc);
    const [stroke] = strokes;
    near(stroke.x, 12);
    near(stroke.y, 22);
    near(stroke.width, 20);
    near(stroke.height, 10);
    expect(sameColor(stroke.color, '#AA0000')).toBe(true);
    near(stroke.lineWidth, 1);
    expect(stroke).toMatchObject({ cap: 0, join: 0, op: 'S' });
    expect(fills).toEqual([]);
  });

  it('scales the outline with the path: its width is in viewBox units', () => {
    const doc = makeDoc();
    drawSvgPath(doc, 'M2 2 L22 12', { x: 10, y: 20, size: 12, stroke: 'primary', lineWidth: 1.5 });
    const [stroke] = marksOf(doc).strokes;
    near(stroke.x, 11);
    near(stroke.width, 10);
    near(stroke.lineWidth, 0.75);
    expect(sameColor(stroke.color, doc.theme.colors.primary)).toBe(true);
  });

  it.each([
    ['the PDF defaults', {}, 0, 0],
    ['round ends and joins', { lineCap: 'round', lineJoin: 'round' }, 1, 1],
    ['square ends and bevelled joins', { lineCap: 'square', lineJoin: 'bevel' }, 2, 2],
  ] as const)('strokes with %s', (_what, style, cap, join) => {
    const doc = makeDoc();
    drawSvgPath(doc, 'M2 2 L22 12', { x: 10, y: 20, size: 24, stroke: '#000000', ...style });
    expect(marksOf(doc).strokes[0]).toMatchObject({ cap, join });
  });

  it('leaves the drawing state as it found it, and takes no cap or join from it', () => {
    const doc = makeDoc();
    setForeignState(doc);
    const before = drawingState(doc);
    drawSvgPath(doc, 'M2 2 L22 12', { x: 10, y: 20, size: 24, fill: '#112233', stroke: '#000000', lineWidth: 2 });
    expect(drawingState(doc)).toEqual(before);
    expect(marksOf(doc).strokes[0]).toMatchObject({ cap: 0, join: 0 });
  });

  it('fills a path, and fills and outlines it in one go', () => {
    const doc = makeDoc();
    drawSvgPath(doc, 'M0 0 L12 0 L12 12 Z', { x: 10, y: 20, size: 12, fill: '#112233' });
    drawSvgPath(doc, 'M0 0 L12 0 L12 12 Z', { x: 30, y: 20, size: 12, fill: '#112233', stroke: '#AA0000' });
    const { fills, strokes } = marksOf(doc);
    expect(fills).toHaveLength(2);
    expect(fills[0]).toMatchObject({ op: 'f' });
    expect(fills[1]).toMatchObject({ op: 'B' });
    expect(sameColor(fills[0].color, '#112233')).toBe(true);
    near(fills[0].x, 10);
    near(fills[0].width, 6);
    // The first path is filled only: its stroke belongs to the second.
    expect(strokes).toHaveLength(1);
    expect(pageStream(doc, 1)).toMatch(/^h$/m);
  });

  it('draws every path of a list, each painted on its own', () => {
    const doc = makeDoc();
    drawSvgPath(doc, ['M2 2 L10 2', 'M2 8 L10 8', 'M2 14 L10 14'], { x: 0, y: 0, size: 24, stroke: '#000000' });
    expect(marksOf(doc).strokes).toHaveLength(3);
  });

  it('draws curves, and the arcs of an icon as curves', () => {
    const doc = makeDoc();
    drawSvgPath(doc, 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0', { x: 0, y: 0, size: 24, stroke: '#000000' });
    // A circle of radius 10 around (12, 12): four quarter turns, as many curves.
    const [stroke] = marksOf(doc).strokes;
    near(stroke.x, 2);
    near(stroke.y, 2);
    near(stroke.width, 20);
    near(stroke.height, 20);
    expect(curves(doc)).toBe(4);
  });

  it('fits a viewBox that is not the default, and keeps its proportions centered in the square', () => {
    const doc = makeDoc();
    // 48 by 24 units into a 24 mm square: scale .5, 6 mm of room above and under.
    drawSvgPath(doc, 'M0 0 L48 24', { x: 10, y: 20, size: 24, viewBox: [0, 0, 48, 24], stroke: '#000000' });
    const [wide] = marksOf(doc).strokes;
    near(wide.x, 10);
    near(wide.y, 26);
    near(wide.width, 24);
    near(wide.height, 12);
    const shifted = makeDoc();
    // The origin of the viewBox is (100, 50): its point (110, 60) lands 5 mm in and down.
    drawSvgPath(shifted, 'M110 60 L120 70', { x: 10, y: 20, size: 12, viewBox: [100, 50, 24, 24], stroke: '#000000' });
    const [moved] = marksOf(shifted).strokes;
    near(moved.x, 15);
    near(moved.y, 25);
    near(moved.width, 5);
  });

  describe('paths already parsed', () => {
    const style: SvgPathOptions = { x: 10, y: 20, size: 24, stroke: '#000000' };
    const paths = ['M2 2 L22 12', 'M2 8a4 4 0 0 1 8 0'];
    const streamOf = (d: Parameters<typeof drawSvgPath>[1]) => {
      const doc = makeDoc();
      drawSvgPath(doc, d, style);
      return pageStream(doc, 1);
    };

    it.each([
      ['one path', paths[0], parseSvgPath(paths[0])],
      ['a list of paths', paths, paths.map((path) => parseSvgPath(path))],
      ['a list of paths and path data', paths, [paths[0], parseSvgPath(paths[1])]],
    ])('draws %s as it draws the path data', (_what, data, parsed) => {
      expect(streamOf(parsed)).toBe(streamOf(data));
    });

    it('draws the same icon again without reading it again', () => {
      const icon = parseSvgPath('M20 6 9 17l-5-5');
      const doc = makeDoc();
      drawSvgPath(doc, icon, style);
      drawSvgPath(doc, icon, { ...style, x: 40 });
      expect(marksOf(doc).strokes).toHaveLength(2);
    });
  });
});
