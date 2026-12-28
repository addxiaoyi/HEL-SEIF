/** Helself 标志由两片以阶梯状留白咬合的拼块组成。 */

export const BRAND_MARK = {
  viewBox: "0 0 64 64",
  markViewBox: "8 8 48 48",
  tilt: "rotate(-10 32 32)",
  corner: 2,
  main: [
    { x: 13, y: 13, width: 29, height: 10 },
    { x: 13, y: 13, width: 11, height: 31 },
    { x: 18, y: 22, width: 15, height: 10 },
  ],
  inset: [
    { x: 42, y: 25, width: 10, height: 26 },
    { x: 27, y: 41, width: 25, height: 10 },
    { x: 35, y: 31, width: 13, height: 13 },
  ],
  tile: { radius: 14, fill: "#853F32", main: "#FFF1DC", inset: "#F6B377" },
  insetColor: "#BE6747",
  colors: {
    ink: "#111315",
    paper: "#F6F3EA",
    lime: "#C8F169",
    pine: "#1D5B4A",
    mint: "#7FE0BF",
    clay: "#F2764F",
  },
};

/**
 * @param {{ frame?: string, accent?: string }} [options]
 */
export function brandMark(options = {}) {
  const { frame = "currentColor", accent = BRAND_MARK.insetColor } = options;
  const { main, inset, corner, tilt } = BRAND_MARK;
  const blocks = [
    ...main.map((box) => ({ box, fill: frame })),
    ...inset.map((box) => ({ box, fill: accent })),
  ];
  const shapes = blocks.map(
    ({ box: { x, y, width, height }, fill }) =>
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${corner}" fill="${fill}"/>`,
  );
  return `<g transform="${tilt}">${shapes.join("")}</g>`;
}

/** 带底板的应用图标。 */
export function brandIcon() {
  const { tile } = BRAND_MARK;
  return `<rect width="64" height="64" rx="${tile.radius}" fill="${tile.fill}"/>${brandMark({ frame: tile.main, accent: tile.inset })}`;
}

/**
 * 输出独立的 SVG 文本。
 * @param {{ tile?: boolean, size?: number, frame?: string }} [options]
 */
export function brandSvg(options = {}) {
  const { tile = true, size = 64, frame } = options;
  const inner = tile ? brandIcon() : brandMark(frame ? { frame } : {});
  const viewBox = tile ? BRAND_MARK.viewBox : BRAND_MARK.markViewBox;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${size}" height="${size}" fill="none">${inner}</svg>`;
}
