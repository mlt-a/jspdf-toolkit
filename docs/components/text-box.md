---
title: Text boxes
---

# Text boxes

A block of text set at a position, and measured with the same numbers. They are the text primitive of a layout you draw
yourself (a slide, a card, a poster), where every box has a place and a size: any registered family, a size in points,
letter spacing, a line height as a multiple of the size, `**bold**` and `*italic*` inline, `\n`, four alignments, and a
limit of lines ending in an ellipsis. `drawTextBox` and `measureTextBox` take the document as a `DrawingContext`, like
every [custom component](custom-components.md), and are not fluent methods.

<!-- preview: text-box -->

![A card sized by its measured text, a justified column cut by an ellipsis, and a centered tracked label](../images/components/text-box.png)

```ts
import { drawRect, drawTextBox, measureTextBox } from '@mlt-a/jspdf-toolkit';

const font = { family: doc.theme.typography.fontFamily };
const x = doc.margins.left;
const gap = 6;
const width = 54;

const note = 'Revenue grew **12 %** over the year, carried by *recurring* contracts and a better renewal rate.';
const story =
  'A longer text, justified, that is cut after three lines. Whatever does not fit is replaced by an ellipsis, so the column never grows.';
const card = { width, font, size: 9, lineHeight: 1.5, markup: true } as const;

// The card is as tall as its text: measure, then draw the box under the text.
const padding = 3;
const measured = measureTextBox(doc, note, { ...card, width: width - 2 * padding });
const height = measured.height + 2 * padding;
doc.ensureSpace(height + 8);
const y = doc.getYPos();

drawRect(doc, { x, y, width, height, radius: 2, fill: 'surface' });
drawTextBox(doc, note, { ...card, x: x + padding, y: y + padding, width: width - 2 * padding, color: 'text' });
drawTextBox(doc, story, {
  ...card,
  x: x + width + gap,
  y,
  align: 'justify',
  maxLines: 3,
  ellipsis: true,
});
// A tracked label: the size is in points, and so is the letter spacing.
drawTextBox(doc, 'QUARTERLY REVIEW', {
  x,
  y: y + height + 2,
  width: 2 * width + gap,
  font: { family: font.family, bold: true },
  size: 7,
  charSpace: 1.2,
  align: 'center',
  color: 'primary',
});
doc.endBlock(y + height + 2 + 5, doc.resolveSpaceAfter());
```

Both functions draw and measure from the same layout, so `measureTextBox` gives the height, the lines and the width that
`drawTextBox` then draws, whatever the options. `drawTextBox` moves no position and returns what `measureTextBox` would.

## Options

`measureTextBox(ctx, text, options)` takes the options that decide the lines; `drawTextBox(ctx, text, options)` adds a
position, a color, and a `height` with a `valign`. `width`, `height`, `x` and `y` are in mm, from the top left of the page; `size` and `charSpace` are in points,
as a style sheet gives them.

<!-- options: TextBoxOptions -->

| Option       | Type            | Default                                                                                          | Description                                                                                                                                                                                                                                                                |
| ------------ | --------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `x`          | `number`        | required                                                                                         | Left edge (mm) of the box, from the left of the page.                                                                                                                                                                                                                      |
| `y`          | `number`        | required                                                                                         | Top edge (mm) of the box, from the top of the page.                                                                                                                                                                                                                        |
| `color`      | `ColorInput`    | the `text` color of the theme                                                                    | Text color: a palette token or a hex color.                                                                                                                                                                                                                                |
| `height`     | `number`        | the box is as tall as its lines                                                                  | Height (mm) of the box, above 0: the lines are placed in it as `valign` says, in one layout.                                                                                                                                                                               |
| `valign`     | `TextBoxVAlign` | `'top'`                                                                                          | With `height`: where the block of lines sits in the box, `'top'`, `'middle'` or `'bottom'`. A block taller than the box overflows the side it is not anchored to, both sides when `'middle'`. Setting it without `height` throws.                                          |
| `width`      | `number`        | none, so only `\n` breaks a line, and the box is as wide as its widest line                      | Width (mm) of the box: the lines wrap to it, `charSpace` counted. Above 0.                                                                                                                                                                                                 |
| `font`       | `TextBoxFont`   | required                                                                                         | Family, weight and slant of the text.                                                                                                                                                                                                                                      |
| `size`       | `number`        | required                                                                                         | Font size (pt): a finite number above 0.                                                                                                                                                                                                                                   |
| `lineHeight` | `number`        | the theme `lineHeightFactor`                                                                     | Distance between two baselines, as a multiple of `size`: a finite number above 0.                                                                                                                                                                                          |
| `charSpace`  | `number`        | 0                                                                                                | Space (pt) added after every letter: a finite number, negative to tighten. It counts in the wrap and the width.                                                                                                                                                            |
| `align`      | `TextBoxAlign`  | `'left'`                                                                                         | Alignment of the lines in the box. `'justify'` stretches the typed spaces of every line but the last one of each paragraph (the end of the text, or the line before a `\n`), and the last line of a text cut by `ellipsis`; the words keep their own face and `charSpace`. |
| `maxLines`   | `number`        | no limit                                                                                         | Most lines the box takes: an integer from 1. The rest of the text is cut.                                                                                                                                                                                                  |
| `ellipsis`   | `boolean`       | `false`                                                                                          | With `maxLines`: ends the last line in `…` when text was cut, the longest start that fits.                                                                                                                                                                                 |
| `markup`     | `boolean`       | `false`                                                                                          | Reads `**bold**` and `*italic*` in the text as emphasis, as `richText` does, `\*` writing a star.                                                                                                                                                                          |
| `ascent`     | `number`        | the ascender the font file publishes; a built-in font takes the ascent the built-in blocks use   | Height of the font's ascent above the baseline, as a share of `size`, to set the baseline in its line: a finite number from 0.                                                                                                                                             |
| `descent`    | `number`        | the descender the font file publishes; a built-in font takes the descent the built-in blocks use | Depth of the font's descent below the baseline, as a share of `size`: a finite number from 0.                                                                                                                                                                              |

