// 보유 주식 대시보드 — data.json을 읽어 계좌별·보유자별 평가액, 배당, 세금을 보여준다.
// 시세는 data.json에 들어 있는 캐시 값을 쓴다. 최신 시세는 scripts/refresh-prices.mjs로 갱신한다.

const state = { data: null, market: 'all', owner: 'all', tab: 'summary' };

const fmtKRW = (n) => {
  if (n == null || Number.isNaN(n)) return '-';
  const sign = n < 0 ? '-' : '';
  return sign + Math.round(Math.abs(n)).toLocaleString('ko-KR') + '원';
};
const fmtKRWShort = (n) => {
  if (n == null || Number.isNaN(n)) return '-';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e8) return sign + (abs / 1e8).toFixed(2) + '억원';
  if (abs >= 1e4) return sign + (abs / 1e4).toFixed(1) + '만원';
  return fmtKRW(n);
};
const fmtPct = (n) => (n == null || Number.isNaN(n) ? '-' : (n >= 0 ? '+' : '') + n.toFixed(2) + '%');
const fmtUSD = (n) => (n == null || Number.isNaN(n) ? '-' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const OWNER_LABEL = { self: '본인', spouse: '배우자', child: '자녀' };
const TYPE_LABEL = { general: '일반', isa: 'ISA', pension: '연금' };
const FREQ_COUNT = { annual: 1, semiannual: 2, quarterly: 4, monthly: 12 };
const PALETTE = ['#102a43', '#175cd3', '#d92d20', '#b54708', '#067647', '#6941c6', '#c01048', '#363f72', '#0086c9', '#6172f3', '#9aa4b2'];

async function load() {
  const res = await fetch('data.json');
  if (!res.ok) throw new Error('data.json을 읽지 못했습니다. data.sample.json을 data.json으로 복사해 주세요.');
  state.data = await res.json();
  enrich();
  renderAll();
}

function enrich() {
  const d = state.data;
  const quoteBySymbol = new Map(d.quotes.map((q) => [q.symbol, q]));
  const divBySymbol = new Map(d.dividends.map((v) => [v.symbol, v]));
  d.quoteBySymbol = quoteBySymbol;
  d.divBySymbol = divBySymbol;
  d.allHoldings = [];
  for (const acc of d.accounts) {
    acc.holdings = acc.holdings || [];
    for (const h of acc.holdings) {
      const q = quoteBySymbol.get(h.symbol);
      const isDomestic = h.symbol.endsWith('.KS');
      const fx = isDomestic ? 1 : (h.buy_fx_rate || d.fx.rate);
      const price = q ? q.price : null;
      const valueKrw = price == null ? null : price * h.quantity * (isDomestic ? 1 : d.fx.rate);
      const costKrw = h.avg_cost * h.quantity * fx;
      const div = divBySymbol.get(h.symbol);
      let annualDivKrw = 0;
      if (div && div.pays_dividend && div.amount_per_share) {
        const count = FREQ_COUNT[div.frequency] || 1;
        const rate = div.currency === 'USD' ? d.fx.rate : 1;
        annualDivKrw = div.amount_per_share * count * h.quantity * rate;
      }
      Object.assign(h, {
        account: acc, market: isDomestic ? 'domestic' : 'foreign',
        owner: acc.owner, type: acc.type, price, valueKrw, costKrw,
        gainKrw: valueKrw == null ? null : valueKrw - costKrw,
        gainPct: valueKrw == null ? null : ((valueKrw - costKrw) / costKrw) * 100,
        todayKrw: q && q.change != null ? q.change * h.quantity * (isDomestic ? 1 : d.fx.rate) : 0,
        annualDivKrw, dividend: div || null,
      });
      d.allHoldings.push(h);
    }
  }
}

function filteredHoldings() {
  return state.data.allHoldings.filter((h) =>
    (state.market === 'all' || h.market === state.market) &&
    (state.owner === 'all' || h.owner === state.owner));
}

function sumVal(list, key) {
  return list.reduce((s, h) => s + (h[key] == null ? 0 : h[key]), 0);
}

function renderAll() {
  const d = state.data;
  const asOf = new Date(d.fx.as_of);
  document.getElementById('metaLine').textContent =
    `환율 ${d.fx.rate.toLocaleString('ko-KR')}원 · 시세 기준 ${asOf.getFullYear()}.${String(asOf.getMonth() + 1).padStart(2, '0')}.${String(asOf.getDate()).padStart(2, '0')} · 계좌 ${d.accounts.length}개 · 종목 ${d.allHoldings.length}건`;
  document.getElementById('footnote').textContent =
    '시세는 data.json 캐시 기준이며, scripts/refresh-prices.mjs로 갱신합니다. ' +
    '배당은 연 1회·반기·분기·월 단위 지급을 연간 합산한 예상치이고, 세금은 일반 15.4%·미국 원천징수 15%·ISA 비과세 한도 뒤 9.9%·연금 과세이연 기준으로 추정한 값입니다. ' +
    '시세가 없는 종목(U)은 평가액 합계에서 빠져 있습니다.';
  renderSummaryCards();
  renderSummary();
  renderProfit();
  renderTax();
  renderDividend();
  renderTrend();
  renderWeight();
}

function renderSummaryCards() {
  const list = filteredHoldings();
  const value = sumVal(list, 'valueKrw');
  const cost = sumVal(list, 'costKrw');
  const gain = value - cost;
  const today = sumVal(list, 'todayKrw');
  const div = sumVal(list, 'annualDivKrw');
  const cards = [
    { label: '총 평가액', value: fmtKRW(value), detail: `매입 ${fmtKRWShort(cost)} · ${list.length}건` },
    { label: '오늘 변동', value: (today >= 0 ? '+' : '-') + fmtKRWShort(Math.abs(today)), detail: '', cls: today >= 0 ? 'up' : 'down' },
    { label: '누적 손익', value: (gain >= 0 ? '+' : '-') + fmtKRWShort(Math.abs(gain)), detail: `수익률 ${fmtPct(cost ? (gain / cost) * 100 : null)}`, cls: gain >= 0 ? 'up' : 'down' },
    { label: '연 예상 배당', value: fmtKRWShort(div), detail: `월 평균 ${fmtKRWShort(div / 12)}`, cls: '' },
  ];
  document.getElementById('summaryCards').innerHTML = cards.map((c) => `
    <div class="card">
      <div class="label">${c.label}</div>
      <div class="value ${c.cls || ''}">${c.value}</div>
      <div class="detail">${c.detail}</div>
    </div>`).join('');
}

function accountRows(list) {
  const byAcc = new Map();
  for (const h of list) {
    const a = byAcc.get(h.account.id) || { acc: h.account, value: 0, cost: 0, div: 0, count: 0 };
    a.value += h.valueKrw || 0;
    a.cost += h.costKrw;
    a.div += h.annualDivKrw;
    a.count += 1;
    byAcc.set(h.account.id, a);
  }
  return [...byAcc.values()].sort((a, b) => b.value - a.value);
}

function renderSummary() {
  const list = filteredHoldings();
  const accs = accountRows(list);
  const owners = ['self', 'spouse', 'child'].map((o) => {
    const sub = list.filter((h) => h.owner === o);
    return { label: OWNER_LABEL[o], value: sumVal(sub, 'valueKrw'), cost: sumVal(sub, 'costKrw'), count: sub.length };
  }).filter((o) => o.count > 0);
  const rows = [...list].sort((a, b) => (b.valueKrw || 0) - (a.valueKrw || 0));
  document.getElementById('panel-summary').innerHTML = `
    <h2>계좌별 평가액</h2>
    <table><thead><tr><th>계좌</th><th>보유자</th><th>유형</th><th>종목</th><th>평가액</th><th>손익</th><th>연 배당</th></tr></thead>
    <tbody>${accs.map((a) => {
      const g = a.value - a.cost;
      return `<tr><td>${a.acc.name}<br><span class="muted">${a.acc.broker || ''}</span></td>
        <td>${OWNER_LABEL[a.acc.owner]}</td><td>${TYPE_LABEL[a.acc.type]}</td><td class="num">${a.count}</td>
        <td class="num">${fmtKRW(a.value)}</td>
        <td class="num ${g >= 0 ? 'up' : 'down'}">${fmtKRW(g)}</td>
        <td class="num">${fmtKRW(a.div)}</td></tr>`;
    }).join('')}</tbody></table>
    <h2>보유자별 합계</h2>
    <table><thead><tr><th>보유자</th><th>종목</th><th>평가액</th><th>매입액</th><th>손익</th></tr></thead>
    <tbody>${owners.map((o) => {
      const g = o.value - o.cost;
      return `<tr><td>${o.label}</td><td class="num">${o.count}</td><td class="num">${fmtKRW(o.value)}</td>
        <td class="num">${fmtKRW(o.cost)}</td><td class="num ${g >= 0 ? 'up' : 'down'}">${fmtKRW(g)}</td></tr>`;
    }).join('')}</tbody></table>
    <h2>종목 목록 (평가액 순)</h2>
    <table><thead><tr><th>종목</th><th>계좌</th><th>수량</th><th>평단</th><th>현재가</th><th>평가액</th><th>손익</th></tr></thead>
    <tbody>${rows.map((h) => `
      <tr><td>${h.name}<br><span class="muted">${h.symbol}</span></td>
      <td>${h.account.name}</td><td class="num">${h.quantity.toLocaleString('ko-KR')}</td>
      <td class="num">${h.market === 'foreign' ? fmtUSD(h.avg_cost) : fmtKRW(h.avg_cost)}</td>
      <td class="num">${h.price == null ? '<span class="muted">시세 없음</span>' : (h.market === 'foreign' ? fmtUSD(h.price) : fmtKRW(h.price))}</td>
      <td class="num">${h.valueKrw == null ? '-' : fmtKRW(h.valueKrw)}</td>
      <td class="num ${h.gainKrw == null ? '' : (h.gainKrw >= 0 ? 'up' : 'down')}">${h.gainKrw == null ? '-' : fmtKRW(h.gainKrw) + ' (' + fmtPct(h.gainPct) + ')'}</td></tr>`).join('')}</tbody></table>`;
}

function renderProfit() {
  const list = filteredHoldings();
  const snaps = state.data.snapshots || [];
  let periodHtml = '<p class="muted">추이 기록이 없습니다.</p>';
  if (snaps.length >= 2) {
    const last = snaps[snaps.length - 1];
    const prev = snaps[snaps.length - 2];
    const week = snaps[Math.max(0, snaps.length - 8)];
    const first = snaps[0];
    const row = (label, from, to) => {
      const diff = to.total_value_krw - from.total_value_krw;
      const pct = (diff / from.total_value_krw) * 100;
      return `<tr><td>${label}</td><td class="num">${fmtKRW(from.total_value_krw)}</td><td class="num">${fmtKRW(to.total_value_krw)}</td>
        <td class="num ${diff >= 0 ? 'up' : 'down'}">${fmtKRW(diff)} (${fmtPct(pct)})</td></tr>`;
    };
    periodHtml = `<table><thead><tr><th>기간</th><th>시작</th><th>현재</th><th>변동</th></tr></thead><tbody>
      ${row('오늘', prev, last)}
      ${row('최근 7일', week, last)}
      ${row('기록 전체 (' + first.date + ' ~ ' + last.date + ')', first, last)}
      </tbody></table>
      <p class="muted">기간 수익은 전체 포트폴리오 스냅샷 기준입니다. 필터(국내·해외·보유자)와 무관합니다.</p>`;
  }
  const rows = [...list].sort((a, b) => (b.gainKrw ?? -Infinity) - (a.gainKrw ?? -Infinity));
  document.getElementById('panel-profit').innerHTML = `
    <h2>기간별 수익</h2>${periodHtml}
    <h2>종목별 손익</h2>
    <table><thead><tr><th>종목</th><th>매입액</th><th>평가액</th><th>손익</th><th>수익률</th></tr></thead>
    <tbody>${rows.map((h) => `
      <tr><td>${h.name} <span class="muted">${h.symbol}</span></td>
      <td class="num">${fmtKRW(h.costKrw)}</td>
      <td class="num">${h.valueKrw == null ? '-' : fmtKRW(h.valueKrw)}</td>
      <td class="num ${h.gainKrw == null ? '' : (h.gainKrw >= 0 ? 'up' : 'down')}">${h.gainKrw == null ? '-' : fmtKRW(h.gainKrw)}</td>
      <td class="num ${h.gainPct == null ? '' : (h.gainPct >= 0 ? 'up' : 'down')}">${fmtPct(h.gainPct)}</td></tr>`).join('')}</tbody></table>`;
}

function dividendTax(h) {
  // 계좌 유형별 배당 세금 추정. ISA는 비과세 한도 안 0%, 연금은 과세이연으로 지금 0%.
  if (h.type === 'isa' || h.type === 'pension') return { rate: 0, label: h.type === 'isa' ? '비과세' : '과세이연' };
  if (h.market === 'foreign') return { rate: 0.15, label: '미국 원천징수 15%' };
  return { rate: 0.154, label: '일반 15.4%' };
}

function renderTax() {
  const list = filteredHoldings().filter((h) => h.annualDivKrw > 0);
  const byAcc = new Map();
  let totalDiv = 0, totalTax = 0;
  for (const h of list) {
    const t = dividendTax(h);
    const tax = h.annualDivKrw * t.rate;
    totalDiv += h.annualDivKrw;
    totalTax += tax;
    const a = byAcc.get(h.account.id) || { acc: h.account, div: 0, tax: 0 };
    a.div += h.annualDivKrw;
    a.tax += tax;
    byAcc.set(h.account.id, a);
  }
  const rows = [...byAcc.values()].sort((a, b) => b.div - a.div);
  document.getElementById('panel-tax').innerHTML = `
    <div class="grid2">
      <div class="box"><h3>연 예상 배당 (세전)</h3><div class="card" style="border:0;padding:0"><div class="value">${fmtKRW(totalDiv)}</div></div></div>
      <div class="box"><h3>연 예상 배당 세금</h3><div class="card" style="border:0;padding:0"><div class="value">${fmtKRW(totalTax)}</div><div class="detail">세후 예상 배당 ${fmtKRW(totalDiv - totalTax)}</div></div></div>
    </div>
    <h2>계좌별 배당 세금</h2>
    <table><thead><tr><th>계좌</th><th>유형</th><th>세전 배당</th><th>예상 세금</th><th>세후 배당</th></tr></thead>
    <tbody>${rows.map((a) => `<tr><td>${a.acc.name}</td><td>${TYPE_LABEL[a.acc.type]}</td>
      <td class="num">${fmtKRW(a.div)}</td><td class="num">${fmtKRW(a.tax)}</td><td class="num">${fmtKRW(a.div - a.tax)}</td></tr>`).join('')}</tbody></table>
    <h2>종목별 배당 세금</h2>
    <table><thead><tr><th>종목</th><th>세율</th><th>세전 배당</th><th>예상 세금</th></tr></thead>
    <tbody>${[...list].sort((a, b) => b.annualDivKrw - a.annualDivKrw).map((h) => {
      const t = dividendTax(h);
      return `<tr><td>${h.name} <span class="muted">${h.symbol}</span></td><td>${t.label}</td>
        <td class="num">${fmtKRW(h.annualDivKrw)}</td><td class="num">${fmtKRW(h.annualDivKrw * t.rate)}</td></tr>`;
    }).join('')}</tbody></table>
    <p class="note">ISA는 비과세 한도(순이익 200만원·서민형 400만원) 안에서 0%, 한도를 넘기면 9.9%가 적용되지만 이 표는 한도 안으로 봅니다. 연금 계좌는 인출 때까지 과세가 미뤄집니다. 금융소득이 연 2,000만원을 넘기면 종합과세 대상이 될 수 있으니 참고만 해 주세요.</p>`;
}

function renderDividend() {
  const d = state.data;
  const list = filteredHoldings().filter((h) => h.annualDivKrw > 0);
  const now = new Date();
  const months = [];
  for (let i = 0; i < 12; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push({ key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`, label: `${dt.getMonth() + 1}월`, total: 0 });
  }
  const byKey = new Map(months.map((m) => [m.key, m]));
  for (const h of list) {
    const div = h.dividend;
    if (!div || !div.amount_per_share) continue;
    const count = FREQ_COUNT[div.frequency] || 1;
    const step = 12 / count;
    const anchorSrc = div.pay_date || div.ex_date;
    const anchorMonth = anchorSrc ? new Date(anchorSrc).getMonth() : now.getMonth();
    const rate = div.currency === 'USD' ? d.fx.rate : 1;
    const perPay = div.amount_per_share * h.quantity * rate;
    for (let k = 0; k < count; k++) {
      const offset = ((anchorMonth - now.getMonth()) + 12 + Math.round(k * step)) % 12;
      months[offset].total += perPay;
    }
  }
  const max = Math.max(...months.map((m) => m.total), 1);
  const total = months.reduce((s, m) => s + m.total, 0);
  document.getElementById('panel-dividend').innerHTML = `
    <h2>향후 12개월 월별 예상 배당 (합계 ${fmtKRW(total)})</h2>
    ${months.map((m) => `<div class="bar-row"><span class="m">${m.label}</span>
      <span class="bar" style="width:${Math.max(1, (m.total / max) * 100)}%"></span>
      <span class="v num">${fmtKRW(m.total)}</span></div>`).join('')}
    <h2>종목별 연 예상 배당</h2>
    <table><thead><tr><th>종목</th><th>주기</th><th>주당 배당</th><th>수량</th><th>연 배당</th><th>배당률</th></tr></thead>
    <tbody>${[...list].sort((a, b) => b.annualDivKrw - a.annualDivKrw).map((h) => {
      const div = h.dividend;
      return `<tr><td>${h.name} <span class="muted">${h.symbol}</span></td>
        <td>${{ annual: '연 1회', semiannual: '반기', quarterly: '분기', monthly: '월' }[div.frequency] || '-'}</td>
        <td class="num">${div.currency === 'USD' ? fmtUSD(div.amount_per_share) : fmtKRW(div.amount_per_share)}</td>
        <td class="num">${h.quantity.toLocaleString('ko-KR')}</td>
        <td class="num">${fmtKRW(h.annualDivKrw)}</td>
        <td class="num">${div.yield_percent == null ? '-' : div.yield_percent.toFixed(2) + '%'}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function drawLine(canvas, points) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height, pad = 36;
  ctx.clearRect(0, 0, W, H);
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i) => pad + (i / (points.length - 1)) * (W - pad * 2);
  const y = (v) => H - pad - ((v - min) / span) * (H - pad * 2);
  ctx.strokeStyle = '#e5e7eb';
  ctx.beginPath();
  for (let g = 0; g <= 3; g++) { const gy = pad + (g / 3) * (H - pad * 2); ctx.moveTo(pad, gy); ctx.lineTo(W - pad, gy); }
  ctx.stroke();
  ctx.fillStyle = '#6b7280'; ctx.font = '12px sans-serif';
  ctx.fillText(fmtKRWShort(max), 4, pad + 4);
  ctx.fillText(fmtKRWShort(min), 4, H - pad + 12);
  ctx.strokeStyle = '#102a43'; ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((p, i) => { if (i === 0) ctx.moveTo(x(i), y(p.value)); else ctx.lineTo(x(i), y(p.value)); });
  ctx.stroke();
  ctx.fillStyle = '#102a43';
  points.forEach((p, i) => { ctx.beginPath(); ctx.arc(x(i), y(p.value), 3, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillStyle = '#6b7280';
  ctx.fillText(points[0].date.slice(5), pad, H - 8);
  ctx.fillText(points[points.length - 1].date.slice(5), W - pad - 40, H - 8);
}

function renderTrend() {
  const snaps = state.data.snapshots || [];
  if (snaps.length < 2) {
    document.getElementById('panel-trend').innerHTML = '<p class="muted">추이 기록이 없습니다.</p>';
    return;
  }
  const points = snaps.map((s) => ({ date: s.date, value: s.total_value_krw }));
  const first = points[0], last = points[points.length - 1];
  const diff = last.value - first.value;
  document.getElementById('panel-trend').innerHTML = `
    <h2>전체 평가액 추이 (${first.date} ~ ${last.date})</h2>
    <div class="box"><canvas id="trendChart" width="1000" height="340"></canvas>
    <p class="muted">기간 변동 ${fmtKRW(diff)} (${fmtPct((diff / first.value) * 100)})</p></div>
    <h2>일별 기록</h2>
    <table><thead><tr><th>날짜</th><th>평가액</th><th>매입액</th><th>손익</th></tr></thead>
    <tbody>${[...snaps].reverse().map((s) => {
      const g = s.total_value_krw - s.total_cost_krw;
      return `<tr><td>${s.date}</td><td class="num">${fmtKRW(s.total_value_krw)}</td>
        <td class="num">${fmtKRW(s.total_cost_krw)}</td>
        <td class="num ${g >= 0 ? 'up' : 'down'}">${fmtKRW(g)}</td></tr>`;
    }).join('')}</tbody></table>`;
  drawLine(document.getElementById('trendChart'), points);
}

function drawDonut(canvas, items) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 14, inner = r * 0.62;
  const total = items.reduce((s, it) => s + it.value, 0) || 1;
  let a = -Math.PI / 2;
  ctx.clearRect(0, 0, W, H);
  items.forEach((it, i) => {
    const sweep = (it.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a, a + sweep);
    ctx.closePath();
    ctx.fillStyle = PALETTE[i % PALETTE.length];
    ctx.fill();
    a += sweep;
  });
  ctx.beginPath(); ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.fillStyle = '#1a1d21'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(fmtKRWShort(total), cx, cy - 2);
  ctx.fillStyle = '#6b7280'; ctx.font = '13px sans-serif';
  ctx.fillText('합계', cx, cy + 20);
  ctx.textAlign = 'left';
}

function donutBlock(title, groups) {
  const top = groups.slice(0, 8);
  const rest = groups.slice(8);
  const items = [...top];
  if (rest.length) items.push({ label: '기타', value: rest.reduce((s, g) => s + g.value, 0) });
  const id = 'donut-' + Math.random().toString(36).slice(2, 8);
  setTimeout(() => {
    const c = document.getElementById(id);
    if (c) drawDonut(c, items);
  }, 0);
  return `<div class="box"><h3>${title}</h3><canvas id="${id}" width="340" height="340"></canvas>
    <ul class="legend">${items.map((it, i) => `<li><span><span class="dot" style="background:${PALETTE[i % PALETTE.length]}"></span>${it.label}</span><span class="num">${fmtKRWShort(it.value)}</span></li>`).join('')}</ul></div>`;
}

function renderWeight() {
  const list = filteredHoldings().filter((h) => (h.valueKrw || 0) > 0);
  const byHolding = [...list].sort((a, b) => b.valueKrw - a.valueKrw)
    .map((h) => ({ label: `${h.name} (${h.symbol})`, value: h.valueKrw }));
  const byAcc = accountRows(list).map((a) => ({ label: a.acc.name, value: a.value }));
  const byOwner = ['self', 'spouse', 'child']
    .map((o) => ({ label: OWNER_LABEL[o], value: sumVal(list.filter((h) => h.owner === o), 'valueKrw') }))
    .filter((o) => o.value > 0);
  document.getElementById('panel-weight').innerHTML = `
    <div class="grid2">
      ${donutBlock('종목별 비중', byHolding)}
      ${donutBlock('계좌별 비중', byAcc)}
    </div>
    <div style="height:12px"></div>
    <div class="grid2">
      ${donutBlock('보유자별 비중', byOwner)}
      ${donutBlock('국내·해외 비중', [
        { label: '국내', value: sumVal(list.filter((h) => h.market === 'domestic'), 'valueKrw') },
        { label: '해외', value: sumVal(list.filter((h) => h.market === 'foreign'), 'valueKrw') },
      ])}
    </div>`;
}

document.getElementById('reloadBtn').addEventListener('click', () => load().catch((e) => alert(e.message)));
document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  state.tab = btn.dataset.tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === btn));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + state.tab));
  if (state.tab === 'trend') renderTrend();
  if (state.tab === 'weight') renderWeight();
});
document.getElementById('marketFilter').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-market]');
  if (!btn) return;
  state.market = btn.dataset.market;
  document.querySelectorAll('#marketFilter .chip').forEach((c) => c.classList.toggle('active', c === btn));
  renderAll();
});
document.getElementById('ownerFilter').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-owner]');
  if (!btn) return;
  state.owner = btn.dataset.owner;
  document.querySelectorAll('#ownerFilter .chip').forEach((c) => c.classList.toggle('active', c === btn));
  renderAll();
});

load().catch((e) => {
  document.getElementById('metaLine').textContent = e.message;
});
