// Kleiner Server für das Crafting-Werkzeug: liefert die Seite aus, frischt die
// Preise auf und reicht im Spiel kopierte Items an jede offene Seite weiter.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const ORT = import.meta.dirname;
const DIST = join(ORT, 'dist');
const LAUF = join(ORT, 'lauf');
const PORT = Number(process.env.PORT ?? 8830);
const QUELLE = 'https://raw.githubusercontent.com/Dboire9/POE2_HTC/HEAD/data/patches/1.0.0/prices.json';
const STUNDE = 3_600_000;

const ARTEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

// ── Preise ───────────────────────────────────────────────────────────────────

let preise = await readFile(join(LAUF, 'preise.json'), 'utf8')
  .catch(() => readFile(join(ORT, 'kern/data/patches/1.0.0/prices.json'), 'utf8'));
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
void preiseHolen();
setInterval(preiseHolen, STUNDE).unref();

// ── Kopierte Items ───────────────────────────────────────────────────────────

const hoerer = new Set();
let letztes = null;
let ablageBereit = false;
let empfangen = 0;

function melden(text) {
  empfangen++;
  letztes = { text, zeit: Date.now() };
  for (const h of hoerer) h.write(`event: item\ndata: ${JSON.stringify(letztes)}\n\n`);
}

function ablageStarten() {
  if (process.platform !== 'win32' || process.env.OHNE_ABLAGE) return;
  const kind = process.env.ABLAGE_PROBE ? spawn(process.execPath, [process.env.ABLAGE_PROBE], { stdio: ['ignore', 'pipe', 'ignore'] }) : spawn('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', join(ORT, 'zwischenablage.ps1'), String(process.pid),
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
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (pfad === '/preise.json') {
    res.writeHead(200, { 'content-type': ARTEN['.json'], 'cache-control': 'no-cache', 'content-encoding': 'gzip' }).end(gzipSync(preise));
    return;
  }
  if (pfad === '/stand') {
    res.writeHead(200, { 'content-type': ARTEN['.json'], 'cache-control': 'no-store' })
      .end(JSON.stringify({ ok: true, preiseGeholt, preiseFehler, ablageBereit, empfangen, offeneSeiten: hoerer.size }));
    return;
  }
  if (pfad === '/ereignisse') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(`event: hallo\ndata: ${JSON.stringify({ ablage: ablageBereit, letztes })}\n\n`);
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
