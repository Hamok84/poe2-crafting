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
/** Fünf Teile mit eigenem Server und Browser laufen nebeneinander: das Auswahlfenster, der Weg durch einen Craft und die übrigen Ansichten, beide breit und schmal. */
const TEIL = EICHEN ? 1 : Number(process.argv[process.argv.indexOf('--teil') + 1]) || 0;
if (!TEIL) {
  const laeufe = await Promise.all([1, 2, 3, 4, 5].map((n) => new Promise((ende) => {
    const k = spawn(process.execPath, [import.meta.filename, '--teil', String(n)], { windowsHide: true });
    let aus = '';
    for (const x of [k.stdout, k.stderr]) x.setEncoding('utf8').on('data', (d) => { aus += d; });
    k.on('exit', (code) => { console.log(`── Teil ${n}, ${(performance.now() / 1000).toFixed(0)} s\n${aus.trimEnd()}`); ende({ code, gut: aus.match(/^ok /gm)?.length ?? 0 }); });
  })));
  const kaputt = laeufe.filter((x) => x.code !== 0).length;
  console.log(kaputt ? `\n${kaputt} von 5 Teilen gescheitert.` : `\nAlle ${laeufe.reduce((n, x) => n + x.gut, 0)} Prüfungen bestanden.`);
  process.exit(kaputt ? 1 : 0);
}
const PORT = (EICHEN ? 8845 : 8840) + TEIL;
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
const bis=async(f)=>{for(let i=0;i<240;i++){const x=f();if(x)return x;await new Promise((r)=>setTimeout(r,100))}return null};
const pause=()=>new Promise((r)=>setTimeout(r,250));
const gerechnet=async()=>{await new Promise((r)=>setTimeout(r,700));await bis(()=>document.querySelector('.ausgaenge')&&!document.querySelector('progress'));await pause()};
const quer=()=>document.documentElement.scrollWidth-innerWidth;
const rein=async()=>{await bis(()=>document.querySelector('.karte')||knopf('Weitercraften'));if(!document.querySelector('.karte'))knopf('Weitercraften')?.click();await bis(()=>document.querySelector('.karte'))};
`;
const seite = (code) => js(`${HILFE}${code}`);
const RUHE = "document.querySelector('.ausgaenge')&&!document.querySelector('progress')";
const lange = (bedingung) => { for (let i = 0; i < 5; i++) if (seite(`return !!await bis(()=>${bedingung})`) === true) return true; return false; };
const bild = (name) => { if (BILDER) ab('screenshot', join(BILDER, `${String(++nr).padStart(2, '0')}-${name}.png`)); };

// Ein Charakter, wie ihn das Spiel liefert, ohne Bilder: Dann müssen die Namen in den Feldern stehen.
const teil = (inventoryId, name, baseType, rarity, explicitMods, mehr = {}) => ({ inventoryId, name, typeLine: baseType, baseType, rarity, ilvl: 81, explicitMods, ...mehr });
writeFileSync(join(LAUF, 'charaktere.json'), JSON.stringify([{ zeit: 1, spiel: { name: 'Probeheld', class: 'Ranger1', level: 80, league: 'Test', equipment: [
  teil('Ring', 'Storm Loop', 'Gold Ring', 'Rare', ['+43% to [Resistances|Fire Resistance]'], { properties: [{ name: '[Quality]', values: [['+7%', 1]] }] }),
  teil('Boots', 'Storm Pace', 'Bronze Greaves', 'Rare', ['30% increased Movement Speed', '+38% to [Resistances|Fire Resistance]']),
  teil('Helm', 'Decree of Acuity', 'Ancient Visor', 'Unique', ['+20 to maximum Life']),
  teil('Weapon2', 'Grim Apparatus', 'Clay Trap', 'Rare', []),
] } }]));
const server = spawn(process.execPath, [join(ORT, 'server.mjs')], { env: { ...process.env, PORT: String(PORT), LAUF_ORT: LAUF, OHNE_ABLAGE: '1', BROWSER_OEFFNEN: '', POB_ORT: LAUF }, stdio: 'ignore', windowsHide: true });
const RING = 'Item Class: Rings\nRarity: Normal\nGold Ring\n--------\nItem Level: 82';
try {
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${PORT}/stand`).then((r) => r.ok, () => false)) break; await warte(200); }
  // Der erste Aufruf startet den Browser im Hintergrund, und der hielte unsere Ausgabe offen.
  execFileSync('agent-browser', ['--session', SITZUNG, 'open', `http://127.0.0.1:${PORT}/`], { shell: true, windowsHide: true, stdio: 'ignore', timeout: 60_000 });

  // ── Das Auswahlfenster in jeder Größe, in der jemand spielt oder nebenher schaut ──
  if (TEIL === 1) for (const [b, h] of [[1920, 1080], [1366, 768], [1280, 600], [900, 480], [390, 844], [360, 560]]) {
    ab('set', 'viewport', String(b), String(h));
    const r = seite(`
      localStorage.clear();localStorage.setItem('poe2-crafting.v1',JSON.stringify({text:${JSON.stringify(RING)},ziele:[]}));
      return 'ok'`);
    ab('reload');
    const e = seite(`
      await rein();await bis(()=>knopf('Suffix dazu'));const aus={};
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

  if (TEIL > 3) for (const [b, h] of TEIL === 4 ? [[1366, 768]] : [[390, 844]]) {
    const wo = `${b} breit`;
    ab('set', 'viewport', String(b), String(h));
    // Die Methodenliste kommt aus der Datenbank, jede Zeile mit Quelle, gerechnete mit Preis.
    ab('open', `http://127.0.0.1:${PORT}/?methoden=${b}`);
    const liste = seite(`
      await bis(()=>document.querySelector('.start'));const d=[...document.querySelectorAll('details')].find((x)=>x.textContent.includes('Welche Methoden'));d.querySelector('summary').click();await pause();
      const ul=[...d.querySelectorAll('.methoden')];const zeilen=(u)=>[...u.querySelectorAll('li')];
      const link=d.querySelector('.methoden a');link.scrollIntoView({block:'center'});await pause();
      return {gerechnet:zeilen(ul[0]).length,offen:zeilen(ul[1]).length,ohnePreis:zeilen(ul[0]).filter((x)=>!/Exalted|Divine/.test(x.querySelector('em').textContent)).length,ohneQuelle:[...ul[0].children,...ul[1].children].filter((x)=>!x.querySelector('a[href^="https://"]')).length,sicht:da(link),hoch:link.getBoundingClientRect().height,quer:quer()}`);
    bild(`methoden-${b}`);
    pruefe(`Methodenliste mit Preis und Quelle (${wo})`, liste.gerechnet >= 14 && liste.offen >= 5 && liste.ohnePreis === 0 && liste.ohneQuelle === 0 && liste.sicht === '' && liste.hoch >= 40 && liste.quer <= 1, JSON.stringify(liste));

    // Flux: Angebot, hin und zurück, und die Preisliste nennt ihn.
    const laden = (text, ziele) => { seite(`localStorage.clear();localStorage.setItem('poe2-crafting.v1',JSON.stringify({text:${JSON.stringify(text)},ziele:${JSON.stringify(ziele)},gewuenscht:true}));return 'ok'`); ab('reload'); seite("await rein();return 'ok'"); };
    const zielCold = [{ modId: 'Rings/ColdResistance', tier: 1 }];
    laden(RING, zielCold);
    lange("knopf('Diesen Weg nehmen')");
    const flux = seite(`
      const k=knopf('Diesen Weg nehmen');k?.scrollIntoView({block:'center'});await pause();const sicht=da(k);
      const zahl=()=>[...document.querySelectorAll('.zahlen dd')].at(-1)?.textContent;const vor=zahl();k?.click();await pause();const mit=zahl();
      const posten=await bis(()=>{const x=document.querySelector('.einkauf');return x?.textContent.includes('Chilling Flux')&&x.querySelector('h2').textContent});
      const z=knopf('Doch ohne');z?.scrollIntoView({block:'center'});await pause();const sicht2=da(z);z?.click();await pause();
      return {sicht,vor,mit,posten,sicht2,nach:zahl(),wieder:!!knopf('Diesen Weg nehmen'),quer:quer()}`);
    bild(`flux-${b}`);
    pruefe(`Flux-Weg nehmen und zurück (${wo})`, flux.sicht === '' && flux.sicht2 === '' && flux.vor !== flux.mit && flux.nach === flux.vor && !!flux.posten && flux.wieder && flux.quer <= 1, JSON.stringify(flux));
    laden('Item Class: Rings\nRarity: Rare\nStorm Loop\nGold Ring\n--------\nItem Level: 82\n--------\n+43% to Fire Resistance', zielCold);
    const nurNoch = seite("const x=await bis(()=>document.querySelector('.fluxwahl'));return x?.textContent??''");
    pruefe(`Falsche Resistenz schon drauf: nur noch der Flux (${wo})`, /Es fehlt nur noch Chilling Flux/.test(nurNoch), nurNoch);
    seite("localStorage.clear();return 'ok'");

    // Startseite, Charakter wie im Spiel, ein Teil antippen, craften, und mit Zurück denselben Weg hinaus.
    ab('open', `http://127.0.0.1:${PORT}/?held=${b}`);
    const start = seite(`
      await bis(()=>document.querySelector('.starthaupt')?.textContent.includes('Probeheld'));await pause();
      return {knoepfe:document.querySelectorAll('.starthaupt,.startliste button').length,sicht:[...document.querySelectorAll('.starthaupt,.startliste button')].map(da).filter(Boolean),karte:!!document.querySelector('.karte'),quer:quer()}`);
    bild(`start-${b}`);
    pruefe(`Startseite: drei Wege, alle im Bild (${wo})`, start.knoepfe === 3 && start.sicht.length === 0 && !start.karte && start.quer <= 1, JSON.stringify(start));
    const held = seite(`
      document.querySelector('.starthaupt').click();await bis(()=>document.querySelector('.puppe'));await pause();
      const f=(x)=>document.querySelector('.feld.'+x);const felder=['waffe','nebenhand','helm','brust','amulett','ring1','ring2','guertel','handschuhe','stiefel'];
      const mitten=felder.map((x)=>{const r=f(x)?.getBoundingClientRect();return r?[r.left+r.width/2,r.top+r.height/2]:null});const [w,n,h,br]=mitten;
      const r={felder:mitten.filter(Boolean).length,sicht:felder.map((x)=>da(f(x))).filter(Boolean),wieImSpiel:w[0]<h[0]&&h[0]<n[0]&&Math.abs(h[0]-br[0])<2&&h[1]<br[1],name:f('stiefel').innerText,klein:f('ring1').innerText,leer:f('waffe').tagName,quer:quer()};
      document.querySelector('[aria-label="Waffenset 2"]').click();await pause();r.satz2=f('waffe').innerText;
      return r`);
    bild(`held-${b}`);
    pruefe(`Charakter wie im Spiel angeordnet (${wo})`, held.felder === 10 && held.sicht.length === 0 && held.wieImSpiel && held.name === 'Storm Pace' && held.klein === 'Ring' && held.leer === 'DIV' && held.satz2 === 'Grim Apparatus' && held.quer <= 1, JSON.stringify(held));
    const antippen = seite(`
      document.querySelector('.feld.ring1').click();await pause();const i=document.querySelector('.spielitem');
      const r={titel:i?.querySelector('h2').innerText,mods:i?.innerText.includes('+43% to Fire Resistance'),wert:i?.innerText.includes('Quality: +7%'),sicht:da(i?.querySelector('header')),puppe:da(document.querySelector('.puppe')),quer:quer()};
      knopf('Mods selbst aussuchen').click();await bis(()=>document.querySelector('.karte'));r.craft=document.querySelector('.karte h2')?.innerText;
      history.back();await bis(()=>document.querySelector('.spielitem'));r.zurueck1=document.querySelector('.spielitem h2')?.innerText;
      history.back();await pause();await pause();r.zurueck2=!document.querySelector('.spielitem')&&!!document.querySelector('.puppe');
      document.querySelector('.feld.helm').click();await pause();r.unique=/Unique/.test(document.querySelector('.teilrat').innerText)&&!knopf('Mods selbst aussuchen');history.back();await pause();
      history.back();await pause();await pause();r.zurueck3=!!document.querySelector('.start');return r`);
    pruefe(`Teil antippen, craften und mit Zurück denselben Weg (${wo})`, antippen.titel === 'Storm Loop' && antippen.mods && antippen.wert && antippen.sicht === '' && antippen.craft === 'Storm Loop' && antippen.zurueck1 === 'Storm Loop' && antippen.zurueck2 && antippen.unique && antippen.zurueck3 && antippen.quer <= 1 && (b < 860) === (antippen.puppe !== ''), JSON.stringify(antippen));
  }

  if (TEIL === 2 || TEIL === 3) for (const [b, h] of TEIL === 2 ? [[1366, 768]] : [[390, 844]]) {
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
      const marken=[...document.querySelectorAll('.gewaehlt .drauf:not(.fest)')];
      for(const n of ['maximum Life','to Strength']){const k=[...document.querySelectorAll('.gewaehlt .drauf:not(.fest)')].find((x)=>x.ariaLabel.includes(n));k?.click();await pause()}
      return {oben:oben.filter(Boolean),fehlt,marken:marken.length,an:document.querySelectorAll('.gewaehlt .drauf:not(.fest)[aria-pressed=true]').length,quer:quer()}`);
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
    lange("(()=>{const x=[...document.querySelectorAll('.wegwahl em')];return x.length===2&&x.every((e)=>/rund/.test(e.textContent))})()");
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
    seite("document.querySelectorAll('.wegwahl button')[0].click();await pause();await pause();return 'ok'");
    lange(RUHE);

    const um = seite(`
      const k=[...document.querySelectorAll('.karte .drauf:not(.fest)[aria-pressed=true]')].find((x)=>x.ariaLabel.includes('Strength'));k.click();await pause();
      const eins=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      [...document.querySelectorAll('.karte .drauf:not(.fest)')].find((x)=>x.ariaLabel.includes('Life')).click();await pause();
      const null_=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      for(const n of ['Life','Strength','Rarity'])  {[...document.querySelectorAll('.karte .drauf:not(.fest)[aria-pressed=false]')].find((x)=>x.ariaLabel.includes(n)).click();await pause()}
      const drei=[document.querySelectorAll('.karte .da').length,document.querySelector('.karte').className];
      const p=await bis(()=>document.querySelector('.ausgaenge'));
      return {eins,null_,drei,neu:!!p,titel:document.querySelector('.schritt h1').textContent}`);
    pruefe(`Umschalten ändert Farbe und Plan (${wo})`, um.eins?.join() === '1,karte magic' && um.null_.join() === '0,karte normal' && um.drei[0] === 3 && um.drei[1] === 'karte rare' && um.neu, JSON.stringify(um));

    const fest = seite(`
      const k=[...document.querySelectorAll('.karte .drauf.fest')].find((x)=>x.ariaLabel.includes('Life'));k.scrollIntoView({block:'center'});await pause();const sicht=da(k);k.click();
      await gerechnet();
      const li=[...document.querySelectorAll('.karte li')].find((x)=>x.textContent.includes('maximum Life'));
      return {sicht,text:li.querySelector('small').textContent,weg:[...li.querySelectorAll('button')].some((x)=>x.textContent==='egal'),plan:!!document.querySelector('.ausgaenge'),preisfeld:!!knopf&&[...document.querySelectorAll('label.zeile')].some((x)=>x.textContent.includes('Fractured Mod')),quer:quer()}`);
    bild(`fractured-${b}`);
    pruefe(`Fractured markieren: fest, geplant, Nachkaufpreis fragt (${wo})`, fest.sicht === '' && /fractured/.test(fest.text) && !fest.weg && fest.plan && fest.preisfeld && fest.quer <= 1, JSON.stringify(fest));
    const geloest = seite(`[...document.querySelectorAll('.karte .drauf.fest')].find((x)=>x.ariaLabel.includes('Life')).click();await pause();return document.querySelectorAll('.karte .drauf.fest[aria-pressed=true]').length`);
    pruefe(`Fractured wieder abwählen (${wo})`, geloest === 0, String(geloest));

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
    seite("knopf('rückgängig').click();await pause();await pause();return 'ok'");
    lange(RUHE);
    const merken = seite(`
      const titel=()=>document.querySelector('.schritt h1')?.textContent;
      knopf('Craft speichern').click();await pause();const an=!!document.querySelector('.gesichert');
      const a=document.querySelector('.ausgaenge button');a.click();await pause();await pause();
      const vor=titel(),gemerkt=JSON.parse(localStorage.getItem('poe2-crafting.crafts'));
      knopf('Alles zurücksetzen').click();await pause();
      document.querySelector('.crafts').closest('details').open=true;await pause();const c=document.querySelector('.craft');c?.scrollIntoView({block:'center'});await pause();const sicht=da(c),zeile=c?.innerText;return {an,vor,ort:gemerkt[0].ort.length,schritte:gemerkt[0].ausgaben.length,sicht,zeile,quer:quer()}`);
    bild(`gespeichert-${b}`);
    const weiter = seite(`
      document.querySelector('.craft').click();await pause();
      await gerechnet();
      return {titel:document.querySelector('.schritt h1')?.textContent,ort:JSON.parse(localStorage.getItem('poe2-crafting.crafts'))[0].ort.length,mods:document.querySelectorAll('.karte .mods li').length,anzahl:JSON.parse(localStorage.getItem('poe2-crafting.crafts')).length}`);
    pruefe(`Craft speichern, leeren, beim selben Schritt weitermachen (${wo})`, merken.an && merken.ort === 1 && merken.schritte === 1 && merken.sicht === '' && merken.quer <= 1 && weiter.titel === merken.vor && weiter.ort === 1 && weiter.mods === 4 && weiter.anzahl === 1, JSON.stringify({ merken, weiter }));
    const loeschen = seite(`
      knopf('Startseite').click();await pause();
      const d=[...document.querySelectorAll('details.anderes')].find((x)=>x.textContent.includes('Gespeicherte Crafts'));d.open=true;await pause();
      const zahl=()=>JSON.parse(localStorage.getItem('poe2-crafting.crafts')).length;
      d.querySelector('[aria-label$=löschen]').click();await pause();const nach=zahl();knopf('Rückgängig')?.click();await pause();const wieder=zahl();await rein();return {nach,wieder,karte:!!document.querySelector('.karte')}`);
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
