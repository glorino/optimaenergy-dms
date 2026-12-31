/**
 * Regenerates every brand asset from the supplied Optima Energy logo:
 *
 *   src/app/favicon.ico      multi-size ICO (16/32/48) — what browsers request first
 *   public/favicon-32.png    tab icon
 *   public/favicon-64.png    tab icon (high-DPI)
 *   public/apple-touch-icon.png   180x180 iOS home-screen icon
 *   public/icon-maskable.png 512x512 with safe-area padding (PWA / Android)
 *   public/og.png            1200x630 social card — the image WhatsApp, Slack,
 *                            Teams and iMessage show when the link is shared
 *
 * Run: npm run brand:assets   (requires `sharp`)
 */
import sharp from "sharp";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = path.join(root, "public", "icon.png"); // 512 square mark
const WORDMARK = path.join(root, "public", "logo.jpeg"); // 1080x533 full logo
const BLACK = { r: 0, g: 0, b: 0 };
const ORANGE = { r: 255, g: 156, b: 8 };

/** Square icon tiles: mark centred on the brand's black field. */
async function tile(size, padRatio = 0) {
  const inner = Math.round(size * (1 - padRatio * 2));
  const mark = await sharp(MARK).resize(inner, inner, { fit: "cover" }).png().toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 3, background: BLACK },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toBuffer();
}

/** ICO container with PNG-encoded entries (supported by every modern browser). */
async function writeIco() {
  const sizes = [16, 32, 48];
  const images = await Promise.all(sizes.map((s) => tile(s)));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(sizes.length, 4);

  let offset = 6 + sizes.length * 16;
  const entries = [];
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i];
    const data = images[i];
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette colours
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }

  await writeFile(
    path.join(root, "src", "app", "favicon.ico"),
    Buffer.concat([header, ...entries, ...images]),
  );
}

/** 1200x630 social card: full wordmark on black with an orange accent rule. */
async function writeOg() {
  const W = 1200;
  const H = 630;
  const logoWidth = 860;
  const logo = await sharp(WORDMARK)
    .resize(logoWidth, Math.round((533 / 1080) * logoWidth), { fit: "fill" })
    .png()
    .toBuffer();

  const logoMeta = await sharp(logo).metadata();
  const left = Math.round((W - logoWidth) / 2);
  const top = Math.round((H - logoMeta.height) / 2) - 10;

  await sharp({ create: { width: W, height: H, channels: 3, background: BLACK } })
    .composite([
      // Orange accent rule under the wordmark.
      {
        input: {
          create: {
            width: 320,
            height: 8,
            channels: 3,
            background: ORANGE,
          },
        },
        left: Math.round((W - 320) / 2),
        top: top + logoMeta.height + 46,
      },
      { input: logo, left, top },
    ])
    .png({ quality: 90 })
    .toFile(path.join(root, "public", "og.png"));
}

await writeIco();
await tile(32).then((b) => writeFile(path.join(root, "public", "favicon-32.png"), b));
await tile(64).then((b) => writeFile(path.join(root, "public", "favicon-64.png"), b));
await tile(180).then((b) => writeFile(path.join(root, "public", "apple-touch-icon.png"), b));
await tile(512, 0.14).then((b) =>
  writeFile(path.join(root, "public", "icon-maskable.png"), b),
);
await writeOg();

for (const f of [
  "src/app/favicon.ico",
  "public/favicon-32.png",
  "public/favicon-64.png",
  "public/apple-touch-icon.png",
  "public/icon-maskable.png",
  "public/og.png",
]) {
  const full = path.join(root, f);
  if (f.endsWith(".ico")) {
    const { stat } = await import("node:fs/promises");
    const s = await stat(full);
    console.log(`  ${f}  16/32/48  ico  ${s.size} bytes`);
    continue;
  }
  const m = await sharp(full).metadata();
  console.log(`  ${f}  ${m.width}x${m.height}  ${m.format}`);
}
console.log("Brand assets regenerated.");
