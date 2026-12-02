---
title: signatureZone
---

# signatureZone

One or two signature boxes, with an optional line above them.

<!-- preview: signature-zone -->

![Two signature boxes under a caption](../images/components/signature-zone.png)

```ts
doc.signatureZone(
  [
    { label: 'The client', sublabel: 'Jane Smith, CEO' },
    { label: 'The supplier', sublabel: 'John Doe' },
  ],
  { caption: 'Signed in London on May 22, 2026' },
);
```

## An e-signature anchor

`anchorKey` hands the box to `renderAnchor`, where you place the tag your e-signature provider looks for.

<!-- preview: signature-zone-anchor -->

![A single signature box with an anchor tag](../images/components/signature-zone-anchor.png)

```ts
import { setFont } from '@mlt-a/jspdf-toolkit';

doc.signatureZone([{ label: 'The client', sublabel: 'Jane Smith, CEO', anchorKey: 'client' }], {
  height: 30,
  renderAnchor: (ctx, box, key) => {
    setFont(ctx, 'body', 'regular', 8);
    ctx.doc.setTextColor(ctx.theme.colors.subtle);
    ctx.doc.text(`{{sign:${key}}}`, box.x + 3, box.y + box.height - 3);
  },
});
```

## The page of the anchor

An e-signature provider places the signature on the finished PDF, by page and position. The page a box is drawn on is
not always its page in the PDF: a table of contents filled by `finalize()` inserts pages before the content that comes
after it. Take `ctx.pageReference()` in `renderAnchor` and read its `page` once the document is finalized: it is the
physical page of the PDF, covers included. Its `label` is the number its footer prints.

```ts
import { PDFDocument, type PageReference, type SignatureBoxBounds } from '@mlt-a/jspdf-toolkit';

const doc = new PDFDocument();
doc.cover('Service agreement', { variant: 'wave' });
doc.tableOfContents();
doc.heading('Terms').paragraph('The client accepts the terms above.');

// Keyed: keepTogether draws the zone more than once, and the last call is the real one.
const anchors = new Map<string, { page: PageReference; box: SignatureBoxBounds }>();
doc.keepTogether(() => {
  doc.signatureZone([{ label: 'The client', sublabel: 'Jane Smith, CEO', anchorKey: 'client' }], {
    renderAnchor: (ctx, box, key) => {
      anchors.set(key, { page: ctx.pageReference(), box });
    },
  });
});

// Finalizes the document: the pages are final from here.
const pdf = doc.toBuffer();

// Points, from the top left of the page, as the box is in mm.
const MM_TO_PT = 72 / 25.4;
const places = [...anchors].map(([key, { page, box }]) => ({
  key,
  page: page.page,
  left: box.x * MM_TO_PT,
  top: box.y * MM_TO_PT,
  width: box.width * MM_TO_PT,
  height: box.height * MM_TO_PT,
}));
console.log(pdf.byteLength, places);
```

A provider that measures from the bottom of the page takes `(doc.pageHeight - box.y - box.height) * MM_TO_PT`. Reading
`page` before `finalize()` throws a `PdfToolkitError`, and so does a reference taken in a measuring pass of
`keepTogether`: the map above keeps the last one.

## A signature image

`image` draws a scanned signature in the box: a name given to `registerImage`, or image data.

```ts
import { loadImageFromPath } from '@mlt-a/jspdf-toolkit/node';

doc.registerImage('signature', loadImageFromPath('./signature.png'));
doc.signatureZone([{ label: 'The supplier', sublabel: 'John Doe', image: 'signature' }]);
```

## Without a frame

`border: false` draws no outline around the boxes. The label, sublabel and image keep their place in the box, so a
signature can stand alone, without a frame.

```ts
doc.signatureZone([{ label: 'The advisor', sublabel: 'Jane Smith' }], { caption: 'Signed in London', border: false });
```

`padded: false` also aligns the content on the left edge of the box, under the caption, which starts there:

```ts
doc.signatureZone([{ label: 'The advisor', sublabel: 'Jane Smith' }], {
  caption: 'Signed in London',
  border: false,
  padded: false,
});
```

## An item

<!-- options: SignatureItem -->

