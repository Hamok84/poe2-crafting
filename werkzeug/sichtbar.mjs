// Bedient die Seite im Browser wie ein Spieler und prüft dabei, ob Fenster und Knöpfe wirklich im Bild sind.
// „Es ist da“ genügt nicht: Das Auswahlfenster war immer da und ragte trotzdem unten hinaus.
//   node werkzeug/sichtbar.mjs             mit eigenem Server und leerem Browser, der gespeicherte Stand bleibt unberührt
//   node werkzeug/sichtbar.mjs --eichen    baut den alten Fehler ein, die Prüfung muss ihn finden (Code 1)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ORT = join(import.meta.dirname, '..');
const EICHEN = process.argv.includes('--eichen');
const PORT = EICHEN ? 8842 : 8841;
const LAUF = mkdtempSync(join(tmpdir(), 'crafting-sichtbar-'));
const BILDER = process.env.BILDER;
let schlecht = 0;
const pruefe = (name, gut, mehr = '') => { if (!gut) schlecht++; console.log(`${gut ? 'ok    ' : 'FEHLER'} ${name}${mehr ? `: ${mehr}` : ''}`); };
const SITZUNG = `sichtbar-${process.pid}`;
const ab = (...a) => execFileSync('agent-browser', ['--session', SITZUNG, ...a], { encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true, timeout: 60_000 }).trim();
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let nr = 0;
/** Code im Browser. Er geht als base64 hinein, sonst zerlegt die Befehlszeile die Anführungszeichen. */
function js(code) {
  const b = Buffer.from(`(async()=>{${code}})()`).toString('base64');
  const roh = ab('eval', '-b', b).split(/\r?\n/).filter((z) => !/^--- .*AGENT_BROWSER_PAGE_CONTENT/.test(z)).join('\n').trim();
  try { const x = JSON.parse(roh); return x; } catch { return roh; }
}
const HILFE = `
const da=(e)=>{if(!e)return 'fehlt';const r=e.getBoundingClientRect();if(!r.width||!r.height)return 'ohne Größe';if(r.top<-1||r.left<-1||r.bottom>innerHeight+1||r.right>innerWidth+1)return 'aus dem Bild: '+[r.top,r.bottom].map(Math.round)+' bei Höhe '+innerHeight;const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return t&&(e.contains(t)||t.contains(e))?'':'verdeckt'};
const knopf=(t)=>[...document.querySelectorAll('button')].find((b)=>b.textContent.includes(t)||b.ariaLabel?.includes(t));
const bis=async(f)=>{for(let i=0;i<300;i++){const x=f();if(x)return x;await new Promise((r)=>setTimeout(r,100))}return null};
const pause=()=>new Promise((r)=>setTimeout(r,250));
const gerechnet=async()=>{await new Promise((r)=>setTimeout(r,700));await bis(()=>document.querySelector('.ausgaenge')&&!document.querySelector('progress'));await pause()};
const quer=()=>document.documentElement.scrollWidth-innerWidth;
`;
const seite = (code) => js(`${HILFE}${code}`);
const bild = (name) => { if (BILDER) ab('screenshot', join(BILDER, `${String(++nr).padStart(2, '0')}-${name}.png`)); };

