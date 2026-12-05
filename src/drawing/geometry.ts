/** A position (mm, or the units of a path). */
export type Point = { x: number; y: number };

/** How far a cubic's control point stands from its end, as a multiple of the radius, for an arc of `delta` radians. */
export const handle = (delta: number) => (4 / 3) * Math.tan(delta / 4);
