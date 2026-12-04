import { describe, expect, it } from 'vitest';

import { ARROW, LINE_WIDTH } from '../../src/core/constants';
import { InvalidOptionError } from '../../src/core/errors';
import { drawArrow, drawCircle, drawLine, drawRect } from '../../src/drawing/shapes';
import { sameColor, makeDoc, pageStream, scanPage } from './helpers';

/** The marks a page paints, by kind, in painting order. */
function marksOf(doc: ReturnType<typeof makeDoc>) {
  const { marks } = scanPage(doc, 1);
  return {
    fills: marks.filter((mark) => mark.kind === 'fill'),
    strokes: marks.filter((mark) => mark.kind === 'stroke'),
  };
}

/** The cubic segments a page draws: one per rounded corner. */
const curves = (doc: ReturnType<typeof makeDoc>) => (pageStream(doc, 1).match(/ c$/gm) ?? []).length;

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 2);

/** The box a mark covers, to the hundredth of a millimeter: the page is read back in points. */
function expectBox(
  mark: { x: number; y: number; width: number; height: number },
  x: number,
  y: number,
  w: number,
  h: number,
) {
  near(mark.x, x);
  near(mark.y, y);
  near(mark.width, w);
  near(mark.height, h);
}

describe('drawRect', () => {
  it('fills a rectangle with a free color and returns the Y under it', () => {
    const doc = makeDoc();
    expect(drawRect(doc, { x: 10, y: 20, width: 40, height: 6, fill: '#112233' })).toBe(26);
    const { fills, strokes } = marksOf(doc);
    expect(strokes).toEqual([]);
    expect(fills).toHaveLength(1);
    expect(sameColor(fills[0].color, '#112233')).toBe(true);
    expectBox(fills[0], 10, 20, 40, 6);
    expect(curves(doc)).toBe(0);
  });

  it('outlines a rectangle with the default width, or the one given', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 6, stroke: '#AA0000' });
    drawRect(doc, { x: 10, y: 30, width: 40, height: 6, stroke: 'primary', lineWidth: 1 });
    const { fills, strokes } = marksOf(doc);
    expect(fills).toEqual([]);
    expect(sameColor(strokes[0].color, '#AA0000')).toBe(true);
    near(strokes[0].lineWidth, LINE_WIDTH.normal);
    expect(sameColor(strokes[1].color, doc.theme.colors.primary)).toBe(true);
    near(strokes[1].lineWidth, 1);
  });

  it('fills and outlines in one shape', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 6, fill: '#112233', stroke: '#AA0000' });
    const { fills, strokes } = marksOf(doc);
    expect(fills).toHaveLength(1);
    expect(strokes).toHaveLength(1);
    expect(fills[0]).toMatchObject({ op: 'B' });
  });

  it('rounds every corner with one radius', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 10, radius: 3, fill: '#112233' });
    expect(curves(doc)).toBe(4);
    expectBox(marksOf(doc).fills[0], 10, 20, 40, 10);
  });

  it('takes four equal radii of an object for one radius', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 10, radius: { tl: 2, tr: 2, br: 2, bl: 2 }, fill: '#112233' });
    expect(curves(doc)).toBe(4);
  });

  it('rounds the corners it is given and keeps the others square', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 10, radius: { tl: 4, bl: 4 }, fill: '#112233' });
    expect(curves(doc)).toBe(2);
    const [fill] = marksOf(doc).fills;
    // The curves stay in the box: the control points of a corner never leave it.
    near(fill.x, 10);
    near(fill.y, 20);
    near(fill.width, 40);
    near(fill.height, 10);
  });

  it('rounds the four corners, each with its own radius', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 20, radius: { tl: 1, tr: 2, br: 3, bl: 4 }, stroke: '#112233' });
    expect(curves(doc)).toBe(4);
    const [stroke] = marksOf(doc).strokes;
    near(stroke.x, 10);
    near(stroke.width, 40);
  });

  it('scales radii that do not fit their side down together', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 10, height: 30, radius: { tl: 10, tr: 10 }, fill: '#112233' });
    const [fill] = marksOf(doc).fills;
    near(fill.x, 10);
    near(fill.width, 10);
    // Each radius fell to half the width, so the two corners meet and the curves stay inside the box.
    expect(curves(doc)).toBe(2);
  });

  it('squeezes a single radius that is wider than the box to half of the shorter side', () => {
    const doc = makeDoc();
    drawRect(doc, { x: 10, y: 20, width: 40, height: 6, radius: 50, fill: '#112233' });
    const [fill] = marksOf(doc).fills;
    expectBox(fill, 10, 20, 40, 6);
    expect(curves(doc)).toBe(4);
  });

  it('takes the fill it sets, not the color of the text before it', () => {
    const doc = makeDoc();
    doc.doc.setTextColor('#FF00FF');
    doc.doc.text('Poison', 20, 20);
    drawRect(doc, { x: 10, y: 20, width: 40, height: 6, fill: '#112233' });
    expect(sameColor(marksOf(doc).fills[0].color, '#112233')).toBe(true);
  });

  it('throws without a fill and a stroke, before drawing', () => {
    const doc = makeDoc();
    expect(() => drawRect(doc, { x: 10, y: 20, width: 40, height: 6 })).toThrow(InvalidOptionError);
    expect(pageStream(doc, 1)).not.toMatch(/ re$/m);
  });
});

