import {basis, basisSource, validate} from './market-snapshot-schema.mjs';

const path = '/api/community/market-snapshot';
const vixPath = '/api/vix/charts';
const basisPath = '/api/basis/charts';
const healthPath = '/vix/data/health.json';
const statusPath = '/vix/data/update-status.json';
const reply = (body, status = 200) => Response.json(body, {
  status, headers: {'cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}
});
const basisRow = (data, id) => {
  const {indexClose, annualizedPct, spreadPoints, changePp} = data.series[id];
  return [data.date, indexClose, annualizedPct, spreadPoints, changePp];
};

export function matchesSnapshot(kind, data, baseline) {
  if (kind === 'basis') return Object.keys(basis).every(id =>
    baseline[id].source === data.source && baseline[id].date === data.date && JSON.stringify(baseline[id].daily.at(-1)) === JSON.stringify(basisRow(data,id)));
  return baseline.asOf === data.date && Object.entries(data.series).every(([id, expected]) => {
    const row = baseline.series.find(s => s.id === id)?.records.find(r => r.date === data.date);
    return row?.vix === expected.value && row.status === expected.status && (row.warning || null) === expected.warning;
  });
}

export function applyBasis(view, id, snapshots) {
  for (const {data} of snapshots) {
    if (data.source !== view.source || data.date <= view.date) continue;
    const row = basisRow(data,id);
    view.daily = [...view.daily,row].slice(-252);
    const monthly = view.monthly.slice();
    if (monthly.at(-1)?.[0].slice(0,7) === data.date.slice(0,7)) monthly.pop();
    view.monthly = [...monthly,row];
    view.date = data.date;
  }
  return view;
}

export function applyVix(view, snapshots) {
  for (const {data, sha} of snapshots) {
    if (data.date <= view.asOf) continue;
    view.calendar = [...view.calendar,data.date].slice(-252);
    view.asOf = data.date;
    view.minDate = view.calendar[0];
    for (const series of view.series) {
      const expected = data.series[series.id];
      series.records = [...series.records.filter(r=>r.date>=view.minDate),{
        date:data.date, close:null, vix:expected?.value ?? null,
        status:expected?.status ?? 'missing_source', warning:expected?.warning ?? null
      }];
    }
    for (const fund of view.etfs) {
      fund.records = [...fund.records.filter(r=>r.date>=view.minDate),
        {date:data.date,close:null,netFlow:null,flowStatus:'share_missing'}];
    }
    for (const fund of view.quality.funds) {
      if (Object.hasOwn(data.series,fund.id)) fund.latest.vix=data.date;
    }
    view.update={runId:'vix-pr-'+sha};
  }
  return view;
}

async function rows(db, kind, after, source) {
  if (kind === 'basis' && source === basisSource) {
    const {results} = await db.prepare('SELECT body FROM basis_cloud_daily WHERE date>? ORDER BY date')
      .bind(after).all();
    return results.map(row => ({data:JSON.parse(row.body)}));
  }
  const {results} = await db.prepare(
    'SELECT sha, body, published FROM market_snapshot_publications WHERE kind=? AND date>? ORDER BY date'
  ).bind(kind,after).all();
  return results.map(row=>({sha:row.sha, data:JSON.parse(row.body), published:row.published}));
}

function internalRequest(request, route) {
  const url = new URL(route, request.url);
  return new Request(url,{headers:{referer:url.origin+(url.pathname===basisPath?'/basis/':'/vix/')}});
}

async function baseline(request, env, context, upstream, kind) {
  const read = async route => {
    const response = await upstream.fetch(internalRequest(request,route),env,context);
    if (!response.ok) throw Error('Current chart is unavailable');
    return response.json();
  };
  if (kind==='vix') return read(vixPath);
  return Object.fromEntries(await Promise.all(Object.entries(basis).map(async ([id,code])=>
    [id,await read(basisPath+'?index='+code)])));
}

async function publish(request, env, context, upstream) {
  if (request.method!=='POST') return reply(null,405);
  const key=env.MARKET_SNAPSHOT_PUBLISH_KEY;
  if (!key || request.headers.get('authorization')!=='Bearer '+key) return reply(null,403);
  const kind=request.headers.get('x-snapshot-kind');
  const sha=request.headers.get('x-merge-sha') || '';
  const pr=Number(request.headers.get('x-pr'));
  if (!['vix','basis'].includes(kind)||!(/^[a-f0-9]{40}$/).test(sha)||!Number.isSafeInteger(pr)||pr<1) return reply(null,400);
  // Bound read size before allocating a body, even without Content-Length.
  const reader=request.body?.getReader();
  if (!reader) return reply(null,400);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, text='', data;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>8192) { await reader.cancel(); return reply(null,413); }
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    data=validate(kind,text);
  } catch { return reply(null,400); }

  const db=env.MARKET_PUBLICATIONS;
  if (!db) return reply(null,503);
  const current=await baseline(request,env,context,upstream,kind);
  if (kind === 'basis' && Object.values(current).some(view => view.source !== data.source))
    return reply({error:'Basis snapshot source differs from the chart'},409);
  const floor=kind==='vix'?current.asOf:current.IH.date;
  if (kind==='basis' && !Object.keys(basis).every(id=>current[id].date===floor)) return reply(null,503);
  if (data.date<=floor) {
    if (data.date===floor && matchesSnapshot(kind,data,current)) return reply({status:'already-live',kind,date:data.date});
    return reply({error:'Snapshot date precedes or conflicts with the embedded chart'},409);
  }
  if (kind === 'basis' && current.IH.source === basisSource) return reply({error:'Basis updates are collected by the scheduled Worker'},409);
  const canonical=JSON.stringify(data);
  const published=new Date().toISOString();
  const stored=await db.prepare(
    'INSERT INTO market_snapshot_publications(kind,date,sha,pr,body,published) '+
    'SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM market_snapshot_publications WHERE kind=? AND date>=?) '+
    'ON CONFLICT DO NOTHING RETURNING sha'
  ).bind(kind,data.date,sha,pr,canonical,published,kind,data.date).first();
  if (stored) return reply({status:'published',kind,date:data.date,sha,pr});
  const prior=await db.prepare('SELECT sha, pr, body FROM market_snapshot_publications WHERE kind=? AND date=?').bind(kind,data.date).first();
  if (prior?.body===canonical) return reply({status:'already-stored',kind,date:data.date,sha:prior.sha,pr:prior.pr});
  return reply({error:'Snapshot date is stale or conflicts with the published record'},409);
}

