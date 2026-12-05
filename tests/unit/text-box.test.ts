import { describe, expect, it } from 'vitest';

import { ASCENT_RATIO, DESCENT_RATIO, PT_TO_MM, ascentMm, descentMm, lineHeightMm } from '../../src/core/constants';
import { InvalidOptionError } from '../../src/core/errors';
import type { TextBoxMeasureOptions, TextBoxOptions } from '../../src/drawing/text-box';
import { drawTextBox, measureTextBox } from '../../src/drawing/text-box';
import { trackedWidth } from '../../src/drawing/text-lines';
import { INTER_FAMILY, interFonts } from '../../src/fonts/inter';
import { fontMetrics } from '../../src/fonts/resolve';
import { LONG, makeDoc, near, recordTexts, sameColor, scanPage, textOf } from './helpers';

const FONT = { family: 'helvetica' };
const BOX: TextBoxOptions = { x: 10, y: 20, width: 60, font: FONT, size: 12, lineHeight: 1.5 };

/** The text marks of page 1, in painting order. */
const textMarks = (doc: ReturnType<typeof makeDoc>) =>
  scanPage(doc, 1).marks.flatMap((mark) => (mark.kind === 'text' ? [mark] : []));

/** Width (mm) of `value` set in `style` at `size` pt, with `charSpace` mm between letters. */
function widthOf(doc: ReturnType<typeof makeDoc>, value: string, size: number, style = 'normal', charSpace = 0) {
  doc.doc.setFont('helvetica', style);
  doc.doc.setFontSize(size);
  return trackedWidth(doc.doc, value, charSpace);
}

