// Kleiner Server für das Crafting-Werkzeug: liefert die Seite aus, frischt die
// Preise auf und reicht im Spiel kopierte Items an jede offene Seite weiter.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ergaenzt, zusatzHolen } from './werkzeug/zusatzpreise.mjs';

const ORT = import.meta.dirname;
const DIST = join(ORT, 'dist');
const LAUF = process.env.LAUF_ORT ?? join(ORT, 'lauf');
const PORT = Number(process.env.PORT ?? 8830);
const QUELLE = 'https://raw.githubusercontent.com/Dboire9/POE2_HTC/HEAD/data/patches/1.0.0/prices.json';
const STUNDE = 3_600_000;
const ZUSATZ = join(LAUF, 'zusatzpreise.json');

const ARTEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

// ── Preise ───────────────────────────────────────────────────────────────────

let preise = await readFile(join(LAUF, 'preise.json'), 'utf8')
  .catch(() => readFile(join(ORT, 'kern/data/patches/1.0.0/prices.json'), 'utf8'));
// Katalysatoren, Fracturing Orb, Fluxe und die übrigen Omen fehlen in der Liste von POE2 HTC. Sie kommen direkt von poe.ninja.
let zusatz = JSON.parse(await readFile(ZUSATZ, 'utf8').catch(() => readFile(join(ORT, 'daten/zusatzpreise.json'), 'utf8')));
let zusatzFehler = null;
const preisliste = () => JSON.stringify(ergaenzt(JSON.parse(preise), zusatz));
let preiseGeholt = null;
let preiseFehler = null;

/** Nur eine Liste mit der erwarteten Form ersetzt die alte. Eine kaputte Antwort lässt die alten Preise stehen. */
function brauchbar(liste) {
  const zahlen = Object.values(liste?.prices ?? {});
  return liste?.patch === '1.0.0' && zahlen.length > 15
    && zahlen.every((z) => typeof z === 'number' && Number.isFinite(z) && z >= 0);
}

async function preiseHolen() {
  try {
    const antwort = await fetch(QUELLE, { signal: AbortSignal.timeout(20_000) });
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    const text = await antwort.text();
    if (!brauchbar(JSON.parse(text))) throw new Error('unerwartete Form');
    preise = text;
    preiseGeholt = new Date().toISOString();
    preiseFehler = null;
    await mkdir(LAUF, { recursive: true });
    await writeFile(join(LAUF, 'preise.json'), text);
  } catch (e) {
    preiseFehler = String(e.message ?? e);
  }
}
async function zusatzAuffrischen() {
  try {
    const neu = await zusatzHolen(JSON.parse(preise).league);
    await mkdir(LAUF, { recursive: true });
    await writeFile(ZUSATZ, JSON.stringify(neu));
    zusatz = neu;
    zusatzFehler = null;
  } catch (e) {
    zusatzFehler = String(e.message ?? e);
    console.error(`Zusatzpreise nicht erneuert, es gelten die vom ${zusatz.geholt ?? 'letzten Mal'}: ${zusatzFehler}`);
  }
}
const auffrischen = async () => { await preiseHolen(); await zusatzAuffrischen(); };
void auffrischen();
setInterval(auffrischen, STUNDE).unref();

// ── Kopierte Items ───────────────────────────────────────────────────────────

const hoerer = new Set();
let letztes = null;
let ablageBereit = false;
let empfangen = 0;
/** Item und Wünsche, wie sie zuletzt auf einer Seite standen. So zeigen Handy, Browser und Leiste dasselbe. */
let wunsch = null;

