import { requireViewConfig } from './view-config.js';

const slugPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const reserved = new Set(['etf', 'etf-flow', 'vix', 'vix-watch', 'basis', 'basis-monitor', 'etf-divergence', 'index-futures-basis', 'workbench']);
const encode = new TextEncoder();

export function validateCaseSlug(slug) {
  if (!slugPattern.test(slug) || slug.length > 64 || reserved.has(slug)) throw new Error('请填写新的英文案例标识。');
}

export function readCaseMetadata(fields) {
  const author = typeof fields?.author === 'string' ? fields.author.trim() : '';
  const description = typeof fields?.description === 'string' ? fields.description.trim() : '';
  if (!author || author.length > 48 || !description || description.length > 140 || /[\r\n]/.test(author)) {
    throw new Error('请填写作者署名和看板简介。');
  }
  return { author, description };
}

export function canContribute(output) {
  const series = output.charts.flatMap(item => item.data.series);
  return series.length > 0 && series.every(item => item.mode === 'sample')
    && output.charts.some(item => item.data.status !== 'empty' && item.data.series.length);
}

export function contributionFiles(output, fields) {
  if (!canContribute(output)) throw new Error('案例包只支持有图可预览的模拟样例。');
  const slug = fields.slug.trim();
  validateCaseSlug(slug);
  const { author, description } = readCaseMetadata(fields);
  const config = requireViewConfig(output.config);
  const title = config.title;
  const path = 'cases/' + slug + '/';
  const files = {
    [path + 'README.md']: '# ' + title + '\n\n' + description + '\n\n作者 · ' + author +
      '\n\n在本地工作台导入 view.json 预览。[案例贡献说明](https://etf.jtxaionline.com/contribute/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)\n\n图表使用工作台内置的模拟样例。\n',
    [path + 'view.json']: JSON.stringify(config) + '\n',
    [path + 'case.json']: JSON.stringify({ author, description }, null, 2) + '\n'
  };
  if (encode.encode(files[path + 'view.json']).length > 8192) {
    throw new Error('看板配置超过 8 KiB。请减少图表或公式。');
  }
  return files;
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipFiles(files) {
  const local = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = encode.encode(path);
    const data = encode.encode(text);
    const crc = crc32(data);
    const header = new Uint8Array(30);
    const l = new DataView(header.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint16(12, 33, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, name.length, true);
    local.push(header, name, data);
    const central = new Uint8Array(46);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(14, 33, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    directory.push(central, name);
    directorySize += central.length + name.length;
    offset += header.length + name.length + data.length;
  }
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, directory.length / 2, true);
  e.setUint16(10, directory.length / 2, true);
  e.setUint32(12, directorySize, true);
  e.setUint32(16, offset, true);
  return new Blob([...local, ...directory, end], { type: 'application/zip' });
}
