// Schaden eines Builds mit der Rechenmaschine von Path of Building für PoE 2. Braucht ein installiertes
// Path of Building und Python, das dem Windows-Paket im Ordner python beiliegt. Fehlt eines, bietet die Seite die Ansicht nicht an.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const HEADLESS = process.env.POB_HEADLESS ?? join(import.meta.dirname, 'pob');
const BEIGELEGT = join(import.meta.dirname, '..', 'python', 'python.exe');
const PYTHON = process.env.PYTHON_EXE ?? (existsSync(BEIGELEGT) ? BEIGELEGT : join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Python', 'Python314', 'python.exe'));
const da = (p) => access(p).then(() => true, () => false);

export const rechnerDa = async (pob) => (await Promise.all([join(HEADLESS, 'rechnen.lua'), join(HEADLESS, 'lua-wirt.py'), PYTHON, join(pob, 'lua51.dll')].map(da))).every(Boolean);

export function codeZuXml(code) {
  let xml;
  try {
    xml = inflateSync(Buffer.from(String(code).replace(/\s/g, '').replaceAll('-', '+').replaceAll('_', '/'), 'base64'), { maxOutputLength: 20_000_000 }).toString('utf8');
  } catch { throw new Error('Das ist kein vollständiger Path-of-Building-Code.'); }
  if (!/<PathOfBuilding2[\s>]/.test(xml)) throw new Error('Das ist kein Build für Path of Exile 2.');
  return xml;
}

/** Nur diese Seiten, und nur ihre Rohfassung. */
const LINKS = [
  [/^https:\/\/pobb\.in\/([\w-]+)\/?$/, (id) => `https://pobb.in/${id}/raw`],
  [/^https:\/\/poe\.ninja\/poe2\/pob\/([\w-]+)\/?$/, (id) => `https://poe.ninja/poe2/pob/raw/${id}`],
  [/^https:\/\/poe2db\.tw\/pob\/([\w-]+)\/?$/, (id) => `https://poe2db.tw/pob/${id}/raw`],
];
export async function codeVonLink(link) {
  for (const [muster, adresse] of LINKS) {
    const m = muster.exec(String(link).trim());
    if (!m) continue;
    const r = await fetch(adresse(m[1]), { signal: AbortSignal.timeout(15_000), redirect: 'error' }).catch(() => null);
    if (!r?.ok) throw new Error('Die Seite mit dem Build antwortet nicht. Kopier dort den Code selbst.');
    return (await r.text()).trim();
  }
  throw new Error('Diesen Link kenne ich nicht. Es gehen pobb.in, poe.ninja und poe2db.tw, oder der Code selbst.');
}

/** Startet ein Lua-Skript in der Rechenmaschine und gibt den Rest der Zeile zurück, die mit `marke` beginnt. */
const lua = (pob, skript, marke, argumente, fehler) => new Promise((gut, schlecht) => {
  execFile(PYTHON, ['-I', join(HEADLESS, 'lua-wirt.py'), pob, join(import.meta.dirname, skript), '--kern', join(HEADLESS, 'rechnen.lua'), '--pob', pob, '--node', process.execPath, ...argumente],
    { cwd: pob, windowsHide: true, maxBuffer: 32_000_000, timeout: 180_000, encoding: 'utf8' }, (f, stdout, stderr) => {
      const zeile = stdout?.split(/\r?\n/).find((z) => z.startsWith(`${marke} `));
      if (zeile) gut(zeile.slice(marke.length + 1));
      else { console.error(`${skript}: ${f?.message ?? ''}\n${stderr ?? ''}`.slice(0, 2000)); schlecht(new Error(fehler)); }
    });
});

/** Aus dem Charakter, wie ihn das Spiel an Path of Building liefert, wird ein Code mit allem darin. */
export async function codeAusSpiel(pob, charakter) {
  const ordner = await mkdtemp(join(tmpdir(), 'poe2-charakter-'));
  try {
    const [c, ziel] = [join(ordner, 'charakter.json'), join(ordner, 'build.xml')];
    await writeFile(c, JSON.stringify(charakter));
    await lua(pob, 'charakter.lua', 'BUILD', ['--ziel', ziel, '--items', c, '--baum', c], 'Path of Building konnte diesen Charakter nicht einlesen.');
    return deflateSync(await readFile(ziel)).toString('base64');
  } finally { await rm(ordner, { recursive: true, force: true }); }
}

/** Rechnet alle Versuche in einem Lauf. Path of Building fährt je Lauf neu hoch, das kostet rund vier Sekunden. */
export async function schaden(pob, code, auftrag) {
  const xml = codeZuXml(code);
  const ordner = await mkdtemp(join(tmpdir(), 'poe2-schaden-'));
  try {
    const [build, liste] = [join(ordner, 'build.xml'), join(ordner, 'auftrag.json')];
    await Promise.all([writeFile(build, xml), writeFile(liste, JSON.stringify(auftrag))]);
    return JSON.parse(await lua(pob, 'schaden.lua', 'SCHADEN', ['--auftrag', liste, '--xml', build], 'Path of Building konnte diesen Build nicht rechnen.'));
  } finally { await rm(ordner, { recursive: true, force: true }); }
}

if (process.argv[2] && import.meta.filename === process.argv[1]) {
  const pob = process.env.POB_ORT ?? join(process.env.APPDATA, 'Path of Building Community (PoE2)');
  const t = performance.now();
  const auftrag = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8')) : {};
  console.log(JSON.stringify(await schaden(pob, await readFile(process.argv[2], 'utf8'), auftrag), null, 1), `${((performance.now() - t) / 1000).toFixed(1)} s`);
}