describe('drawCircle', () => {
  it('draws a disk and returns the Y under it', () => {
    const doc = makeDoc();
    expect(drawCircle(doc, { cx: 30, cy: 40, radius: 5, fill: 'primary' })).toBe(45);
    const [fill] = marksOf(doc).fills;
    expect(sameColor(fill.color, doc.theme.colors.primary)).toBe(true);
    near(fill.x, 25);
    near(fill.y, 35);
    near(fill.width, 10);
    near(fill.height, 10);
  });

  it('draws a ring, or a disk with an outline', () => {
    const doc = makeDoc();
    drawCircle(doc, { cx: 30, cy: 40, radius: 5, stroke: '#AA0000', lineWidth: 0.8 });
    drawCircle(doc, { cx: 60, cy: 40, radius: 5, fill: '#112233', stroke: '#AA0000' });
    const { fills, strokes } = marksOf(doc);
    expect(fills).toHaveLength(1);
    expect(strokes).toHaveLength(2);
    near(strokes[0].lineWidth, 0.8);
    near(strokes[1].lineWidth, LINE_WIDTH.normal);
  });

  it('throws without a fill and a stroke', () => {
    expect(() => drawCircle(makeDoc(), { cx: 30, cy: 40, radius: 5 })).toThrow(InvalidOptionError);
  });
});

describe('drawLine', () => {
  it('draws a solid line in the text color, butt ended, and returns the Y of its lower end', () => {
    const doc = makeDoc();
    expect(drawLine(doc, { x1: 10, y1: 30, x2: 50, y2: 20 })).toBe(30);
    const [stroke] = marksOf(doc).strokes;
    expectBox(stroke, 10, 20, 40, 10);
    expect(stroke).toMatchObject({ cap: 0, dash: { array: [], phase: 0 } });
    expect(sameColor(stroke.color, doc.theme.colors.text)).toBe(true);
    near(stroke.lineWidth, LINE_WIDTH.normal);
  });

  it.each([
    ['butt', 0],
    ['round', 1],
    ['square', 2],
  ] as const)('ends a line with a %s cap', (cap, expected) => {
    const doc = makeDoc();
    drawLine(doc, { x1: 10, y1: 30, x2: 50, y2: 30, cap });
    expect(marksOf(doc).strokes[0].cap).toBe(expected);
  });

  it('draws a dashed, colored, wider line, and leaves the cap and dash behind it', () => {
    const doc = makeDoc();
    drawLine(doc, { x1: 10, y1: 30, x2: 50, y2: 30, color: '#AA0000', lineWidth: 1, dash: [2, 1], cap: 'round' });
    drawLine(doc, { x1: 10, y1: 40, x2: 50, y2: 40 });
    const [dashed, solid] = marksOf(doc).strokes;
    expect(sameColor(dashed.color, '#AA0000')).toBe(true);
    near(dashed.lineWidth, 1);
    expect(dashed.dash.array).toEqual([2, 1]);
    expect(solid).toMatchObject({ cap: 0, dash: { array: [] } });
  });
});