<!-- /options -->

The `font` is a `TextBoxFont`:

<!-- options: TextBoxFont -->

| Option   | Type      | Default  | Description                                                                                         |
| -------- | --------- | -------- | --------------------------------------------------------------------------------------------------- |
| `family` | `string`  | required | A family registered with the `fonts` document option (or a built-in one), whatever the theme names. |
| `bold`   | `boolean` | `false`  | Bold face, through `theme.typography.weights`.                                                      |
| `italic` | `boolean` | `false`  | Italic style on top of the weight.                                                                  |

<!-- /options -->

Both return a `TextBoxMetrics`: the `height` (mm) of the lines, their `lineCount`, the text of each in `lines`, and the
`width` (mm) of the widest one. A text with nothing in it measures 0 and draws nothing.

## Rules

- **The line**: a line is `lineHeight × size` tall and the text sits in it as CSS sets it, half the leading above and
  half under: the baseline is `(lineHeight × size − (ascent + descent)) / 2 + ascent` under the top of the line. A
  position read off a web page carries over. The default `ascent` and `descent` are the ascender and descender
  the font file publishes, the ones the built-in blocks use for a built-in font; give other metrics (`ascent: 0.97`,
  `descent: 0.25` for a font whose ascent is 97 % of its size) to match a browser to the point.
- **Letter spacing** counts in the wrap, in the width and in the alignment: it separates the letters of a line, not the
  last one from the edge. Every face of a marked-up text takes it.
- **Markup** is the one of [richText](rich-text.md), on the same flow: `**bold**`, `*italic*`, `***both***`, `\*` for a
  star. A run takes the face of the box and adds its emphasis to it: in a bold box, `*word*` is bold italic. A face the
  family lacks falls back on the closest one, with a warning. Without `markup`, a star is a star.
- **Line breaks**: `\n` forces a line, and a blank line is one line of its own. A word wider than the box is cut as
  `paragraph` cuts it, an email or a URL at its separators.
- **Justification** stretches the typed spaces only, so a word keeps its face and its letter spacing. The last line of
  each paragraph, the line before a `\n` and the last line of a text cut by `ellipsis` stay ragged. A line with no
  space to stretch stays as it is.
- **`maxLines`** keeps the first lines. With `ellipsis`, the last one ends in `…` after the longest start that fits the
  box, in the face of the last word kept; a text that fits is left alone.
- **Without a `width`**: nothing wraps, only `\n` breaks a line, and the box is as wide as its widest line,
  `charSpace` counted. It sizes a label that goes in a pill or a bar. `align` then works within that widest line, from
  `x`, and `'justify'` stretches the lines to it. `measureTextBox` and `drawTextBox` agree here too.
- **`height` and `valign`**: with a `height`, `drawTextBox` places the whole block in its box in one layout: `'top'`
  (the default) from `y`, `'middle'` with the free room split in two, `'bottom'` against the lower edge. Lines taller
  than the box overflow the side that is not anchored. `valign` without a `height` throws. The metrics are the same as
  without them: the block sits `(height − metrics.height) × 0, ½ or 1` under `y`.
- **Width**: `width` of the metrics is the widest line as laid out, so a justified text that stretches reports the width of
  the box.
- **Throws** an `InvalidOptionError` before drawing for a text that is no string, a position, `charSpace`, `ascent` or
  `descent` that is not a finite number (below 0 for the last two), a `width`, `height`, `size` or `lineHeight` that is not above 0,
  a `maxLines` that is not a whole number from 1, a family that is not registered (the message lists the ones that are),
  an `align` that is none of the four, a `valign` that is none of the three or set without a `height`, or a flag that is no boolean. It throws an `InvalidColorError` for a color that is
  neither a palette token nor a hex color.
- **State**: the font, the colors and the fill found before the call are in force after it.
- **No flow**: it does not break a page, wrap to the frame or clip. A block that draws it reserves its room first with
  `measureTextBox`, as in the example above.
