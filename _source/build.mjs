// build.mjs — locks the Dear, Grace page behind the 6-digit code.
//
//   node build.mjs 111326        (or just `node build.mjs` and type the code when asked)
//
// Reads (this folder, PRIVATE):   index.html  style.css  script.js  lock.html  images/us/*.jpg
// Writes (the folder above):      index.html            <- the login page + the scrambled page inside it
//                                 images/us/*.enc       <- the scrambled photos
//
// Keep this _source folder OFF the internet (it is in .gitignore). It holds the readable page,
// the original photos, and this script. Only the files this script writes get published.
//
// Needs Node 18+. No packages to install.

import { webcrypto, randomBytes, createCipheriv, pbkdf2Sync } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";

const SRC = dirname(fileURLToPath(import.meta.url));
const OUT = join(SRC, "..");
const ITER = 600000;                       // PBKDF2 rounds: slows down anyone trying codes one after another

async function getCode() {
  let code = process.argv[2] || process.env.GRACE_CODE;
  if (!code) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    code = (await rl.question("Code (6 digits): ")).trim();
    rl.close();
  }
  if (!/^\d{6}$/.test(code)) { console.error("The code must be exactly 6 digits."); process.exit(1); }
  return code;
}

function seal(key, plain) {                // -> iv(12) + ciphertext + auth tag   (what WebCrypto's AES-GCM expects)
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]);
}

const code = await getCode();
const salt = randomBytes(16);
const key = pbkdf2Sync(code, salt, ITER, 32, "sha256");

/* 1. the readable page, with its CSS and JS folded in so nothing readable is left outside the lock */
let page = readFileSync(join(SRC, "index.html"), "utf8");
const css = readFileSync(join(SRC, "style.css"), "utf8");
const js = readFileSync(join(SRC, "script.js"), "utf8");
if (/<\/script/i.test(js)) throw new Error("script.js contains '</script' which would break the page");
const cssTag = '<link rel="stylesheet" href="style.css">', jsTag = '<script src="script.js"></script>';
if (!page.includes(cssTag) || !page.includes(jsTag)) throw new Error("index.html no longer links style.css / script.js the expected way");
page = page.replace(cssTag, () => `<style>\n${css}\n</style>`).replace(jsTag, () => `<script>\n${js}\n</script>`);

/* 2. photos: every images/us/<file> the page mentions gets scrambled to images/us/<file>.enc */
const outImgs = join(OUT, "images", "us");
mkdirSync(outImgs, { recursive: true });
for (const f of readdirSync(outImgs)) if (f.endsWith(".enc") || /\.(jpe?g|png|webp|gif)$/i.test(f)) rmSync(join(outImgs, f));
const names = [...new Set([...page.matchAll(/images\/us\/([\w.\-]+\.(?:jpe?g|png|webp|gif))/gi)].map((m) => m[1]))];
let imgBytes = 0, written = 0;
for (const name of names) {
  const p = join(SRC, "images", "us", name);
  if (!existsSync(p)) { console.warn(`  ! missing photo, skipped: images/us/${name}`); continue; }
  const sealed = seal(key, readFileSync(p));
  writeFileSync(join(outImgs, name + ".enc"), sealed);
  imgBytes += sealed.length; written++;
}

/* 3. scramble the page and write the public login page around it */
const payload = Buffer.concat([salt, seal(key, Buffer.from(page, "utf8"))]).toString("base64");
let lock = readFileSync(join(SRC, "lock.html"), "utf8");
const a = page.indexOf("<!-- Reusable SVG symbols -->"), b = page.indexOf('<div id="hearts"');
if (a < 0 || b < 0) throw new Error("couldn't find the shared flower symbols in index.html");
lock = lock
  .replace("__SYMBOLS__", () => page.slice(a, b))
  .replace("__ITER__", String(ITER))
  .replace("__PAYLOAD__", () => payload);
writeFileSync(join(OUT, "index.html"), lock);

// sanity check: unlock what we just wrote, the same way the browser will
const raw = Buffer.from(payload, "base64");
const k2 = await webcrypto.subtle.importKey("raw", Buffer.from(code), "PBKDF2", false, ["deriveKey"])
  .then((base) => webcrypto.subtle.deriveKey({ name: "PBKDF2", salt: raw.subarray(0, 16), iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]));
const back = Buffer.from(await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(16, 28) }, k2, raw.subarray(28)));
if (back.toString("utf8") !== page) throw new Error("self-check failed: the scrambled page did not unlock");

console.log(`Locked. Wrote index.html (${(lock.length / 1024).toFixed(0)} KB) and ${written} photo(s) (${(imgBytes / 1024).toFixed(0)} KB) to ${OUT}`);
