// 시세 새로고침 스크립트 — Yahoo Finance 공개 차트 API로 시세를 받아 data.json을 갱신한다.
// 사용법: node scripts/refresh-prices.mjs
// API 키가 필요 없다. 실행 뒤에는 브라우저에서 index.html을 새로고침하면 된다.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = join(root, 'data.json');
const data = JSON.parse(readFileSync(dataPath, 'utf8'));

const symbols = [...new Set(data.accounts.flatMap((a) => a.holdings.map((h) => h.symbol)))];

async function fetchQuote(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta || meta.regularMarketPrice == null) return null;
  return {
    symbol,
    price: meta.regularMarketPrice,
    change: meta.regularMarketPrice - (meta.previousClose ?? meta.regularMarketPrice),
    change_percent: meta.previousClose
      ? ((meta.regularMarketPrice - meta.previousClose) / meta.previousClose) * 100
      : null,
    currency: meta.currency || (symbol.endsWith('.KS') ? 'KRW' : 'USD'),
    name: meta.longName || meta.shortName || symbol,
    as_of: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : new Date().toISOString(),
    fetched_at: Date.now(),
    market_status: null,
  };
}

async function fetchFx() {
  const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?range=1d&interval=1d', {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const json = await res.json();
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta?.regularMarketPrice) throw new Error('환율을 받지 못했습니다.');
  return {
    rate: meta.regularMarketPrice,
    as_of: new Date((meta.regularMarketTime ?? Date.now() / 1000) * 1000).toISOString(),
    fetched_at: Date.now(),
  };
}

const results = [];
for (const symbol of symbols) {
  try {
    const q = await fetchQuote(symbol);
    if (q) results.push(q);
    else console.log(`시세 없음: ${symbol}`);
  } catch (e) {
    console.log(`실패: ${symbol} — ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 120));
}

const fx = await fetchFx();
data.quotes = results;
data.fx = fx;
data.last_fetched_at = Date.now();

// 오늘 스냅샷을 추가한다. 평가액·매입액은 현재 시세와 매수 환율로 계산한다.
const quoteBySymbol = new Map(results.map((q) => [q.symbol, q]));
let totalValue = 0;
let totalCost = 0;
for (const acc of data.accounts) {
  for (const h of acc.holdings) {
    const q = quoteBySymbol.get(h.symbol);
    const isDomestic = h.symbol.endsWith('.KS');
    const fxRate = isDomestic ? 1 : (h.buy_fx_rate || fx.rate);
    totalCost += h.avg_cost * h.quantity * fxRate;
    if (q) totalValue += q.price * h.quantity * (isDomestic ? 1 : fx.rate);
  }
}
const today = new Date().toISOString().slice(0, 10);
data.snapshots = (data.snapshots || []).filter((s) => s.date !== today);
data.snapshots.push({ date: today, total_cost_krw: totalCost, total_value_krw: totalValue });

writeFileSync(dataPath, JSON.stringify(data, null, 1) + '\n', 'utf8');
console.log(`완료: 시세 ${results.length}/${symbols.length}건, 환율 ${fx.rate}, 오늘 평가액 ${Math.round(totalValue).toLocaleString('ko-KR')}원`);