describe('drawArrow', () => {
  it('draws a line that stops at the base of a filled head whose tip is at the end point', () => {
    const doc = makeDoc();
    const head = ARROW.headLength * LINE_WIDTH.normal;
    const width = ARROW.headWidth * LINE_WIDTH.normal;
    const bottom = drawArrow(doc, { x1: 10, y1: 30, x2: 50, y2: 30 });
    const { fills, strokes } = marksOf(doc);
    expect(strokes).toHaveLength(1);
    near(strokes[0].x, 10);
    near(strokes[0].width, 40 - head);
    expect(fills).toHaveLength(1);
    near(fills[0].x, 50 - head);
    near(fills[0].width, head);
    near(fills[0].height, width);
    near(bottom, 30 + width / 2);
    expect(sameColor(fills[0].color, doc.theme.colors.text)).toBe(true);
    expect(sameColor(strokes[0].color, doc.theme.colors.text)).toBe(true);
  });

  it('sizes the head, and draws it in the color asked for', () => {
    const doc = makeDoc();
    drawArrow(doc, { x1: 10, y1: 30, x2: 50, y2: 30, color: '#AA0000', lineWidth: 1, head: { length: 4, width: 6 } });
    const { fills, strokes } = marksOf(doc);
    near(fills[0].width, 4);
    near(fills[0].height, 6);
    near(strokes[0].width, 36);
    expect(sameColor(fills[0].color, '#AA0000')).toBe(true);
    near(strokes[0].lineWidth, 1);
  });

  it('puts a head at both ends with double', () => {
    const doc = makeDoc();
    drawArrow(doc, { x1: 10, y1: 30, x2: 50, y2: 30, head: { length: 4, width: 3 }, double: true });
    const { fills, strokes } = marksOf(doc);
    expect(fills).toHaveLength(2);
    near(fills[0].x, 46);
    near(fills[1].x, 10);
    near(strokes[0].x, 14);
    near(strokes[0].width, 32);
  });

  it('points along a vertical or a slanted line', () => {
    const doc = makeDoc();
    const bottom = drawArrow(doc, { x1: 10, y1: 20, x2: 10, y2: 50, head: { length: 5, width: 4 } });
    near(bottom, 50);
    const [vertical] = marksOf(doc).fills;
    near(vertical.x, 8);
    near(vertical.width, 4);
    near(vertical.y, 45);
    near(vertical.height, 5);
    const slanted = makeDoc();
    drawArrow(slanted, { x1: 10, y1: 10, x2: 40, y2: 50, head: { length: 5, width: 4 } });
    const [diagonal] = marksOf(slanted).fills;
    expect(diagonal.y + diagonal.height).toBeGreaterThan(48);
    expect(diagonal.x + diagonal.width).toBeLessThan(42);
  });

  it('draws an arrow that points up, its head above the start', () => {
    const doc = makeDoc();
    const bottom = drawArrow(doc, { x1: 10, y1: 50, x2: 10, y2: 20, head: { length: 5, width: 4 } });
    near(bottom, 50);
    near(marksOf(doc).fills[0].y, 20);
  });

  it('shortens a head that is longer than the line, and draws no line then', () => {
    const doc = makeDoc();
    drawArrow(doc, { x1: 10, y1: 30, x2: 13, y2: 30, head: { length: 8, width: 2 } });
    const { fills, strokes } = marksOf(doc);
    expect(strokes).toEqual([]);
    near(fills[0].width, 3);
  });

  it('shares the line between two heads that are too long for it', () => {
    const doc = makeDoc();
    drawArrow(doc, { x1: 10, y1: 30, x2: 14, y2: 30, head: { length: 8, width: 2 }, double: true });
    const { fills, strokes } = marksOf(doc);
    expect(strokes).toEqual([]);
    expect(fills).toHaveLength(2);
    near(fills[0].width, 2);
    near(fills[1].width, 2);
  });

  it('throws for two ends on the same point, before drawing', () => {
    const doc = makeDoc();
    expect(() => drawArrow(doc, { x1: 10, y1: 30, x2: 10, y2: 30 })).toThrow(InvalidOptionError);
    expect(pageStream(doc, 1)).not.toMatch(/ [lS]$/m);
  });
});
