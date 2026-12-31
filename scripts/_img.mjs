import sharp from "sharp";
import { readdir } from "node:fs/promises";
const files = ["public/favicon-32.png","public/favicon-64.png","public/icon.png","public/logo.jpeg","../logo.jpeg"];
for (const f of files) {
  try {
    const m = await sharp(f).metadata();
    console.log(f, "->", m.width + "x" + m.height, m.format, "alpha:" + m.hasAlpha);
  } catch (e) { console.log(f, "ERR", e.message); }
}
