import assert from 'node:assert/strict';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {addSiteNavigation, copyNavigationAssets} from '../../../scripts/lib/site-navigation.mjs';

const source = new URL('../frontend/', import.meta.url);
const preview = new URL('../.local/preview/', import.meta.url);
const entry = new URL('chips/', preview);
await mkdir(entry, {recursive:true, mode:0o700});
const cases = JSON.parse(await readFile(new URL('../../../site/cases.json', import.meta.url), 'utf8'));
const navigation = cases.map(item => ({...item, kind:'local'}));
navigation.push({id:'chips', title:'筹码分布热图', kind:'local', entry:'/chips/'});
await copyNavigationAssets(fileURLToPath(preview));
const revision=process.env.CHIPS_REVIEW_REVISION;
if(revision)assert.match(revision,/^[0-9a-f]{40}$/);
let template = await readFile(new URL('index.html', source), 'utf8');
if(revision)template=template.replace('</head>','<meta name="ftshare-source-revision" content="'+revision+'"></head>');
const html = addSiteNavigation(template, 'chips', navigation, 'chips').replace(
  /href="(\/(?!\/)[^"]*)"/g,
  (attribute, route) => route === '/chips/' || route.startsWith('/library/') ? attribute : 'href="https://etf.jtxaionline.com' + route + '"'
);
await writeFile(new URL('index.html', entry), html);
for (const file of ['chart.css','chart.js','engine.js']) {
  await copyFile(new URL(file, source), new URL(file, entry));
}