describe('drawTextBox', () => {
  it('sets the baseline in its line as CSS does, from the top of the box', () => {
    const doc = makeDoc();
    const texts = recordTexts(doc);
    drawTextBox(doc, 'Hello', BOX);
    const lineHeight = lineHeightMm(12, 1.5);
    expect(texts).toHaveLength(1);
    near(texts[0].x, 10);
    near(texts[0].y, 20 + (lineHeight - (ascentMm(12) + descentMm(12))) / 2 + ascentMm(12));
    expect(textMarks(doc)[0].size).toBe(12);
  });

  it('takes the ascent and the descent of the font as shares of the size', () => {
    const doc = makeDoc();
    const texts = recordTexts(doc);
    drawTextBox(doc, 'Hello', { ...BOX, ascent: 1, descent: 0.25 });
    const size = 12 * PT_TO_MM;
    near(texts[0].y, 20 + (lineHeightMm(12, 1.5) - 1.25 * size) / 2 + size);
  });

  it('sets the baseline from the ascender and descender of the font file', () => {
    const doc = makeDoc({ fonts: interFonts });
    const texts = recordTexts(doc);
    drawTextBox(doc, 'Hello', { ...BOX, font: { family: INTER_FAMILY } });
    const { ascent, descent } = fontMetrics(doc.doc, INTER_FAMILY, 'normal');
    const size = 12 * PT_TO_MM;
    near(texts[0].y, 20 + (lineHeightMm(12, 1.5) - (ascent + descent) * size) / 2 + ascent * size);
  });

  it('steps one line height per line, and breaks at a line feed', () => {
    const doc = makeDoc();
    const texts = recordTexts(doc);
    const metrics = drawTextBox(doc, 'One\nTwo\n\nFour', BOX);
    expect(metrics.lines).toEqual(['One', 'Two', '', 'Four']);
    expect(texts.map((call) => call.lines[0])).toEqual(['One', 'Two', 'Four']);
    const step = lineHeightMm(12, 1.5);
    near(texts[1].y - texts[0].y, step);
    near(texts[2].y - texts[0].y, 3 * step);
    near(metrics.height, 4 * step);
    expect(metrics.lineCount).toBe(4);
  });

  it('defaults the line height to the theme factor and the color to the text color', () => {
    const doc = makeDoc();
    const metrics = drawTextBox(doc, 'One\nTwo', { x: 10, y: 20, width: 60, font: FONT, size: 12 });
    near(metrics.height, 2 * lineHeightMm(12, doc.theme.typography.lineHeightFactor));
    expect(sameColor(textMarks(doc)[0].color, doc.theme.colors.text)).toBe(true);
  });

  it('draws in any registered family, at any size in points, in a color of its own', () => {
    const doc = makeDoc();
    drawTextBox(doc, 'Serif', { ...BOX, font: { family: 'times' }, size: 30, color: '#AA0000' });
    drawTextBox(doc, 'Sans', { ...BOX, y: 60 });
    const [serif, sans] = textMarks(doc);
    expect(serif.font).not.toBe(sans.font);
    expect(serif.size).toBe(30);
    expect(sameColor(serif.color, '#AA0000')).toBe(true);
    expect(sameColor(sans.color, doc.theme.colors.text)).toBe(true);
  });

  it('spaces the letters in points, and counts the spacing in the wrap and the width', () => {
    const doc = makeDoc();
    const text = 'Alpha Beta Gamma';
    const room = widthOf(doc, text, 12) + 0.1;
    expect(measureTextBox(doc, text, { ...BOX, width: room }).lineCount).toBe(1);
    const tracked = measureTextBox(doc, text, { ...BOX, width: room, charSpace: 1 });
    expect(tracked.lineCount).toBe(2);

    const single = drawTextBox(doc, 'Alpha', { ...BOX, charSpace: 2 });
    near(single.width, widthOf(doc, 'Alpha', 12, 'normal', 2 * PT_TO_MM));
    near(textMarks(doc)[0].charSpace, 2 * PT_TO_MM);
  });

  it('wraps a word wider than the box instead of overflowing', () => {
    const doc = makeDoc();
    const { lines, width } = measureTextBox(doc, 'Short ' + 'W'.repeat(40), { ...BOX, width: 30 });
    expect(lines.length).toBeGreaterThan(2);
    expect(width).toBeLessThanOrEqual(30);
  });

  describe('markup', () => {
    it('sets bold and italic in the same flow, in the family and size of the box', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const metrics = drawTextBox(doc, 'Plain **bold** and *slanted* end', { ...BOX, markup: true });
      expect(metrics.lines).toEqual(['Plain bold and slanted end']);
      expect(texts.map((call) => [call.lines[0], call.fontStyle])).toEqual([
        ['Plain', 'normal'],
        ['bold', 'bold'],
        ['and', 'normal'],
        ['slanted', 'italic'],
        ['end', 'normal'],
      ]);
      expect(new Set(textMarks(doc).map((mark) => mark.size))).toEqual(new Set([12]));
    });

    it('adds the emphasis to the face of the box', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      drawTextBox(doc, 'Heavy *and slanted*', {
        ...BOX,
        font: { family: 'helvetica', bold: true, italic: false },
        markup: true,
      });
      expect(texts.map((call) => call.fontStyle)).toEqual(['bold', 'bolditalic']);
    });

    it('leaves the stars alone without markup', () => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, 'A **star** text', BOX);
      expect(lines).toEqual(['A **star** text']);
    });

    it('spaces the letters of every face, and wraps a bold word with the others', () => {
      const doc = makeDoc();
      drawTextBox(doc, 'One **two** three **four** five six seven', {
        ...BOX,
        width: 40,
        charSpace: 0.5,
        markup: true,
      });
      const marks = textMarks(doc);
      expect(marks.length).toBeGreaterThan(4);
      for (const mark of marks) near(mark.charSpace, 0.5 * PT_TO_MM);
    });

    it('keeps a word glued to the bold one before it', () => {
      const doc = makeDoc();
      expect(measureTextBox(doc, 'See **this**, now', { ...BOX, markup: true }).lines).toEqual(['See this, now']);
    });
  });

  describe('alignment', () => {
    const text = 'Alpha beta';

    it.each([
      ['by default', undefined, 0],
      ['left', 'left', 0],
      ['center', 'center', 0.5],
      ['right', 'right', 1],
    ] as const)('sets a line from the box edge, letter spacing counted: %s', (_, align, share) => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const { width } = drawTextBox(doc, text, { ...BOX, align, charSpace: 1 });
      near(texts[0].x, 10 + (60 - width) * share);
    });

    it('aligns every line on its own width', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      drawTextBox(doc, 'Alpha beta\nWider line here', { ...BOX, align: 'right' });
      near(texts[0].x + texts[0].widths[0], 70);
      near(texts[1].x + texts[1].widths[0], 70);
    });

    it('justifies every line but the last of a paragraph, and the one before a line feed', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const metrics = drawTextBox(doc, LONG.slice(0, 160) + '\n' + LONG.slice(0, 20), {
        ...BOX,
        align: 'justify',
        font: { family: 'helvetica' },
      });
      expect(metrics.lineCount).toBeGreaterThan(3);
      near(metrics.width, 60);
      // The right edge of the last word of each line: full for a stretched line, short for the last of a paragraph.
      const edges = new Map<number, number>();
      for (const call of texts) edges.set(call.y, Math.max(edges.get(call.y) ?? 0, call.x + call.widths[0]));
      const ends = [...edges.values()];
      const full = ends.filter((edge) => Math.abs(edge - 70) < 0.01);
      expect(full).toHaveLength(ends.length - 2);
      expect(ends.at(-1)!).toBeLessThan(69);
    });

    it('reports the text of a justified line with its spaces', () => {
      const doc = makeDoc();
      const left = measureTextBox(doc, LONG, BOX);
      const justified = measureTextBox(doc, LONG, { ...BOX, align: 'justify' });
      expect(justified.lines).toEqual(left.lines);
    });

    it('justifies lines of mixed faces and letter spacing, each word keeping its own face', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const metrics = drawTextBox(doc, 'Aaa **bold** bbb *slanted* ccc ddd eee fff ggg hhh iii jjj kkk lll', {
        ...BOX,
        width: 50,
        align: 'justify',
        charSpace: 0.4,
        markup: true,
      });
      expect(metrics.lineCount).toBeGreaterThan(1);
      near(metrics.width, 50);
      const marks = textMarks(doc);
      for (const mark of marks) near(mark.charSpace, 0.4 * PT_TO_MM);
      expect(textOf(texts, 'bold').fontStyle).toBe('bold');
      expect(textOf(texts, 'slanted').fontStyle).toBe('italic');
      // The first line is stretched: no word sits at its natural place.
      expect(metrics.lines[0]).toContain('Aaa bold bbb');
    });
  });

  describe('maxLines', () => {
    const text = 'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau';

    it('keeps the first lines and cuts the rest', () => {
      const doc = makeDoc();
      const all = measureTextBox(doc, text, { ...BOX, width: 40 });
      const metrics = drawTextBox(doc, text, { ...BOX, width: 40, maxLines: 2 });
      expect(all.lineCount).toBeGreaterThan(2);
      expect(metrics.lines).toEqual(all.lines.slice(0, 2));
      near(metrics.height, 2 * lineHeightMm(12, 1.5));
    });

    it('ends the last line in an ellipsis that fits, the longest start possible', () => {
      const doc = makeDoc();
      const options = { ...BOX, width: 40, maxLines: 2, ellipsis: true };
      const metrics = drawTextBox(doc, text, options);
      expect(metrics.lineCount).toBe(2);
      const last = metrics.lines[1];
      expect(last.endsWith('…')).toBe(true);
      expect(metrics.width).toBeLessThanOrEqual(40 + 1e-6);
      expect(text.startsWith(metrics.lines[0] + ' ' + last.slice(0, -1))).toBe(true);
      // The next letter, past the space, would not leave two lines.
      const start = last.slice(0, -1);
      const longer = text.slice(0, text.indexOf(start) + start.length + 2).trimEnd() + '…';
      expect(measureTextBox(doc, longer, { ...options, maxLines: undefined }).lineCount).toBeGreaterThan(2);
    });

    it('adds no ellipsis to a text that fits', () => {
      const doc = makeDoc();
      const metrics = measureTextBox(doc, 'Short text', { ...BOX, maxLines: 2, ellipsis: true });
      expect(metrics.lines).toEqual(['Short text']);
      const exact = measureTextBox(doc, 'One\nTwo', { ...BOX, maxLines: 2, ellipsis: true });
      expect(exact.lines).toEqual(['One', 'Two']);
    });

    it.each([
      ['One\nTwo\nThree', ['One', 'Two…']],
      ['a\nb\nc\nd', ['a', 'b', 'c…']],
    ])('cuts at a line feed: %j', (value, expected) => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, value, { ...BOX, maxLines: expected.length, ellipsis: true });
      expect(lines).toEqual(expected);
    });

    it.each([
      ['Paragraph one\n\nParagraph two', 1, ['Paragraph one…']],
      ['A\n\n\nB', 2, ['A…']],
    ])('keeps every letter before a blank line at the cut: %j', (value, maxLines, expected) => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, value, { ...BOX, width: 100, maxLines, ellipsis: true });
      expect(lines).toEqual(expected);
    });

    it('ends in an ellipsis alone when a single line leaves no room for a word', () => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, 'Wwwwwwwwwwwwwwwwwwwwww', {
        ...BOX,
        width: 6,
        maxLines: 1,
        ellipsis: true,
      });
      expect(lines).toHaveLength(1);
      expect(lines[0].endsWith('…')).toBe(true);
    });

    it('never takes more than maxLines, in a box narrower than the ellipsis', () => {
      const doc = makeDoc();
      const { lineCount } = measureTextBox(doc, 'Alpha beta gamma', { ...BOX, width: 3, maxLines: 1, ellipsis: true });
      expect(lineCount).toBe(1);
    });

    it('cuts through the faces and spaces of a marked-up text, the ellipsis in the last face', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const markup = '**Hello** *x* world and a good many more words to cut away';
      const options = { ...BOX, markup: true, maxLines: 1, ellipsis: true };
      for (const width of [14, 15, 16, 17, 18, 20, 24, 30]) {
        const { lines } = measureTextBox(doc, markup, { ...options, width });
        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toMatch(/ …$/);
      }
      drawTextBox(doc, markup, { ...options, width: 12 });
      expect(texts[0].fontStyle).toBe('bold');
      expect(texts.at(-1)!.lines[0].endsWith('…')).toBe(true);
    });

    it('leaves the last line of a cut text ragged when justified', () => {
      const doc = makeDoc();
      const options = { ...BOX, width: 40, maxLines: 2, ellipsis: true };
      const justified = measureTextBox(doc, text, { ...options, align: 'justify' });
      const left = measureTextBox(doc, text, options);
      expect(justified.lines[1]).toBe(left.lines[1]);
      expect(justified.width).toBeCloseTo(40, 2);
    });
  });

  describe('measureTextBox', () => {
    const cases: [string, string, Partial<TextBoxOptions>][] = [
      ['plain', LONG, {}],
      ['tracked', LONG, { charSpace: 0.7, size: 10 }],
      ['line feeds', 'One\n\nTwo three\nFour', { align: 'center' }],
      ['marked up', 'A **bold** and *italic* word, then ' + LONG, { markup: true, charSpace: 0.3 }],
      ['justified', LONG, { align: 'justify', markup: true }],
      ['right', LONG, { align: 'right', size: 8, lineHeight: 1.2 }],
      ['limited', LONG, { maxLines: 3 }],
      ['ellipsis', LONG, { maxLines: 3, ellipsis: true, markup: true }],
      ['serif', LONG, { font: { family: 'times', bold: true } }],
      ['empty', '', {}],
      ['empty marked up', '', { markup: true }],
      ['no width', 'One\nTwo three\n' + LONG, { width: undefined }],
      ['no width, centered', 'One\nTwo three', { width: undefined, align: 'center', charSpace: 0.5 }],
      ['no width, justified', 'One\nTwo three four\nFive', { width: undefined, align: 'justify', markup: true }],
    ];

    it.each(cases)('gives what drawTextBox draws: %s', (_, text, extra) => {
      const options: TextBoxOptions = { ...BOX, ...extra };
      const measured = measureTextBox(makeDoc(), text, options);
      const drawn = drawTextBox(makeDoc(), text, options);
      expect(drawn).toEqual(measured);
      near(measured.height, measured.lineCount * lineHeightMm(options.size, options.lineHeight!));
    });

    it('takes no position and no color', () => {
      const options: TextBoxMeasureOptions = { width: 60, font: FONT, size: 12 };
      expect(measureTextBox(makeDoc(), 'One\nTwo', options).lineCount).toBe(2);
    });

    it('ignores the height and the vertical alignment of a box', () => {
      const doc = makeDoc();
      const options = { ...BOX, height: 80, valign: 'bottom' } as const;
      expect(measureTextBox(doc, 'One\nTwo', options)).toEqual(measureTextBox(doc, 'One\nTwo', BOX));
    });

    it('draws nothing', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      measureTextBox(doc, LONG, { ...BOX, markup: true, maxLines: 2, ellipsis: true });
      expect(texts).toEqual([]);
    });

    it('reports the widest line, at its natural width', () => {
      const doc = makeDoc();
      const { width, lines } = measureTextBox(doc, 'Alpha\nAlpha beta gamma', { ...BOX, align: 'center' });
      expect(lines).toHaveLength(2);
      near(width, widthOf(doc, 'Alpha beta gamma', 12));
    });
  });

  describe('without a width', () => {
    const font = { family: 'helvetica' };

    it('breaks at line feeds only, and measures the widest line, letter spacing counted', () => {
      const doc = makeDoc();
      const first = 'The first line is much longer than any width a caller would have to guess';
      const { lines, width, lineCount } = measureTextBox(doc, `${first}\nShort`, { font, size: 12, charSpace: 0.5 });
      expect(lines).toEqual([first, 'Short']);
      expect(lineCount).toBe(2);
      near(width, widthOf(doc, first, 12, 'normal', 0.5 * PT_TO_MM));
    });

    it('does not wrap a marked-up text either', () => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, 'Some **bold** words and *slanted* ones, ' + LONG, {
        font,
        size: 12,
        markup: true,
      });
      expect(lines).toHaveLength(1);
    });

    it('measures a label as a box of its own width would', () => {
      const doc = makeDoc();
      const label = 'QUARTERLY REVIEW';
      const free = measureTextBox(doc, label, { font, size: 7, charSpace: 1.2 });
      const boxed = measureTextBox(doc, label, { font, size: 7, charSpace: 1.2, width: free.width + 0.01 });
      expect(boxed.lines).toEqual(free.lines);
      near(boxed.width, free.width);
    });

    it('aligns the lines within the widest one from x', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const { width } = drawTextBox(doc, 'Wider line here\nShort', { x: 10, y: 20, font, size: 12, align: 'right' });
      near(texts[0].x + texts[0].widths[0], 10 + width);
      near(texts[1].x + texts[1].widths[0], 10 + width);
    });

    it('stretches the justified lines to the widest one, the last of a paragraph apart', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const { width } = drawTextBox(doc, 'a b c d e f g h i j k l\nTwo words\nEnd', {
        x: 10,
        y: 20,
        font,
        size: 12,
        align: 'justify',
      });
      // Every line but the last ends a paragraph or is followed by a line feed: nothing stretches.
      const widest = Math.max(...texts.map((call) => call.x - 10 + call.widths[0]));
      near(widest, width);
    });

    it('cuts at maxLines and ends in an ellipsis on the last line feed', () => {
      const doc = makeDoc();
      const { lines } = measureTextBox(doc, 'One\nTwo\nThree', { font, size: 12, maxLines: 2, ellipsis: true });
      expect(lines).toEqual(['One', 'Two…']);
    });
  });

  describe('height and valign', () => {
    const lineHeight = lineHeightMm(12, 1.5);
    const baseline = (lineHeight - (ascentMm(12) + descentMm(12))) / 2 + ascentMm(12);
    const box = { ...BOX, height: 40 };

    it.each([
      ['top by default', undefined, 0],
      ['top', 'top', 0],
      ['middle', 'middle', 0.5],
      ['bottom', 'bottom', 1],
    ] as const)('places the block in its box: %s', (_, valign, share) => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      const metrics = drawTextBox(doc, 'One\nTwo', { ...box, valign: valign });
      const free = 40 - 2 * lineHeight;
      near(texts[0].y, 20 + free * share + baseline);
      near(texts[1].y - texts[0].y, lineHeight);
      near(metrics.height, 2 * lineHeight);
    });

    it('lays the block out once, whatever the alignment', () => {
      const doc = makeDoc();
      const middle = drawTextBox(doc, LONG, { ...box, valign: 'middle', align: 'justify' });
      const top = measureTextBox(doc, LONG, { ...BOX, align: 'justify' });
      expect(middle).toEqual(top);
    });

    it('overflows the side it is not anchored to when the lines are taller than the box', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      drawTextBox(doc, 'One\nTwo\nThree\nFour', { ...BOX, height: 2 * lineHeight, valign: 'bottom' });
      near(texts[0].y, 20 - 2 * lineHeight + baseline);
    });

    it('moves nothing without a height', () => {
      const doc = makeDoc();
      const texts = recordTexts(doc);
      drawTextBox(doc, 'One', BOX);
      near(texts[0].y, 20 + baseline);
    });
  });

  it('warns once per face a family lacks, and draws the closest one', () => {
    const doc = makeDoc();
    doc.doc.addFont('Courier-Oblique', 'Plain', 'normal');
    const before = doc.warnings.length;
    drawTextBox(doc, 'Plain', { ...BOX, font: { family: 'Plain', italic: true } });
    expect(doc.warnings.length).toBeGreaterThan(before);
    expect(doc.warnings.at(-1)).toContain('"Plain"');
  });

  it('leaves the position of the document and its page alone', () => {
    const doc = makeDoc();
    const y = doc.getYPos();
    drawTextBox(doc, LONG, { ...BOX, y: 250, width: 40 });
    expect(doc.getYPos()).toBe(y);
    expect(doc.doc.getNumberOfPages()).toBe(1);
  });

  it('rejects an unknown family and says which ones exist', () => {
    const doc = makeDoc();
    expect(() => drawTextBox(doc, 'x', { ...BOX, font: { family: 'Nope' } })).toThrow(
      /Unknown drawTextBox font family "Nope".*helvetica/,
    );
    expect(() => measureTextBox(doc, 'x', { ...BOX, font: { family: 'Nope' } })).toThrow(InvalidOptionError);
  });
});

describe('fontMetrics', () => {
  it('reads the ascender and descender a font file publishes, as shares of the size', () => {
    const doc = makeDoc({ fonts: interFonts });
    for (const style of ['normal', 'bold', 'italic'] as const) {
      const { ascent, descent } = fontMetrics(doc.doc, INTER_FAMILY, style);
      near(ascent, 0.969);
      near(descent, 0.241);
    }
  });

  it('takes the ratios of the built-in blocks for a built-in font', () => {
    const doc = makeDoc();
    expect(fontMetrics(doc.doc, 'helvetica', 'bold')).toEqual({ ascent: ASCENT_RATIO, descent: DESCENT_RATIO });
    expect(fontMetrics(doc.doc, 'Times', 'normal')).toEqual({ ascent: ASCENT_RATIO, descent: DESCENT_RATIO });
  });
});
