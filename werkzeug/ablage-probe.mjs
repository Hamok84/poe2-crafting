// Stellt den Mitleser nach: schickt nach und nach dieselben Stiefel wie beim
// Craften. Benutzt mit ABLAGE_PROBE=werkzeug/ablage-probe.mjs PORT=8839 node server.mjs
const item = (...mods) => `Item Class: Boots\r\nRarity: Rare\r\nStorm Pace\r\nBronze Greaves\r\n--------\r\nItem Level: 81\r\n--------\r\n${mods.join('\r\n')}\r\n`;
const grund = ['30% increased Movement Speed', '+38% to Fire Resistance'];
const folge = [
  [Number(process.env.WARTE ?? 6000), item(...grund)],
  [13000, item(...grund, '+31 to Strength')],
  [4000, item(...grund, '+38% to Cold Resistance')],
];
console.log('bereit');
for (const [warten, text] of folge) {
  await new Promise((weiter) => setTimeout(weiter, warten));
  console.log(Buffer.from(text).toString('base64'));
}
setInterval(() => {}, 60_000);
