import assert from 'node:assert/strict';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {addSiteNavigation,caseLinkContent} from '../../../scripts/lib/site-navigation.mjs';
import {readArchivedProjections} from './publish-review.mjs';

const [stageDirectory,archiveDirectory,revision]=process.argv.slice(2);
assert(stageDirectory&&archiveDirectory&&/^[0-9a-f]{40}$/.test(revision??''),
  '用法 node cases/chips/scripts/stage-live.mjs <正式站副本> <筹码运行目录> <提交 SHA>');
const site=resolve(stageDirectory), target=join(site,'chips');
const root=fileURLToPath(new URL('../../../',import.meta.url));
const registry=JSON.parse(await readFile(join(root,'site/cases.json'),'utf8'));
const chips={id:'chips',title:'筹码分布热图',navTitle:'筹码分布热图',kind:'local',entry:'/chips/'};
const cases=[...registry.map(item=>({...item,kind:'local'})),chips];
const frontend=join(root,'cases/chips/frontend');
const entry=await readFile(join(frontend,'index.html'),'utf8');
const navFile=join(site,'library/navigation.js');
const nav=await readFile(navFile,'utf8');
const projections=await readArchivedProjections(resolve(archiveDirectory));
const navMarker='// FtShare chips sidebar entry';
const link='<li class="ft-side-case"><a class="ft-case-link" href="/chips/" title="'+chips.title+'" aria-label="'+chips.title+'">'+
  caseLinkContent(chips.entry,chips.title)+'</a></li>';
const inject=navMarker+'\n'+
  'document.querySelectorAll(".ft-side-cases").forEach(menu => {\n'+
  '  if (!menu.querySelector(\'a[href="/chips/"]\')) menu.insertAdjacentHTML("beforeend", '+JSON.stringify(link)+');\n'+
  '});\n';
await mkdir(target,{recursive:true,mode:0o700});
await Promise.all([
  writeFile(join(target,'index.html'),addSiteNavigation(entry.replace('</head>',
    '<meta name="ftshare-source-revision" content="'+revision+'"></head>'),'chips',cases,'chips')),
  ...['chart.css','chart.js','engine.js'].map(file=>copyFile(join(frontend,file),join(target,file))),
  ...[...projections].map(([file,data])=>writeFile(join(target,file),JSON.stringify(data))),
  ...(nav.includes(navMarker)?[]:[writeFile(navFile,inject+nav)])
]);