| Option         | Type     | Default                               | Description                                                                                                                                        |
| -------------- | -------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`        | `string` | required                              | Line at the top of the box, in italics, e.g. `'Client'`; wrapped to the box.                                                                       |
| `sublabel`     | `string` |                                       | Detail under the label (signer name and role), wrapped to the box and muted.                                                                       |
| `image`        | `string` |                                       | Signature image: a name given to `registerImage`, or image data. Drawn as large as it fits under the text of the box, its ratio kept, on the left. |
| `imageOffsetX` | `number` | 4, or 0 when the zone is not `padded` | Distance (mm) from the box left edge to the image; a negative value moves it left.                                                                 |
| `imageOffsetY` | `number` | just under the label and sublabel     | Distance (mm) from the box top to the image; a negative value moves it up.                                                                         |
| `anchorKey`    | `string` |                                       | Marks the box as a signature spot of an e-signature flow: `renderAnchor` is called on it with this key.                                            |

<!-- /options -->

## Options

`signatureZone(items, options?)`:

<!-- options: SignatureZoneOptions -->

| Option         | Type                                                                        | Default               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `height`       | `number`                                                                    | 30                    | Height (mm) of every box; grows to hold the label, sublabel and image.                                                                                                                                                                                                                                                                                                                                                                                    |
| `gap`          | `number`                                                                    | `SPACING.xlarge`      | Space (mm) between the two boxes: 0 or more.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `caption`      | `string`                                                                    |                       | Line above the boxes, in italics, e.g. the place and date of signature. Not drawn without a box.                                                                                                                                                                                                                                                                                                                                                          |
| `spaceAfter`   | `number`                                                                    | `theme.spacing.block` | Space (mm) under the boxes.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `border`       | `boolean`                                                                   | `true`                | Whether each box is framed. `false` draws no outline: the label, sublabel, image and anchor keep their place in the box, and the box height and the bounds given to `renderAnchor` do not change.                                                                                                                                                                                                                                                         |
| `padded`       | `boolean`                                                                   | `true`                | Whether the content of each box is set in from its left and right edges (4 mm). `false` aligns the label, sublabel and image on the left edge of the box, and so on the `caption`, which starts there: use it with `border: false`, where the inset leaves the box looking shifted right. The text wraps to the full width of the box. The top and bottom padding, the box height for a given text, and the bounds given to `renderAnchor` do not change. |
| `renderAnchor` | `(ctx: DrawingContext, box: SignatureBoxBounds, anchorKey: string) => void` |                       | Called on every box that declares an `anchorKey` and has no `image`, after the box is drawn: place an e-signature anchor there. A box that already carries a signature image gets no anchor. `ctx.pageReference()` gives the page the box ends up on once the document is finalized.                                                                                                                                                                      |

<!-- /options -->

`renderAnchor` receives the bounds of the box:

<!-- options: SignatureBoxBounds -->

| Option   | Type     | Default  | Description                                |
| -------- | -------- | -------- | ------------------------------------------ |
| `x`      | `number` | required | Left edge (mm), from the left of the page. |
| `y`      | `number` | required | Top edge (mm), from the top of the page.   |
| `width`  | `number` | required | Width (mm).                                |
| `height` | `number` | required | Height (mm).                               |

<!-- /options -->

## Rules

- **Throws** an `InvalidOptionError` for more than two items, a `height` that is not above 0, and a `gap` that leaves
  the boxes no width, besides the checks every block makes (see [errors](errors.md#what-a-block-checks)). An empty list
  of items draws nothing.
- **Width**: two boxes share the reading column, `gap` between them; a box alone takes half of it, on the left. A
  label and a sublabel longer than their box wrap to it, and the box grows to hold them.
- **Border**: every box is framed; `border: false` draws no outline, and nothing else moves (the box height and the
  bounds given to `renderAnchor` stay the same).
- **Padding**: the label, sublabel and image are set in 4 mm from the left edge of the box; `padded: false` puts them
  on the edge, in line with the caption, and the text wraps to the full width of the box. The box height for a given
  text, the bounds given to `renderAnchor` and the vertical padding stay the same.
- **Image**: drawn as large as it fits under the label and the sublabel, its ratio kept, on the left of the box; the box
  grows to hold it when `height` is too small. `imageOffsetX` and `imageOffsetY` move it.
- **Warns** when an `image` is neither a registered name nor readable image data: the box is drawn without it.
- **Anchors**: `renderAnchor` is called for every box with an `anchorKey` and no `image`, after the box is drawn.
  `ctx.pageReference()` gives the page the box ends up on, once the document is finalized.
- **Across pages**: the zone, its caption included, is never split. One
  [taller than a page](flow-control.md#taller-than-a-page) overflows it, with a warning.
- **In a column**: the boxes share the reading column of the column.
- `computeSignatureZoneHeight(ctx, items, options)` returns the height of the zone, without `spaceAfter`.
