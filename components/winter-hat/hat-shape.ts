/**
 * Cap silhouette with a bendable tip. (x, y) is how far the tip has been dragged, in SVG units;
 * (0, 0) is exactly the original v1/v2 outline. The tip point moves fully, nearby control points
 * move in proportion, so the cloth curves instead of sliding as one rigid piece.
 */
export function capPath(x = 0, y = 0): string {
  const f = (n: number) => n.toFixed(2);
  const p = (px: number, py: number, k: number) => `${f(px + x * k)},${f(py + y * k)}`;
  return (
    `M17,52 C9,12 46,-23 98,-26 C142,-28 ${p(178, -8, 0.55)} ${p(190, 30, 1)} ` +
    `C${p(181, 19, 0.8)} ${p(167, 15, 0.35)} 156,20 ` +
    "C168,30 176,42 181,52 C150,45 120,41 98,41 C66,41 36,46 17,52 Z"
  );
}
