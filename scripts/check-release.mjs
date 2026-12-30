import {createHash} from 'node:crypto';
import publicText from './lib/public-text.cjs';
import {execFileSync} from 'node:child_process';
import {readFile,lstat} from 'node:fs/promises';
const files=[...new Set(execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(Boolean))];
const berkshireSource = new Set(['README.md', 'frontend/case.js', 'frontend/events.js', 'frontend/holdings-map.css', 'frontend/index.html']);
// Match restricted provenance identifiers without publishing their names in the checker.
const restrictedProvenance = new Set([
  '7e099f39b84ea79559b3e85ea046804e63725fd1f46b37f281276aae20f86dc3',
  'f05ae882dbcd78e5275127b1a99fb5c39cb4c4623c1737f244b7fc7ec79fae55',
  '9b58e68145a79ca0e19957f3e5c88fd92ff2e28a7bd09ed30ee365fc4f9aafe0',
  '39d9c7f38c533a3344a43e91e40d477a1dbbc12148013c9eb5af6a34583ba998',
  'ccaf401678f23153faa5ca2c56748aed531f905f45c787ce5c734d236ffc6a0d',
  '0af2664628326038c95a7bd5baeb715dee4b3443d4a07126d4dca66fd974263b'
]);
const opinionMapFiles = new Set([
  'cases/kol-opinion-map/README.md',
  'cases/kol-opinion-map/frontend/index.html',
  'cases/kol-opinion-map/frontend/board-data.js'
]);
const vixSource = new Set(['README.md', 'frontend/index.html', 'frontend/style.css', 'frontend/app.js', 'frontend/math.js', 'frontend/data-status.js']);
const basisSource = new Set(['README.md', 'collect.mjs', 'depth.mjs', 'cloud-worker.mjs', 'sample.test.mjs', ...['app.js', 'basis.css', 'index.html', 'instruments.mjs', 'market.html', 'market.mjs', 'sample.mjs', 'unavailable.html'].map(name => 'site/' + name)]);
const reviewedTokens = new Set();
function checkProvenance(text, file) {
  for (const [word] of text.normalize('NFKC').matchAll(/[a-zA-Z][a-zA-Z0-9_]{2,64}|[\u3400-\u9fff]{2}/gu)) {
    const token = word.toLowerCase();
    if (reviewedTokens.has(token)) continue;
    if (restrictedProvenance.has(createHash('sha256').update(token).digest('hex'))) {
      throw Error('Internal source identifier selected: ' + file);
    }
    reviewedTokens.add(token);
  }
}
for(const file of files){
 let stat;try{stat=await lstat(file);}catch(e){if(e.code==='ENOENT')continue;throw e;}
 if(!stat.isFile()||stat.isSymbolicLink())throw Error('Unsupported source: '+file);
 if(file.startsWith('cases/basis/') && !basisSource.has(file.slice('cases/basis/'.length)))throw Error('Unexpected basis case file: '+file);
 if(file.startsWith('cases/kol-opinion-map/') && !opinionMapFiles.has(file))throw Error('Unexpected opinion map file: '+file);
 const prefix='cases/berkshire-13f/';
 if(file.startsWith(prefix) && !berkshireSource.has(file.slice(prefix.length)))throw Error('Unexpected Berkshire release file: '+file);
 if(/\.(?:csv|tsv|jsonl|ndjson|parquet|feather|arrow|xlsx?|sqlite3?|duckdb|db|zip|tgz|tar|tar\.gz|7z)$/i.test(file))throw Error('Data file or archive selected: '+file);
 if(file.startsWith('cases/vix/')&&!vixSource.has(file.slice('cases/vix/'.length)))throw Error('Unexpected VIX release file: '+file);
 if(/(^|\/)(node_modules|dist|\.local|\.wrangler|private|releases|\.openai)(\/|$)/.test(file))throw Error('Runtime file selected: '+file);
 if(/(^|\/)(\.env(?:\..*)?|\.dev\.vars(?:\..*)?|[^/]+\.(key|pem|log))$/.test(file)&&!file.endsWith('.env.example')&&!file.endsWith('.dev.vars.example'))throw Error('Environment file selected: '+file);
 if(/\.(png|jpg|jpeg|webp)$/.test(file))continue;
 const text=await readFile(file,'utf8');
 publicText.checkPublicText(text,file);
 if(/\b[a-z0-9-]+\.workers\.dev\b|https?:\/\/[a-z0-9.-]+\.(?:internal|lan)\b|https?:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(text))throw Error('Private endpoint selected: '+file);
 if(!file.endsWith('.min.js'))checkProvenance(text,file);
 if(file.startsWith(prefix) && /data:[^'"]*;base64,|<script[^>]*type=["']application\/json|sourceMappingURL|-----BEGIN|(?:localhost|127\.0\.0\.1):\d+/i.test(text))throw Error('Unexpected embedded data or local reference: '+file);
 if(file===prefix+'frontend/events.js'){
  // Only the public, sourced timeline may contain dates. Parse its literal without executing it.
  const literal=/^export const events = (\[[\s\S]*\]);\s*$/.exec(text);
  const events=literal && JSON.parse(literal[1]);
  if(!Array.isArray(events) || !events.length || !events.every(row=>Array.isArray(row) &&
    (row.length===5 || row.length===6) && row.every(v=>typeof v==='string' && v.trim()) &&
    /^\d{4}-\d{2}-\d{2}$/.test(row[0]) && /^https:\/\//.test(row[4]))){
   throw Error('Invalid public timeline: '+file);
  }
 }else if(file.startsWith(prefix) && /\b(?:19|20)\d{2}(?:-\d{2}-\d{2}|Q[1-4])\b/i.test(text))throw Error('Unexpected embedded date: '+file);
 if(/ftshare_sk_[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text))throw Error('Credential selected: '+file);
 if(/\/Users\/[a-zA-Z0-9][^\s"']*|\/var\/folders\//.test(text))throw Error('Machine path selected: '+file);
}
console.log('Source boundary checked: '+files.length+' candidate files; reviewed VIX frontend only.');
