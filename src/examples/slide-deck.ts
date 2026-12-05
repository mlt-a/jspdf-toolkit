import {
  PDFDocument,
  createTheme,
  drawArrow,
  drawCircle,
  drawRect,
  drawSvgPath,
  drawTextBox,
  measureTextBox,
} from '../index';
import type { ColorInput, TextBoxOptions } from '../index';
import { exampleFonts, withInter } from './fonts';

// Every position below is in points on a 960 x 540 pt slide; `mm` converts it for the toolkit.
const mm = (points: number) => (points * 25.4) / 72;

const PAPER = '#F6F4EF';
const INK = '#1D1C1A';
const INK_SOFT = '#3B3936';
const INK_MUTED = '#5E5B56';
const PRIMARY = '#1F3A5F';
const PRIMARY_TINT = '#E5E5E4'; // the primary at 8 % over the paper
const ON_PRIMARY = '#CED4DC'; // white at 78 % over the primary
const GOLD = '#D49A2A';
const WHITE = '#FFFFFF';

// Inter's own metrics, so a line sits in its line height where a browser would put it.
const INTER = { ascent: 0.969, descent: 0.242 };

// Lucide icons (ISC license, https://lucide.dev), on a 24 unit grid, drawn with a 1.5 unit round stroke.
const ICONS = {
  search: ['M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0', 'm21 21-4.3-4.3'],
  chart: ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
  check: ['M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0', 'm9 12 2 2 4-4'],
} as const;

type Icon = keyof typeof ICONS;

/** A text box in points: the options a slide gives the toolkit, converted once. */
interface Text extends Pick<TextBoxOptions, 'align' | 'charSpace' | 'markup' | 'maxLines'> {
  x: number;
  y: number;
  width: number;
  size: number;
  lineHeight?: number;
  bold?: boolean;
  color?: ColorInput;
}

function textOptions({ x, y, width, bold, ...rest }: Text) {
  return {
    ...INTER,
    ...rest,
    x: mm(x),
    y: mm(y),
    width: mm(width),
    font: { family: 'Inter', bold },
  };
}

/** Draws `text` and returns the height (pt) it takes. */
function drawText(doc: PDFDocument, text: string, options: Text): number {
  return (drawTextBox(doc, text, textOptions(options)).height * 72) / 25.4;
}

/** The height (pt) `text` takes, to center or stack blocks. */
function textHeight(doc: PDFDocument, text: string, options: Text): number {
  return (measureTextBox(doc, text, textOptions(options)).height * 72) / 25.4;
}

/** A disk with an icon in it. */
function iconDisc(doc: PDFDocument, icon: Icon, cx: number, cy: number, fill: ColorInput, glyph: ColorInput) {
  drawCircle(doc, { cx: mm(cx), cy: mm(cy), radius: mm(22), fill });
  drawSvgPath(doc, [...ICONS[icon]], {
    x: mm(cx - 9),
    y: mm(cy - 9 + 0.8),
    size: mm(18),
    stroke: glyph,
    lineWidth: 1.5,
    lineCap: 'round',
    lineJoin: 'round',
  });
}

/** The footer of a slide: the cabinet on the left, the deck and the page on the right. */
function footer(doc: PDFDocument, page: number) {
  const style = { y: 496, width: 416, size: 12, charSpace: 1.5, color: INK_MUTED } as const;
  drawText(doc, 'NORTHWIND LTD · REG. 04517', { ...style, x: 64 });
  drawText(doc, `QUARTERLY REVIEW · ${page}`, { ...style, x: 480, align: 'right' });
}

/** The side bar and the numbered eyebrow that open every slide but the cover. */
function header(doc: PDFDocument, number: string, eyebrow: string, title: string) {
  drawRect(doc, { x: 0, y: 0, width: mm(12), height: mm(540), fill: PRIMARY });
  drawRect(doc, { x: mm(64), y: mm(64), width: mm(28), height: mm(20), radius: mm(2), fill: PRIMARY });
  drawText(doc, number, {
    x: 64,
    y: 64 + (20 - 12) / 2,
    width: 28,
    size: 12,
    lineHeight: 1,
    bold: true,
    charSpace: 1,
    align: 'center',
    color: WHITE,
  });
  drawText(doc, eyebrow, { x: 100, y: 68, width: 400, size: 12, bold: true, charSpace: 2, color: INK });
  drawText(doc, title, { x: 64, y: 96, width: 832, size: 28, lineHeight: 1.14, bold: true, color: INK });
}

