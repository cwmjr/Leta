// Generates the browser and home-screen icons from the Split Frame symbol (the brand profile's "Brass on Navy"):
//   src/app/favicon.ico      16, 32 and 48 pixels
//   src/app/apple-icon.png   180 pixels, for phones' home screens
//
//   node scripts/make-brand-icons.mts
//
// At 16 and 32 pixels the symbol is redrawn on the pixel grid, with strokes and gaps of whole pixels, so the two
// brackets stay apart in a browser tab. Larger sizes use the symbol's own shape (src/components/brand/split-frame.tsx).

import { writeFileSync } from "node:fs";
import sharp from "sharp";

const NAVY = "#111C2D";
const BRASS = "#A48551";

/** The symbol as drawn in the app: a 300 × 240 grid. */
const SYMBOL = `<path d="M0 0H212V54H54V186H0Z"/><path d="M300 240H88V186H246V54H300Z"/>`;

/** The symbol on a 16-pixel grid: 14 × 12, strokes and gaps of 2. */
const SMALL = `<path d="M1 2H11V4H3V12H1Z"/><path d="M15 14H5V12H13V4H15Z"/>`;

function tile(size: number, { radius }: { radius: number }): string {
  if (size <= 32) {
    const k = size / 16;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${size * radius}" fill="${NAVY}"/><g transform="scale(${k})" fill="${BRASS}" shape-rendering="crispEdges">${SMALL}</g></svg>`;
  }
  const width = size * 0.64;
  const scale = width / 300;
  const x = (size - width) / 2;
  const y = (size - 240 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${size * radius}" fill="${NAVY}"/><g transform="translate(${x} ${y}) scale(${scale})" fill="${BRASS}">${SYMBOL}</g></svg>`;
}

const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();

/** An .ico of PNG images, which every current browser reads. */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(async (size) => ({ size, data: await png(tile(size, { radius: 0.2 })) })));
writeFileSync("src/app/favicon.ico", ico(images));
// Phones round the corners themselves, so the touch icon is square.
writeFileSync("src/app/apple-icon.png", await png(tile(180, { radius: 0 })));
console.log("Wrote src/app/favicon.ico and src/app/apple-icon.png");
