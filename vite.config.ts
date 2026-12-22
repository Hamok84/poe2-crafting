import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const patch = resolve(import.meta.dirname, 'kern/data/patches/1.0.0');
// `vite build --mode oeffentlich` baut die Fassung ohne eigenen Server.
const QUELLE = 'https://raw.githubusercontent.com/Dboire9/POE2_HTC/HEAD/data/patches/1.0.0/prices.json';

/**
 * Der Kern lädt seine Preise über eine Bau-Adresse. Am eigenen PC zeigt sie auf
 * den Server, der die Liste stündlich auffrischt. Öffentlich kommt die Liste
 * direkt von POE2 HTC, und fällt die aus, gilt der Stand vom Bau.
 */
function preise(oeffentlich: boolean): Plugin {
  const id = '\0preise-adresse';
  const code = oeffentlich
    ? `const frisch = ${JSON.stringify(QUELLE)};
const gut = await fetch(frisch, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null)).then((p) => p?.patch === '1.0.0' && Object.keys(p.prices ?? {}).length > 15).catch(() => false);
export default gut ? frisch : import.meta.env.BASE_URL + 'preise.json';`
    : 'export default "/preise.json"';
  return {
    name: 'preise-adresse',
    enforce: 'pre',
    resolveId: (quelle) => (/(@shipped|patches\/1\.0\.0)\/prices\.json\?url$/.test(quelle.replaceAll('\\', '/')) ? id : null),
    load: (geladen) => (geladen === id ? code : null),
    generateBundle() {
      if (oeffentlich) this.emitFile({ type: 'asset', fileName: 'preise.json', source: readFileSync(resolve(patch, 'prices.json')) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const oeffentlich = mode === 'oeffentlich';
  return {
    root: resolve(import.meta.dirname, 'app'),
    base: oeffentlich ? '/poe2-crafting/' : '/',
    plugins: [preise(oeffentlich), react()],
    worker: { format: 'es', plugins: () => [preise(oeffentlich)] },
    resolve: { alias: { '@shipped': patch } },
    build: {
      target: 'es2022',
      outDir: resolve(import.meta.dirname, oeffentlich ? 'dist-oeffentlich' : 'dist'),
      emptyOutDir: true,
      chunkSizeWarningLimit: 900,
    },
  };
});