const server = spawn(process.execPath, [join(ORT, 'server.mjs')], { env: { ...process.env, PORT: String(PORT), LAUF_ORT: LAUF, OHNE_ABLAGE: '1', BROWSER_OEFFNEN: '', POB_ORT: LAUF }, stdio: 'ignore', windowsHide: true });
const RING = 'Item Class: Rings\nRarity: Normal\nGold Ring\n--------\nItem Level: 82';
try {
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${PORT}/stand`).then((r) => r.ok, () => false)) break; await warte(200); }
  // Der erste Aufruf startet den Browser im Hintergrund, und der hielte unsere Ausgabe offen.
  execFileSync('agent-browser', ['--session', SITZUNG, 'open', `http://127.0.0.1:${PORT}/`], { shell: true, windowsHide: true, stdio: 'ignore', timeout: 60_000 });

  // ── Das Auswahlfenster in jeder Größe, in der jemand spielt oder nebenher schaut ──
  for (const [b, h] of [[1920, 1080], [1366, 768], [1280, 600], [900, 480], [390, 844], [360, 560]]) {
    ab('set', 'viewport', String(b), String(h));
    const r = seite(`
      localStorage.clear();localStorage.setItem('poe2-crafting.v1',JSON.stringify({text:${JSON.stringify(RING)},ziele:[]}));
      return 'ok'`);
    ab('reload');
    const e = seite(`
      await bis(()=>knopf('Suffix dazu'));const aus={};
      ${EICHEN ? "document.head.insertAdjacentHTML('beforeend','<style>.auswahl{grid-template:none!important}</style>');" : ''}
      for(const s of ['Präfix','Suffix']){
        const k=knopf(s+' dazu');k.scrollIntoView({block:'center'});await pause();k.click();await bis(()=>document.querySelector('.blatt'));await pause();
        const ul=document.querySelector('.blatt ul');ul.scrollTop=ul.scrollHeight;await pause();
        const letzter=[...ul.querySelectorAll('button')].at(-1);
        aus[s]=[['Fenster',da(document.querySelector('.blatt'))],['Suchfeld',da(document.querySelector('.blatt input'))],['letzter Mod',da(letzter)]].filter((x)=>x[1]).map((x)=>x.join(' ')).join('; ');
        ${BILDER && b === 1280 ? "if(s==='Suffix')return aus;" : ''}
        history.back();await bis(()=>!document.querySelector('.blatt'));
      }
      aus.quer=quer()>1?'Seite breiter als das Fenster: '+quer():'';
      return aus`);
    if (BILDER && b === 1280) bild('auswahl');
    const fehler = Object.entries(e).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' | ');
    pruefe(`Auswahl ganz im Bild bei ${b} mal ${h}`, r === 'ok' && !fehler && typeof e === 'object', fehler);
  }

  if (!EICHEN) for (const [b, h] of [[1366, 768], [390, 844]]) {
    const wo = `${b} breit`;
    ab('set', 'viewport', String(b), String(h));
    // Der übliche Weg: Fragebogen, zwei Mods schon drauf, zwei Wünsche, dann rechnen lassen.
    seite("localStorage.clear();return 'ok'");
    ab('open', `http://127.0.0.1:${PORT}/?neu=${b}`);
    const frage = seite(`
      const l=await bis(()=>knopf('Wunsch-Item zusammenstellen')??knopf('Alles zurücksetzen'));
      if(l.textContent.includes('Alles')){l.click();await pause()}
      knopf('Wunsch-Item zusammenstellen').click();await pause();
      const oben=[da(knopf('Zurück'))];
      [...document.querySelectorAll('.kacheln button')].find((x)=>x.querySelector('small').textContent==='Ring').click();await bis(()=>document.querySelector('.wahl'));
      [...document.querySelectorAll('.wahl button')].find((x)=>x.textContent.startsWith('Gold Ring')).click();await bis(()=>document.querySelector('.themen'));
      oben.push(da(knopf('Zurück')),da(knopf('Auswahl leeren')));
      const fehlt=[];
      for(const m of [/to maximum Life$/,/to Strength$/,/Rarity of Items found$/,/Fire Resistance$/]){
        const k=[...document.querySelectorAll('.wahl button:enabled')].find((x)=>m.test(x.querySelector('span').textContent)&&/^(Präfix|Suffix)(, bei|$)/.test(x.querySelector('small').textContent)&&x.getAttribute('aria-pressed')==='false');
        if(k){k.click();await pause()}else fehlt.push(String(m));
      }
      const marken=[...document.querySelectorAll('.gewaehlt .drauf')];
      for(const n of ['maximum Life','to Strength']){const k=[...document.querySelectorAll('.gewaehlt .drauf')].find((x)=>x.ariaLabel.includes(n));k?.click();await pause()}
      return {oben:oben.filter(Boolean),fehlt,marken:marken.length,an:document.querySelectorAll('.gewaehlt .drauf[aria-pressed=true]').length,quer:quer()}`);
    bild(`fragebogen-${b}`);
    pruefe(`Fragebogen: Zurück und „schon drauf“ (${wo})`, frage.oben?.length === 0 && frage.fehlt.length === 0 && frage.marken === 4 && frage.an === 2 && frage.quer <= 1, JSON.stringify(frage));

    const weg = seite(`
      document.querySelector('#fragenfertig').click();
      const d=await bis(()=>document.querySelector('.ganzerweg'));await pause();
      const karte=document.querySelector('.karte');
      return {blau:karte.classList.contains('magic'),drauf:document.querySelectorAll('.karte .da').length,offen:document.querySelectorAll('.karte .fehlt').length,
        zuerst:document.querySelector('.schritt h1')?.textContent,schritte:d?.querySelectorAll('li').length,aufgeklappt:d?.open,
        zurueck:da(knopf('Zurück zur Auswahl')),reset:da(knopf('Alles zurücksetzen')),quer:quer()}`);
    bild(`weg-${b}`);
    pruefe(`Blaues Item erkannt, nur der Rest geplant (${wo})`, weg.blau && weg.drauf === 2 && weg.offen === 2 && !/Transmut|Augment/.test(weg.zuerst), JSON.stringify(weg));
    pruefe(`Alle Schritte stehen offen da, Knöpfe im Bild (${wo})`, weg.aufgeklappt && weg.schritte > 1 && weg.zurueck === '' && weg.reset === '' && weg.quer <= 1);

    // Zwei Wege zur Wahl: beide mit Preis, und der gewählte ändert den Plan.
    const zwei = seite(`
      const w=await bis(()=>{const x=[...document.querySelectorAll('.wegwahl em')];return x.length===2&&x.every((e)=>/rund/.test(e.textContent))&&x});
      const zahl=()=>[...document.querySelectorAll('.zahlen dd')].at(-1)?.textContent;
      const k=[...document.querySelectorAll('.wegwahl button')];k[0].scrollIntoView({block:'center'});await pause();const sicht=k.map(da);
      const vorher=zahl(),preise=k.map((x)=>x.querySelector('em').textContent);
      k[1].click();await pause();await pause();const nachher=zahl(),an=k[1].ariaPressed;
      return {beide:!!w,sicht,preise,vorher,nachher,an,quer:quer()}`);
    bild(`genau-${b}`);
    pruefe(`Zwei Wege mit Preis, Umstellen ändert den Plan (${wo})`, zwei.beide && zwei.sicht?.every((x) => x === '') && zwei.preise[0] !== zwei.preise[1] && zwei.vorher !== zwei.nachher && zwei.an === 'true' && zwei.quer <= 1, JSON.stringify(zwei));

    // Nur eine Seite frei halten, danach speichern, leeren und an derselben Stelle weitermachen.
    const halb = seite(`
      const k=[...document.querySelectorAll('.freiwahl button')];k[1]?.scrollIntoView({block:'center'});await pause();const sicht=k.map(da);k[1]?.click();
      await gerechnet();
      return {knoepfe:k.length,sicht,an:document.querySelector('.freiwahl [aria-pressed=true]')?.textContent,text:document.querySelectorAll('.wegwahl small')[1].textContent,preis:document.querySelectorAll('.wegwahl em')[1].textContent,quer:quer()}`);
    bild(`frei-${b}`);
    pruefe(`Nur Präfixe frei halten (${wo})`, halb.knoepfe === 3 && halb.sicht.every((x) => x === '') && halb.an === 'Nur Präfixe' && /1 Präfix/.test(halb.text) && /rund/.test(halb.preis) && halb.quer <= 1, JSON.stringify(halb));
    seite("document.querySelectorAll('.wegwahl button')[0].click();await gerechnet();return 'ok'");

    const um = seite(`
      const k=[...document.querySelectorAll('.karte .drauf[aria-pressed=true]')].find((x)=>x.ariaLabel.includes('Strength'));k.click();await pause();
      const eins=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      [...document.querySelectorAll('.karte .drauf')].find((x)=>x.ariaLabel.includes('Life')).click();await pause();
      const null_=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      for(const n of ['Life','Strength','Rarity'])  {[...document.querySelectorAll('.karte .drauf[aria-pressed=false]')].find((x)=>x.ariaLabel.includes(n)).click();await pause()}
      const drei=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      const p=await bis(()=>document.querySelector('.ausgaenge'));
      return {eins,null_,drei,neu:!!p,titel:document.querySelector('.schritt h1').textContent}`);
    pruefe(`Umschalten ändert Farbe und Plan (${wo})`, um.eins?.join() === '1,karte magic' && um.null_.join() === '0,karte normal' && um.drei[0] === 3 && um.drei[1] === 'karte rare' && um.neu, JSON.stringify(um));

    const zurueck = seite(`
      knopf('Zurück zur Auswahl').click();const l=await bis(()=>document.querySelector('.gewaehlt'));
      const mods=l?.querySelectorAll('li').length;
      document.querySelector('#fragenfertig').click();await bis(()=>document.querySelector('.karte'));await pause();
      knopf('Alles zurücksetzen').click();await pause();
      const leer=!document.querySelector('.karte');const r=knopf('rückgängig');const sicht=(r?.scrollIntoView({block:'center'}),da(r));r?.click();await pause();
      const wieder=document.querySelectorAll('.karte .mods li').length;
      knopf('Alles zurücksetzen').click();await pause();
      return {mods,leer,sicht,wieder}`);
    pruefe(`Zurück, Zurücksetzen und Rückgängig (${wo})`, zurueck.mods === 4 && zurueck.leer && zurueck.sicht === '' && zurueck.wieder === 4, JSON.stringify(zurueck));

    // Speichern, leeren und an derselben Stelle weitermachen.
    seite("knopf('rückgängig').click();await gerechnet();return 'ok'");
    const merken = seite(`
      const titel=()=>document.querySelector('.schritt h1')?.textContent;
      knopf('Craft speichern').click();await pause();const an=!!document.querySelector('.gesichert');
      const a=document.querySelector('.ausgaenge button');a.click();await pause();await pause();
      const vor=titel(),gemerkt=JSON.parse(localStorage.getItem('poe2-crafting.crafts'));
      knopf('Alles zurücksetzen').click();await pause();
      const c=document.querySelector('.craft');c?.scrollIntoView({block:'center'});await pause();const sicht=da(c),zeile=c?.innerText;return {an,vor,ort:gemerkt[0].ort.length,schritte:gemerkt[0].ausgaben.length,sicht,zeile,quer:quer()}`);
    bild(`gespeichert-${b}`);
    const weiter = seite(`
      document.querySelector('.craft').click();await pause();
      await gerechnet();
      return {titel:document.querySelector('.schritt h1')?.textContent,ort:JSON.parse(localStorage.getItem('poe2-crafting.crafts'))[0].ort.length,mods:document.querySelectorAll('.karte .mods li').length,anzahl:JSON.parse(localStorage.getItem('poe2-crafting.crafts')).length}`);
    pruefe(`Craft speichern, leeren, beim selben Schritt weitermachen (${wo})`, merken.an && merken.ort === 1 && merken.schritte === 1 && merken.sicht === '' && merken.quer <= 1 && weiter.titel === merken.vor && weiter.ort === 1 && weiter.mods === 4 && weiter.anzahl === 1, JSON.stringify({ merken, weiter }));
    const loeschen = seite(`
      const d=[...document.querySelectorAll('details.anderes')].find((x)=>x.textContent.includes('Gespeicherte Crafts'));d.open=true;await pause();
      const zahl=()=>JSON.parse(localStorage.getItem('poe2-crafting.crafts')).length;
      d.querySelector('[aria-label$=löschen]').click();await pause();const nach=zahl();knopf('Rückgängig')?.click();await pause();const wieder=zahl();return {nach,wieder,karte:!!document.querySelector('.karte')}`);
    pruefe(`Gespeicherten Craft löschen, der offene bleibt stehen (${wo})`, loeschen.nach === 0 && loeschen.wieder === 1 && loeschen.karte, JSON.stringify(loeschen));
    seite("knopf('Alles zurücksetzen').click();localStorage.removeItem('poe2-crafting.crafts');await pause();return 'ok'");
    ab('reload');
    const nachher = seite("await bis(()=>document.querySelector('h1'));await pause();await pause();return {leer:!document.querySelector('.karte')}");
    pruefe(`Nach dem Neuladen bleibt es leer (${wo})`, nachher.leer === true);
  }
} finally {
  try { ab('close'); } catch { /* war nicht offen */ }
  server.kill();
}
writeFileSync(join(LAUF, 'fertig'), '');
console.log(schlecht ? `\n${schlecht} Prüfungen gescheitert.` : '\nAlles im Bild.');
process.exit(schlecht ? 1 : 0);