function drawCover(doc: PDFDocument) {
  drawRect(doc, { x: 0, y: 0, width: mm(352), height: mm(540), fill: PRIMARY });
  const name = drawText(doc, 'Northwind', {
    x: 64,
    y: 64,
    width: 240,
    size: 28,
    lineHeight: 1.14,
    bold: true,
    color: WHITE,
  });
  drawRect(doc, { x: mm(64), y: mm(64 + name + 16), width: mm(48), height: mm(2), fill: GOLD });
  drawText(doc, 'Business consultancy\nRegistration 04517\nMember of the Institute', {
    x: 64,
    y: 400,
    width: 240,
    size: 15,
    lineHeight: 1.5,
    color: ON_PRIMARY,
  });

  drawRect(doc, { x: mm(416), y: mm(68), width: mm(8), height: mm(8), fill: PRIMARY });
  drawText(doc, 'INTERNAL REPORT', { x: 432, y: 64, width: 280, size: 12, bold: true, charSpace: 2, color: INK });
  drawText(doc, 'REF. QR-2026-Q4', {
    x: 696,
    y: 64,
    width: 200,
    size: 12,
    charSpace: 1.5,
    align: 'right',
    color: INK_MUTED,
  });

  // The block is centered on the slide from the heights the same options measure.
  const title = { x: 416, width: 480, size: 48, lineHeight: 1.08, bold: true, color: INK } as const;
  const label = { x: 416, width: 480, size: 12, bold: true, charSpace: 2, color: INK_MUTED } as const;
  const person = { x: 416, width: 480, size: 20, lineHeight: 1.4, color: INK } as const;
  const titleText = 'Quarterly\nbusiness review';
  const titleHeight = textHeight(doc, titleText, { ...title, y: 0 });
  const labelHeight = textHeight(doc, 'PREPARED FOR', { ...label, y: 0 });
  const personHeight = textHeight(doc, 'The board of directors', { ...person, y: 0 });
  const total = titleHeight + 14 + 2 + 24 + labelHeight + 8 + personHeight + 24 + labelHeight + 8 + personHeight;
  let y = (540 - total) / 2;

  y += drawText(doc, titleText, { ...title, y });
  drawRect(doc, { x: mm(416), y: mm(y + 14), width: mm(48), height: mm(2), fill: GOLD });
  y += 14 + 2 + 24;
  y += drawText(doc, 'PREPARED FOR', { ...label, y }) + 8;
  y += drawText(doc, 'The board of directors', { ...person, y }) + 24;
  y += drawText(doc, 'ISSUED ON', { ...label, y }) + 8;
  drawText(doc, 'December 4, 2026', { ...person, y });
}

function drawSteps(doc: PDFDocument) {
  header(doc, '01', 'HOW WE WORK', 'From the first call to the signed contract');

  const steps = [
    {
      icon: 'search',
      label: 'STEP 1',
      title: 'Listen',
      body: 'We start from your **goals**, not from our catalog: one call, one page of notes.',
    },
    {
      icon: 'chart',
      label: 'STEP 2',
      title: 'Analyze',
      body: 'Figures from the last *four quarters* are compared with the plan and with the market.',
    },
    {
      icon: 'check',
      label: 'STEP 3',
      title: 'Decide',
      body: 'You receive **one recommendation**, with the reasons and the alternatives we set aside.',
    },
  ] as const;
  const links = ['then', 'so'];

  const top = 152;
  const height = 220;
  const card = (832 - 2 * 48) / 3;

  steps.forEach((step, index) => {
    const x = 64 + index * (card + 48);
    const last = index === steps.length - 1;
    drawRect(doc, {
      x: mm(x),
      y: mm(top),
      width: mm(card),
      height: mm(height),
      radius: mm(4),
      fill: last ? PRIMARY : PRIMARY_TINT,
    });
    drawText(doc, step.label, {
      x: x + 20,
      y: top + 20,
      width: 120,
      size: 12,
      bold: true,
      charSpace: 2,
      color: last ? ON_PRIMARY : INK_MUTED,
    });
    iconDisc(doc, step.icon, x + card - 20 - 22, top + 20 + 22, last ? GOLD : PRIMARY, last ? INK : WHITE);
    const inner = card - 40;
    const used = drawText(doc, step.title, {
      x: x + 20,
      y: top + 84,
      width: inner,
      size: 20,
      lineHeight: 1.2,
      bold: true,
      color: last ? WHITE : INK,
    });
    drawText(doc, step.body, {
      x: x + 20,
      y: top + 84 + used + 8,
      width: inner,
      size: 15,
      lineHeight: 1.5,
      markup: true,
      color: last ? ON_PRIMARY : INK_SOFT,
    });

    if (!last) {
      // The label sits above the arrow; both are centered in the 48 pt gap between two cards.
      const gap = x + card;
      drawText(doc, links[index], {
        x: gap - 4,
        y: top + height / 2 - 24,
        width: 56,
        size: 12,
        align: 'center',
        color: INK_MUTED,
      });
      drawArrow(doc, {
        x1: mm(gap + 8),
        y1: mm(top + height / 2),
        x2: mm(gap + 40),
        y2: mm(top + height / 2),
        color: PRIMARY,
        lineWidth: mm(1),
        head: { length: mm(4), width: mm(4) },
      });
    }
  });

  // A quote under the cards: a gold edge, sized by the text it holds.
  const quote = {
    x: 64 + 24,
    width: 832 - 24,
    size: 20,
    lineHeight: 1.4,
    markup: true,
    color: INK,
  } as const;
  const text = 'A good review is *short*. It says what changed, why it matters and **what to do next**.';
  const quoteTop = 396;
  const quoteHeight = textHeight(doc, text, { ...quote, y: quoteTop });
  drawRect(doc, { x: mm(64), y: mm(quoteTop), width: mm(4), height: mm(quoteHeight), fill: GOLD });
  drawText(doc, text, { ...quote, y: quoteTop });

  footer(doc, 2);
}

/** The slide deck example: two 960 x 540 pt slides laid out by coordinates with the drawing primitives. */
export function buildSlideDeck(): PDFDocument {
  const theme = createTheme(withInter({ name: 'slides', colors: { primary: PRIMARY, background: PAPER } }));

  const doc = new PDFDocument({
    theme,
    fonts: exampleFonts,
    format: [mm(960), mm(540)],
    margins: { top: 0, right: 0, bottom: 0, left: 0 },
    title: 'Quarterly business review',
    author: 'Northwind Ltd',
    subject: 'A slide deck drawn by coordinates',
    keywords: ['slides', 'deck', 'shapes', 'text box'],
  });

  // The slides draw their own folio: no running footer.
  doc.pageFooter(false);

  drawCover(doc);
  doc.addPage();
  drawSteps(doc);

  return doc.finalize();
}
