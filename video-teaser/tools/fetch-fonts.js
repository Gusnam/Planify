// One-time: download the REAL Planify webfonts (Archivo + Fraunces, same
// css2 request as public/assets/css/planify.css) as local woff2 files so the
// video renders with zero network dependency. Prints @font-face CSS lines
// for src/fonts.ts (format placeholder FONT_URL(file) is replaced there).
const fs = require('fs');
const path = require('path');

const OUT = 'C:/Users/Hp/Desktop/Planify/video-teaser/public/assets/fonts';
const CSS_URL = 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=block';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const isFont = (b) => {
  const sig = b.subarray(0, 4).toString('binary');
  return sig === 'wOF2' || sig === '\x00\x01\x00\x00' || sig === 'OTTO' || sig === 'true';
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const css = await fetch(CSS_URL, { headers: { 'User-Agent': UA } }).then((r) => r.text());
  const wanted = new Map(); // Family-weight -> {url, subset}
  const re = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([\s\S]*?)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const subset = m[1] || 'unknown';
    const body = m[2];
    const fam = /font-family:\s*'([^']+)'/.exec(body)?.[1];
    const wght = /font-weight:\s*(\d+)/.exec(body)?.[1];
    const url = /url\((https:\/\/[^)]+\.woff2)\)/.exec(body)?.[1];
    if (!fam || !wght || !url) continue;
    const key = fam + '-' + wght;
    const prev = wanted.get(key);
    if (!prev || (subset === 'latin' && prev.subset !== 'latin')) wanted.set(key, { url, subset });
  }
  const expect = ['Archivo-400', 'Archivo-500', 'Archivo-600', 'Archivo-700', 'Fraunces-600', 'Fraunces-700'];
  for (const k of expect) if (!wanted.has(k)) throw new Error('missing face ' + k + ' — got: ' + [...wanted.keys()].join(','));
  const urlToFile = new Map(); // css2 serves one variable file per family — reuse it across weights
  const faces = [];
  for (const key of expect) {
    const { url, subset } = wanted.get(key);
    const [fam, w] = key.split('-');
    let file = urlToFile.get(url);
    if (!file) {
      const buf = Buffer.from(await fetch(url, { headers: { 'User-Agent': UA } }).then((r) => r.arrayBuffer()));
      if (!isFont(buf)) throw new Error(key + ' not a font (magic ' + buf.subarray(0, 4).toString('hex') + ')');
      if (buf.length < 20000) throw new Error(key + ' too small: ' + buf.length);
      file = fam + (fam === 'Archivo' ? '-var' : '-var') + '.woff2';
      if (!urlToFile.has(url)) {
        fs.writeFileSync(path.join(OUT, file), buf);
        console.log(file, Math.round(buf.length / 1024) + 'KB', subset, '(shared by ' + key + ')');
      }
      urlToFile.set(url, file);
    }
    faces.push({ fam, w, file, subset });
  }
  console.log('TOTAL', faces.reduce((a, f) => a + f.kb, 0) + 'KB');
  console.log('--- @font-face source for src/fonts.ts ---');
  for (const f of faces) {
    console.log(`@font-face{font-family:'${f.fam}';font-style:normal;font-weight:${f.w};font-display:block;src:url(${f.file}) format('woff2')}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
