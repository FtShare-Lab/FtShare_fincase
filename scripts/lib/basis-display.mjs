import { basisSource } from './market-snapshot-schema.mjs';
import { instruments } from '../../cases/basis/site/instruments.mjs';

const isoDate = value => {
  const date = String(value ?? '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const stamp = Date.parse(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) {
    throw new Error('基差交易日格式无效');
  }
  return date;
};

export function validateBasisDisplay({ source, date, series }) {
  if (source !== basisSource) throw new Error('请用 cases/basis/collect.mjs 从 FtShare 生成基差图表');
  if (isoDate(date) !== date || !series || Object.keys(series).length !== Object.keys(instruments).length) {
    throw new Error('基差图表数据缺少快照日期或指数');
  }
  const display = {};
  for (const code of Object.keys(instruments)) {
    const { coverage, daily, monthly } = series[code] ?? {};
    if (isoDate(coverage) !== coverage || coverage > date || !Array.isArray(daily) || daily.length > 252 ||
        !Array.isArray(monthly) || daily.length < 2 || monthly.length < 1) {
      throw new Error(code + ' 基差图表覆盖范围无效');
    }
    for (const rows of [daily, monthly]) {
      let previous = '';
      for (const row of rows) {
        if (!Array.isArray(row) || row.length !== 5 || isoDate(row[0]) !== row[0] || row[0] <= previous ||
            row.slice(1).some(value => value !== null && !Number.isFinite(value))) {
          throw new Error(code + ' 基差图表记录无效');
        }
        previous = row[0];
      }
      if (previous !== date) throw new Error(code + ' 基差图表截止日期不一致');
    }
    display[code] = { coverage, daily, monthly };
  }
  return { source, date, series: display };
}
