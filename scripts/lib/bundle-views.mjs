import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile,appendFile} from 'node:fs/promises';
import {join} from 'node:path';

const requireEtf = createRequire(new URL('../../cases/etf/package.json', import.meta.url));

// Keep source modules available for local previews. Use content hashes for public bundles.
export async function bundleViews(directory, divergence) {
  const {build} = requireEtf('esbuild');
  const headers = [];
  const views = [
    ['assets/dashboard.js', '/assets/dashboard.js', ['index.html','etf/index.html']],
    ['cases/berkshire-13f/case.js', './case.js', ['cases/berkshire-13f/index.html']]
  ];
  if (divergence) views.push(['cases/etf-divergence/app.mjs','app.mjs',['cases/etf-divergence/index.html']]);
  for (const [source, url, pages] of views) {
    const {outputFiles} = await build({entryPoints:[join(directory,source)], bundle:true,
      write:false, format:'esm', target:'es2022', minify:true, legalComments:'inline'});
    const contents = outputFiles[0].contents;
    const digest = createHash('sha256').update(contents).digest('hex').slice(0,12);
    const asset = '/assets/view-' + digest + '.js';
    await writeFile(join(directory,asset),contents);
    headers.push(asset,'  Cache-Control: public, max-age=86400');
    for (const page of pages) {
      const file = join(directory,page);
      const html = await readFile(file,'utf8');
      if (!html.includes('src="'+url+'"')) throw Error('Missing view entry in '+page);
      await writeFile(file,html.replace('src="'+url+'"','src="'+asset+'"')
        .replace(/<link rel="modulepreload"[^>]*>/g,'')
        .replace(/<meta charset="[^"]+">/i, '$&\n<link rel="modulepreload" href="'+asset+'">'));
    }
  }
  await appendFile(join(directory,'_headers'),'\n'+headers.join('\n')+'\n');
}
