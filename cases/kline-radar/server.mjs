import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {addSiteNavigation} from '../../scripts/lib/site-navigation.mjs';

const route='/cases/kline-radar/';
const api='/api/kline-radar/';
const store=fileURLToPath(new URL('../../.local/kline-radar/display/',import.meta.url));
const read=name=>readFile(new URL(name,import.meta.url));
const mime={mjs:'text/javascript',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};

export async function createRadarServer(directory=store){
  const assets=new Map();
  for(const name of ['app.mjs','chart.mjs','markers.mjs','radar.css'])assets.set(route+name,await read(name));
  for(const name of ['theme.js','navigation.js','navigation.css','ftshare-wordmark.svg','ftshare-wordmark-dark.svg']){
    assets.set('/library/'+name,await read('../../site/'+name));
  }
  assets.set('/library/ftai-mark.svg',await read('../etf/src/assets/ftai-mark.svg'));
  const entry=JSON.parse(await read('../../site/cases.json')).find(x=>x.entry===route);
  const html=addSiteNavigation(String(await read('index.html')),entry.id,[{...entry,kind:'local'}],entry.id);
  const files=await readdir(directory,{withFileTypes:true}).catch(e=>{
    if(e.code!=='ENOENT')throw e;
    return [];
  });
  const dates=files.filter(f=>f.isFile()&&/^\d{4}-\d\d-\d\d\.json$/.test(f.name))
    .map(f=>f.name.slice(0,10)).sort().reverse().slice(0,3);
  const snapshots=new Map(),images=new Set();
  for(const date of dates){
    const data=JSON.parse(await readFile(join(directory,date+'.json'),'utf8'));
    if(data.date!==date)throw Error('Inconsistent snapshot');
    const available=new Set(data.images);
    for(const row of data.rows){
      if(!available.has(row.image_hash))row.image_hash=null;
      else images.add(row.image_hash);
    }
    snapshots.set(date,data);
  }
  return createServer(async(req,res)=>{
    function send(status,body='',type='text/plain'){
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"});
      res.end(body);
    }
    const json=value=>send(200,JSON.stringify(value),'application/json');
    try{
      const origin='http://127.0.0.1:'+req.socket.localPort;
      if(req.headers.host!==origin.slice(7)||(req.headers.origin&&req.headers.origin!==origin))return send(403);
      if(req.method!=='GET')return send(405);
      const {pathname,searchParams:q}=new URL(req.url,origin);
      if(['/',route.slice(0,-1)].includes(pathname)){res.writeHead(302,{Location:route});return res.end()}
      if(pathname===route)return send(200,html,'text/html; charset=utf-8');
      if(pathname==='/contribute/'){
        res.writeHead(302,{Location:'https://github.com/FTShare-Lab/FtShare_fincase/blob/main/CONTRIBUTING.md'});
        return res.end();
      }
      if(assets.has(pathname))return send(200,assets.get(pathname),mime[pathname.split('.').at(-1)]);
      if(req.headers['sec-fetch-site']==='cross-site')return send(403);
      const keys=[...q.keys()].sort().join(',');
      const day=q.get('date')??dates[0],snapshot=snapshots.get(day);
      if(pathname===api+'snapshot'&&(!q.size||keys==='date')){
        if(!dates.length)return json({date:null,dates:[],rows:[],charts:0});
        if(snapshot)return json({date:day,dates,rows:snapshot.rows,charts:Object.keys(snapshot.bars).length});
      }
      const code=q.get('code');
      if(pathname===api+'candles'&&keys==='code,date'&&snapshot&&/^\d{6}$/.test(code)&&snapshot.rows.some(r=>r.stock_code===code)){
        const later=dates.filter(d=>d>day).reverse().map(d=>snapshots.get(d).bars[code]?.at(-1)).filter(Boolean);
        return json({rows:snapshot.bars[code]??[],later});
      }
      const id=q.get('id');
      if(pathname===api+'annotation'&&keys==='id'&&/^[a-f0-9]{64}$/.test(id)&&images.has(id)){
        return send(200,await readFile(join(directory,id+'.png')),'image/png');
      }
      send(404);
    }catch{send(500)}
  });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||8832);
  const server=await createRadarServer();
  server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+route));
}
