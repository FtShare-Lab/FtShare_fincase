import { createInterface } from 'node:readline';

const [day, mode, ...extra] = process.argv.slice(2);
if (extra.length || mode && mode !== '--upload') {
  throw new Error('Usage: node scripts/rollup-gateway-logs.mjs YYYY-MM-DD [--upload]');
}
if (!/^20\d\d-\d\d-\d\d$/.test(day ?? '') || !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0,10) !== day) {
  throw new Error('Pass the Beijing date of the complete log export as YYYY-MM-DD.');
}

const rows = new Map();
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let entry;
  try { entry = JSON.parse(line); } catch { continue; }
  if (entry?.event !== 'ftshare_request') continue;
  const {endpoint, calls, failures, rate_limited} = entry, tool = entry.tool ?? null;
  if (typeof endpoint !== 'string' || endpoint.length > 180 ||
      !/^(?:unknown|\/mcp|\/api\/v\d+\/market\/data(?:\/[a-zA-Z0-9_-]+)+)$/.test(endpoint) ||
      !(tool === null || endpoint === '/mcp' && typeof tool === 'string' && /^(?:unknown|ft_v\d+_[a-z0-9_]{1,100})$/.test(tool)) ||
      calls !== 1 || ![0,1].includes(failures) || ![0,1].includes(rate_limited) || rate_limited > failures) {
    throw new Error('The export contains an invalid FtShare event.');
  }
  const key = JSON.stringify([endpoint,tool]);
  if (!rows.has(key)) rows.set(key,{endpoint,tool,calls:0,failures:0,rate_limited:0});
  const aggregate = rows.get(key);
  aggregate.calls += calls;
  aggregate.failures += failures;
  aggregate.rate_limited += rate_limited;
}
if (!rows.size) throw new Error('No FtShare request events found.');
const snapshot = {day,rows:[...rows.values()]};
if (mode !== '--upload') {
  process.stdout.write(JSON.stringify(snapshot)+'\n');
} else {
  const token = process.env.FINCASE_INSIGHTS_TOKEN;
  if (!token) throw new Error('FINCASE_INSIGHTS_TOKEN is required.');
  const target = new URL(process.env.FINCASE_INSIGHTS_GATEWAY_URL ||
    'https://superkline-insights.zippymarshmallow.chatgpt.site/api/fincase/gateway');
  const workbench = target.origin === 'https://superkline-insights.zippymarshmallow.chatgpt.site';
  const localTest = target.protocol === 'http:' && target.hostname === '127.0.0.1';
  if ((!workbench && !localTest) || target.pathname !== '/api/fincase/gateway' ||
      target.search || target.hash || target.username || target.password) {
    throw new Error('Invalid Fincase gateway upload endpoint.');
  }
  const response = await fetch(target,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json','OAI-Sites-Authorization':'Bearer '+token},
    body:JSON.stringify(snapshot)
  });
  if (!response.ok) throw new Error('Fincase gateway rollup upload failed: HTTP '+response.status);
  process.stdout.write(JSON.stringify({day,groups:rows.size,calls:snapshot.rows.reduce((sum,row)=>sum+row.calls,0)})+'\n');
}
