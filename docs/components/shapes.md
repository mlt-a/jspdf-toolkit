---
title: Shapes
---

# Shapes

Shapes in a color of your choice, placed by coordinates. They are the primitives of a layout you draw yourself (a slide,
a diagram, a bar): `drawBox` takes one of six presets, these take any color, a radius per corner, a dash and an arrowhead.
They take the document as a `DrawingContext`, like every [custom component](custom-components.md), and are not fluent
methods.

<!-- preview: shapes -->

![A segmented bar, a disk, a dashed line and two arrows](../images/components/shapes.png)

```ts
import { drawArrow, drawCircle, drawLine, drawRect } from '@mlt-a/jspdf-toolkit';

const height = 24;
const spaceAfter = doc.resolveSpaceAfter();
doc.ensureSpace(height + spaceAfter);
const y = doc.getYPos();
const x = doc.margins.left;

// A segmented bar: only its two ends are rounded.
drawRect(doc, { x, y, width: 30, height: 6, radius: { tl: 3, bl: 3 }, fill: '#1F3A5F' });
drawRect(doc, { x: x + 30, y, width: 20, height: 6, fill: '#4B6A8F' });
drawRect(doc, { x: x + 50, y, width: 10, height: 6, radius: { tr: 3, br: 3 }, fill: '#9DB1C9' });

drawCircle(doc, { cx: x + 70, cy: y + 3, radius: 3, fill: 'primary', stroke: '#1F3A5F', lineWidth: 0.6 });
drawLine(doc, { x1: x, y1: y + 12, x2: x + 60, y2: y + 12, dash: [1, 1.5], cap: 'round', color: 'secondary' });
drawArrow(doc, { x1: x, y1: y + 18, x2: x + 36, y2: y + 18, color: 'primary' });
drawArrow(doc, { x1: x + 44, y1: y + 18, x2: x + 80, y2: y + 18, color: 'primary', double: true });
doc.endBlock(y + height, spaceAfter);
```

Every function draws at the coordinates it is given and moves no position. A coordinate is in mm, from the top left of the
page; a shape that leaves the page is clipped by it. Each returns the Y under what it drew, to pass to `doc.endBlock`.

## Options

`drawRect(ctx, options)`:

<!-- options: RectOptions -->

| Option      | Type                    | Default    | Description                                                                                                                                                                                       |
| ----------- | ----------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `x`         | `number`                | required   | Left edge (mm), from the left of the page.                                                                                                                                                        |
| `y`         | `number`                | required   | Top edge (mm), from the top of the page.                                                                                                                                                          |
| `width`     | `number`                | required   | Width (mm).                                                                                                                                                                                       |
| `height`    | `number`                | required   | Height (mm).                                                                                                                                                                                      |
| `radius`    | `number \| CornerRadii` | 0          | Corner radius (mm): one number for every corner, or `{ tl, tr, br, bl }` to round some only (the ends of a segmented bar). Radii that do not fit the sides are scaled down together, as CSS does. |
| `fill`      | `ColorInput`            | no fill    | Fill color: a palette token or a hex color.                                                                                                                                                       |
| `stroke`    | `ColorInput`            | no outline | Outline color: a palette token or a hex color.                                                                                                                                                    |
| `lineWidth` | `number`                | 0.3        | Width (mm) of the outline.                                                                                                                                                                        |

<!-- /options -->

`radius` as an object takes the corners of `CornerRadii`:

<!-- options: CornerRadii -->

| Option | Type     | Default | Description          |
| ------ | -------- | ------- | -------------------- |
| `tl`   | `number` | 0       | Top left corner.     |
| `tr`   | `number` | 0       | Top right corner.    |
| `br`   | `number` | 0       | Bottom right corner. |
| `bl`   | `number` | 0       | Bottom left corner.  |

<!-- /options -->

`drawCircle(ctx, options)`:

<!-- options: CircleOptions -->