export function marketSnapshotWorker(upstream) {
  return {async fetch(request,env,context) {
    const url=new URL(request.url);
    if (url.pathname===path) return publish(request,env,context,upstream);
    if (![vixPath,basisPath,healthPath,statusPath].includes(url.pathname)) return upstream.fetch(request,env,context);
    const staticStatus=[healthPath,statusPath].includes(url.pathname);
    const read=req=>staticStatus ? env.ASSETS.fetch(req) : upstream.fetch(req,env,context);
    if (!env.MARKET_PUBLICATIONS || !['GET','HEAD'].includes(request.method)) return read(request);
    // Preserve upstream access controls on the actual client request.
    const original=await read(request);
    if (!original.ok) return original;
    const source=request.method==='HEAD'
      ? await read(internalRequest(request,url.pathname+url.search))
      : original.clone();
    const view=await source.json();
    const kind=url.pathname===basisPath?'basis':'vix';
    const snapshots=await rows(env.MARKET_PUBLICATIONS,kind,kind==='basis'?view.date:view.asOf,view.source);
    if (!snapshots.length) return original;
    let result;
    if (kind==='basis') {
      const id=Object.keys(basis).find(id=>basis[id]===url.searchParams.get('index'));
      if (!id) return original;
      result=applyBasis(view,id,snapshots);
    } else if (url.pathname===vixPath) {
      result=applyVix(view,snapshots);
    } else {
      const {data,sha,published}=snapshots.at(-1);
      const runId='vix-pr-'+sha;
      result=url.pathname===healthPath
        ? {...view, asOf:data.date, updatedAt:published,
           funds:view.funds.map(fund=>Object.hasOwn(data.series,fund.id)?{...fund,vix:data.date}:fund)}
        : {...view, asOf:data.date, requestedThrough:data.date, attemptedAt:published, runId};
    }
    const response=reply(result);
    return request.method==='HEAD'?new Response(null,response):response;
  }};
}
