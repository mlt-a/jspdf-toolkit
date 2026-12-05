---
title: Vector paths
---

# Vector paths

Draws the `d` of an SVG `<path>`: an icon, a glyph or a logo kept as text, scaled to any size and painted in a color of
your choice. A path is the same data an icon set such as [Lucide](https://lucide.dev) ships, so its icons draw as they
are. `drawSvgPath` takes the document as a `DrawingContext`, like every [custom component](custom-components.md), and is
not a fluent method; it is the companion of the [shapes](shapes.md), placed by coordinates.

<!-- preview: svg-path -->

![A check mark, a magnifier and a speech bubble, stroked, and the bubble in a disk](../images/components/svg-path.png)

```ts
import { drawCircle, drawSvgPath } from '@mlt-a/jspdf-toolkit';

const size = 14;
const spaceAfter = doc.resolveSpaceAfter();
doc.ensureSpace(size + spaceAfter);
const y = doc.getYPos();
const x = doc.margins.left;
// Strokes of 1.5 units on a 24 unit grid, rounded: the Lucide style.
const icon = { size, stroke: 'primary', lineWidth: 1.5, lineCap: 'round', lineJoin: 'round' } as const;

drawSvgPath(doc, 'M20 6 9 17l-5-5', { ...icon, x, y });
// Several paths make one icon. A circle is two arcs.
drawSvgPath(doc, ['M3 11a8 8 0 1 0 16 0 8 8 0 1 0-16 0', 'm21 21-4.3-4.3'], { ...icon, x: x + 20, y });
drawSvgPath(doc, 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z', { ...icon, x: x + 40, y });

// The same icon in a disk, in white: a smaller square, centered on the disk.
drawCircle(doc, { cx: x + 67, cy: y + size / 2, radius: 7, fill: 'primary' });
drawSvgPath(doc, 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z', { ...icon, x: x + 62, y: y + 2, size: 10, stroke: '#FFFFFF' });
doc.endBlock(y + size, spaceAfter);
```

`size` is the side of a square, in mm, that the `viewBox` is fitted to. A path drawn on a 24 unit grid is scaled by
`size / 24`, and its outline with it: `lineWidth` is in units of the `viewBox`, not in mm. It returns the Y under the
square, to pass to `doc.endBlock`.

## Options

`drawSvgPath(ctx, d, options)`: `d` is one path data string, or a list of them, drawn in turn. It takes paths
`parseSvgPath` has already read too (one list of commands, or a list of them): an icon drawn many times is read once.

<!-- options: SvgPathOptions -->

| Option      | Type                                                                   | Default          | Description                                                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `x`         | `number`                                                               | required         | Left edge (mm) of the square, from the left of the page.                                                                                                                             |
| `y`         | `number`                                                               | required         | Top edge (mm) of the square, from the top of the page.                                                                                                                               |
| `size`      | `number`                                                               | required         | Side (mm) of the square the `viewBox` is fitted in.                                                                                                                                  |
| `viewBox`   | `readonly [minX: number, minY: number, width: number, height: number]` | `[0, 0, 24, 24]` | The part of the path's coordinate space shown, as `[minX, minY, width, height]`. It is scaled to fit the square, keeping its proportions and centered in it, as an SVG `viewBox` is. |
| `fill`      | `ColorInput`                                                           | no fill          | Fill color: a palette token or a hex color. The fill rule is nonzero.                                                                                                                |
| `stroke`    | `ColorInput`                                                           | no outline       | Outline color: a palette token or a hex color.                                                                                                                                       |
| `lineWidth` | `number`                                                               | 1                | Width of the outline, in units of the `viewBox` (1.5 for a Lucide icon), not in mm.                                                                                                  |
| `lineCap`   | `LineCap`                                                              | `'butt'`         | How the ends of an open subpath are cut.                                                                                                                                             |
| `lineJoin`  | `LineJoin`                                                             | `'miter'`        | How the corners of the outline are joined.                                                                                                                                           |

<!-- /options -->

`parseSvgPath(d)` reads path data as a list of `PathCommand`s, in absolute coordinates: `{ type: 'M' | 'L', x, y }`,
`{ type: 'C', x1, y1, x2, y2, x, y }` and `{ type: 'Z' }`. It is what `drawSvgPath` draws from, and serves any use that
needs the points of a path, such as a bounding box.

```ts
import { parseSvgPath } from '@mlt-a/jspdf-toolkit';

// A half circle is two cubic curves.
const commands = parseSvgPath('M5 12a5 5 0 0 1 10 0');
```

## Rules

- **Commands**: all of `M L H V C S Q T A Z`, in upper case (absolute) and lower case (relative). A command repeated
  without its letter, a lineto after a moveto, arc flags with no separator (`a1 1 0 00.5.5`) and numbers like `.5.5`
  or `1e-3` are read as SVG reads them.
- **Arcs** become cubic curves, one per quarter turn at most, as the SVG specification defines it: radii that are too
  small are enlarged until the arc fits, a radius of 0 draws a line, and equal end points draw nothing.
- **Fit**: the `viewBox` keeps its proportions and is centered in the square, as SVG fits it by default. A `viewBox`
  of `[0, 0, 24, 24]` is the grid of Lucide and of most icon sets.
- **Paint**: set `fill` or `stroke`, or both. A path with neither throws. The fill rule is nonzero, and each path of a
  list is painted on its own. The outline defaults are SVG's own: 1 unit wide, butt caps, miter joins.
- **Throws** an `InvalidOptionError` before drawing for path data that is not a string, is empty, does not start with
  a moveto, holds an unknown command or a number or flag that is missing or malformed; for a coordinate, `size`,
  `lineWidth` or `viewBox` size that is not a finite number (above 0 for the last three), a `viewBox` that does not hold
  four numbers, a `lineCap` or `lineJoin` that is none of the three. Path data whose sums or arcs overflow (past
  1e308) throws too, and so do commands already parsed that do not start with an `M`, hold an unknown `type` or a
  number that is not finite. It throws an `InvalidColorError` for a color that
  is neither a palette token nor a hex color.
- **Not clipped**: a path that leaves the `viewBox` leaves the square too. Nothing is clipped, by the square or by the
  page.
- **State**: the font, the colors, the line width, the cap and the join found before a path are in force after it.
- **No flow**: it does not break a page. A block that draws it reserves its room first, as in the example above.