/** Nur eigene Seiten dürfen etwas schicken: JSON erzwingt bei fremden Seiten eine Vorabfrage, die hier niemand beantwortet. */
async function eigeneNachricht(req) {
  const herkunft = req.headers.origin;
  if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !herkunft || new URL(herkunft).host !== req.headers.host) return null;
  let roh = '';
  for await (const s of req) { roh += s; if (roh.length > 50_000) return null; }
  try { return JSON.parse(roh); } catch { return null; }
}
const NACH_AUSSEN = ['https://www.pathofexile.com/trade2/', 'https://github.com/Dboire9/POE2_HTC', 'https://github.com/Hamok84/poe2-crafting', 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/'];

function melden(text) {
  empfangen++;
  letztes = { text, zeit: Date.now() };
  for (const h of hoerer) h.write(`event: item\ndata: ${JSON.stringify(letztes)}\n\n`);
}

await mkdir(LAUF, { recursive: true });

// ── Charaktere aus Path of Building ──────────────────────────────────────────
// Path of Building meldet sich selbst beim Spiel an und legt die letzte Antwort als Datei neben sein Programm.
// Hier wird nur diese Datei gelesen, nie die Anmeldung.

const POB = process.env.POB_ORT ?? join(process.env.APPDATA ?? '', 'Path of Building Community (PoE2)');
const POB_EXE = join(POB, 'Path of Building-PoE2.exe');
const POB_ANTWORT = join(POB, 'poe_api_response.json');
const CHARAKTERE = join(LAUF, 'charaktere.json');
let charaktere = await readFile(CHARAKTERE, 'utf8').then(JSON.parse).catch(() => []);
let pobStand = 0;

async function charakterAblegen(name, eintrag) {
  charaktere = [eintrag, ...charaktere.filter((c) => (c.spiel ?? c.fertig).name !== name)].slice(0, 20);
  await writeFile(CHARAKTERE, JSON.stringify(charaktere));
  for (const h of hoerer) h.write('event: charaktere\ndata: {}\n\n');
}

async function pobNachsehen() {
  const info = await stat(POB_ANTWORT).catch(() => null);
  if (!info || info.mtimeMs === pobStand) return;
  let c;
  try { c = JSON.parse(await readFile(POB_ANTWORT, 'utf8')).character; } catch { return; } // halb geschrieben: beim nächsten Mal
  pobStand = info.mtimeMs;
  const da = charaktere.find((x) => x.spiel?.name === c?.name);
  if (!c?.name || !Array.isArray(c.equipment) || (da && da.zeit >= info.mtimeMs)) return;
  await charakterAblegen(c.name, { zeit: info.mtimeMs, spiel: { name: c.name, class: c.class, level: c.level, league: c.league, equipment: c.equipment } });
}
await pobNachsehen();
setInterval(() => { pobNachsehen().catch(() => undefined); }, 2_000).unref();

function pobOeffnen() {
  // Läuft es schon, reicht das offene Fenster.
  const frage = spawn('tasklist.exe', ['/FI', 'IMAGENAME eq Path of Building-PoE2.exe', '/NH'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let aus = '';
  frage.stdout.on('data', (s) => { aus += s; });
  frage.on('close', () => { if (!aus.includes('Path of Building')) spawn(POB_EXE, [], { cwd: dirname(POB_EXE), detached: true, stdio: 'ignore' }).on('error', () => undefined).unref(); });
}

function ablageStarten() {
  if (process.platform !== 'win32' || process.env.OHNE_ABLAGE) return;
  const kind = process.env.ABLAGE_PROBE ? spawn(process.execPath, [process.env.ABLAGE_PROBE], { stdio: ['ignore', 'pipe', 'ignore'] }) : spawn('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', join(ORT, 'zwischenablage.ps1'), String(process.pid), ...(process.env.OHNE_LEISTE ? [] : [String(PORT), LAUF]),
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let rest = '';
  kind.stdout.on('data', (stueck) => {
    rest += stueck;
    const zeilen = rest.split(/\r?\n/);
    rest = zeilen.pop();
    for (const z of zeilen) {
      if (z === 'bereit') ablageBereit = true;
      else if (z) melden(Buffer.from(z, 'base64').toString('utf8'));
    }
  });
  kind.on('exit', () => { ablageBereit = false; setTimeout(ablageStarten, 5_000); });
}
setInterval(() => { for (const h of hoerer) h.write(': da\n\n'); }, 25_000).unref();

// ── Auslieferung ─────────────────────────────────────────────────────────────

const gepackt = new Map();

async function datei(res, pfad) {
  const voll = normalize(join(DIST, pfad));
  if (!voll.startsWith(DIST + sep)) { res.writeHead(404).end(); return; }
  const info = await stat(voll).catch(() => null);
  if (!info?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nicht gefunden'); return; }
  const art = ARTEN[extname(voll)] ?? 'application/octet-stream';
  const kopf = {
    'content-type': art,
    'cache-control': pfad.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (!/text|json|javascript|svg/.test(art)) { res.writeHead(200, kopf); createReadStream(voll).pipe(res); return; }
  const schluessel = `${voll}:${info.mtimeMs}`;
  if (!gepackt.has(schluessel)) gepackt.set(schluessel, gzipSync(await readFile(voll)));
  res.writeHead(200, { ...kopf, 'content-encoding': 'gzip' }).end(gepackt.get(schluessel));
}

createServer(async (req, res) => {
  const pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (req.method === 'POST' && ['/wunsch', '/oeffnen', '/charakter', '/pob'].includes(pfad)) {
    const d = await eigeneNachricht(req).catch(() => null);
    if (pfad === '/wunsch' && typeof d?.text === 'string' && Array.isArray(d.ziele)) {
      wunsch = { von: String(d.von), text: d.text, ziele: d.ziele, gewuenscht: d.gewuenscht === true, genau: [true, 'prefix', 'suffix'].includes(d.genau) ? d.genau : false, kauf: d.kauf, zeit: Date.now() };
      for (const h of hoerer) h.write(`event: wunsch\ndata: ${JSON.stringify(wunsch)}\n\n`);
      res.writeHead(204).end();
    } else if (pfad === '/charakter' && typeof d?.name === 'string' && Array.isArray(d.teile) && d.teile.every((t) => typeof t?.text === 'string')) {
      await charakterAblegen(d.name, { zeit: Date.now(), fertig: d });
      res.writeHead(204).end();
    } else if (pfad === '/pob' && d && process.platform === 'win32' && await stat(POB_EXE).catch(() => null)) {
      pobOeffnen();
      res.writeHead(204).end();
    } else if (pfad === '/oeffnen' && process.platform === 'win32' && NACH_AUSSEN.some((a) => String(d?.url).startsWith(a))) {
      // Die Leiste hat ein eigenes Browserprofil. Links gehören in den gewohnten Browser.
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', new URL(d.url).href], { stdio: 'ignore' });
      res.writeHead(204).end();
    } else res.writeHead(400).end();
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (pfad === '/preise.json') {
    res.writeHead(200, { 'content-type': ARTEN['.json'], 'cache-control': 'no-cache', 'content-encoding': 'gzip' }).end(gzipSync(preisliste()));
    return;
  }
  if (pfad === '/stand') {
    res.writeHead(200, { 'content-type': ARTEN['.json'], 'cache-control': 'no-store' })
      .end(JSON.stringify({ ok: true, preiseGeholt, preiseFehler, ablageBereit, empfangen, offeneSeiten: hoerer.size, zusatzGeholt: zusatz.geholt, zusatzFehler }));
    return;
  }
  if (pfad === '/charaktere') {
    const da = process.platform === 'win32' && !!(await stat(POB_EXE).catch(() => null));
    res.writeHead(200, { 'content-type': ARTEN['.json'], 'cache-control': 'no-store', 'content-encoding': 'gzip' }).end(gzipSync(JSON.stringify({ pob: da, liste: charaktere })));
    return;
  }
  if (pfad === '/ereignisse') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(`event: hallo\ndata: ${JSON.stringify({ ablage: ablageBereit, letztes, wunsch })}\n\n`);
    hoerer.add(res);
    req.on('close', () => hoerer.delete(res));
    return;
  }
  await datei(res, pfad === '/' ? 'index.html' : pfad.slice(1)).catch(() => res.writeHead(500).end());
}).on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Auf Port ${PORT} läuft schon etwas, vermutlich dieses Programm.`);
  browserOeffnen();
  setTimeout(() => process.exit(1), 500);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`PoE-2-Crafting auf http://127.0.0.1:${PORT}`);
  ablageStarten();
  browserOeffnen();
});

function browserOeffnen() {
  if (process.env.BROWSER_OEFFNEN) spawn('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${PORT}/`], { windowsHide: true, stdio: 'ignore' });
}