| Option      | Type         | Default    | Description                                        |
| ----------- | ------------ | ---------- | -------------------------------------------------- |
| `cx`        | `number`     | required   | Horizontal center (mm), from the left of the page. |
| `cy`        | `number`     | required   | Vertical center (mm), from the top of the page.    |
| `radius`    | `number`     | required   | Radius (mm).                                       |
| `fill`      | `ColorInput` | no fill    | Fill color: a palette token or a hex color.        |
| `stroke`    | `ColorInput` | no outline | Outline color: a palette token or a hex color.     |
| `lineWidth` | `number`     | 0.3        | Width (mm) of the outline.                         |

<!-- /options -->

`drawLine(ctx, options)`:

<!-- options: LineOptions -->

| Option      | Type         | Default                       | Description                                                        |
| ----------- | ------------ | ----------------------------- | ------------------------------------------------------------------ |
| `x1`        | `number`     | required                      | Horizontal start (mm), from the left of the page.                  |
| `y1`        | `number`     | required                      | Vertical start (mm), from the top of the page.                     |
| `x2`        | `number`     | required                      | Horizontal end (mm), from the left of the page.                    |
| `y2`        | `number`     | required                      | Vertical end (mm), from the top of the page.                       |
| `color`     | `ColorInput` | the `text` color of the theme | Line color: a palette token or a hex color.                        |
| `lineWidth` | `number`     | 0.3                           | Line width (mm).                                                   |
| `cap`       | `LineCap`    | `'butt'`                      | How the ends are cut.                                              |
| `dash`      | `number[]`   | a solid line                  | Dash and gap lengths (mm), repeated in turn: 0 or more, not all 0. |

<!-- /options -->

`drawArrow(ctx, options)`, its `head` an `ArrowHead`:

<!-- options: ArrowOptions -->

| Option      | Type         | Default                       | Description                                                                          |
| ----------- | ------------ | ----------------------------- | ------------------------------------------------------------------------------------ |
| `x1`        | `number`     | required                      | Horizontal start (mm), from the left of the page.                                    |
| `y1`        | `number`     | required                      | Vertical start (mm), from the top of the page.                                       |
| `x2`        | `number`     | required                      | Horizontal tip (mm), from the left of the page.                                      |
| `y2`        | `number`     | required                      | Vertical tip (mm), from the top of the page.                                         |
| `color`     | `ColorInput` | the `text` color of the theme | Color of the line and of the head: a palette token or a hex color.                   |
| `lineWidth` | `number`     | 0.3                           | Line width (mm).                                                                     |
| `head`      | `ArrowHead`  |                               | Size of the filled triangular head. A head longer than the line is shortened to fit. |
| `double`    | `boolean`    | `false`                       | Puts a head at the start too.                                                        |

<!-- /options -->

<!-- options: ArrowHead -->

| Option   | Type     | Default                | Description                                                 |
| -------- | -------- | ---------------------- | ----------------------------------------------------------- |
| `length` | `number` | 6 times the line width | Length (mm) along the line.                                 |
| `width`  | `number` | 5 times the line width | Width (mm) across the line, never less than the line width. |

<!-- /options -->

## Rules

- **Throws** an `InvalidOptionError` before drawing for a coordinate that is not a finite number, a `width`, `height`,
  `radius` of a circle, `lineWidth` or head size that is not above 0, a rectangle radius below 0, a `cap` that is none of
  the three, a `dash` that is no list of lengths or holds none above 0. It throws an `InvalidColorError` for a color that
  is neither a palette token nor a hex color.
- **`drawRect` and `drawCircle` need a paint**: a shape with neither `fill` nor `stroke` throws. A color left out is no
  fill, or no outline.
- **Radii** that do not fit a side are scaled down together, as in CSS: a `radius` of 50 on a 6 mm bar gives a pill.
- **Arrows**: the line stops at the base of the head, so the tip stays sharp whatever the line width. A head longer than
  the line is shortened to it, two heads of a `double` arrow sharing the line between them. Two ends on the same point
  throw: there is no direction to point to.
- **State**: the font, the colors, the line width, the cap and the dash found before a shape are in force after it.
- **No flow**: they do not break a page. A block that draws them reserves its room first, as in the example above.
