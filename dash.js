/* Small dashboard engine: filters, cross-filtering bar charts, a trend line, KPIs and a sortable table */
window.Dash = function (cfg) {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let all = [], sel = {}, sortCol = null, sortDir = 1, page = 0, q = '';
  const PER = 20;

  const match = (r, skip) => Object.entries(sel).every(([k, v]) => k === skip || String(r[k]) === v);
  const filtered = skip => all.filter(r => match(r, skip));
  const group = (rows, by) => { const m = new Map(); for (const r of rows) { const k = typeof by === 'function' ? by(r) : r[by]; if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

  function setSel(k, v) { if (!v || sel[k] === v) delete sel[k]; else sel[k] = v; page = 0; render(); }

  function buildFilters() {
    $('filters').innerHTML = cfg.filters.map(f => {
      const opts = [...new Set(all.map(r => r[f]).filter(v => v != null))].sort((a, b) => (cfg.order && cfg.order[f]) ? cfg.order[f].indexOf(a) - cfg.order[f].indexOf(b) : String(a).localeCompare(String(b), undefined, {numeric: true}));
      return `<label>${esc(f)}<select data-f="${esc(f)}"><option value="">All</option>${opts.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>`;
    }).join('') + '<button class="reset" id="reset" type="button">Reset all</button>';
    $('filters').addEventListener('change', e => { const f = e.target.dataset.f; if (f) setSel(f, e.target.value); });
    $('reset').addEventListener('click', () => { sel = {}; page = 0; q = ''; $('q').value = ''; render(); });
  }

  function chips() {
    const e = Object.entries(sel);
    $('chips').innerHTML = e.length ? e.map(([k, v]) => `<span class="chip">${esc(k)}: ${esc(v)}<button type="button" data-k="${esc(k)}" aria-label="Remove filter ${esc(k)}">×</button></span>`).join('') : '<span class="hint">Tip: click any bar to filter the whole dashboard. Click it again to clear.</span>';
    document.querySelectorAll('#filters select').forEach(s => { s.value = sel[s.dataset.f] || ''; });
  }

  function barChart(c, el) {
    const rows = filtered(c.by);
    let items = [...group(rows, c.by)].map(([k, rs]) => [k, c.v(rs)]);
    if (Array.isArray(c.sort)) items.sort((a, b) => c.sort.indexOf(a[0]) - c.sort.indexOf(b[0]));
    else if (c.sort === 'key') items.sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, {numeric: true}));
    else items.sort((a, b) => b[1] - a[1]);
    if (c.top) items = items.slice(0, c.top);
    const max = Math.max(...items.map(i => i[1]), 0) || 1, cur = sel[c.by];
    el.innerHTML = `<h2>${esc(c.t)}</h2><div class="bars">${items.map(([k, v]) => `<button type="button" class="bar${cur === String(k) ? ' on' : cur ? ' dim' : ''}" data-by="${esc(c.by)}" data-k="${esc(k)}" title="Filter by ${esc(k)}"><span class="k">${esc(k)}</span><span class="t"><i style="width:${(Math.max(v, 0) / max * 100).toFixed(1)}%"></i></span><span class="v">${esc(c.f(v))}</span></button>`).join('') || '<p class="hint">No data for this selection.</p>'}</div>`;
  }

  function lineChart(c, el) {
    if (!el.querySelector('svg')) el.innerHTML = `<h2>${esc(c.t)}</h2><div class="fig"><svg role="img" aria-label="${esc(c.t)}"></svg></div>${c.note ? `<p class="hint" style="margin:8px 0 0">${esc(c.note)}</p>` : ''}`;
    const s = el.querySelector('svg');
    const pts = [...group(filtered(), c.x)].filter(([k]) => !c.keep || c.keep(String(k))).map(([k, rs]) => [k, c.v(rs)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const fc = [];
    if (c.forecast && pts.length > 2) { // least-squares linear trend
      const n = pts.length, xs = pts.map((_, i) => i), ys = pts.map(p => p[1]);
      const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
      const m = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1), b0 = my - m * mx;
      const last = +pts[n - 1][0];
      fc.push([pts[n - 1][0], ys[n - 1]]);
      for (let i = 1; i <= c.forecast; i++) fc.push([String(last + i), Math.max(0, b0 + m * (n - 1 + i))]);
    }
    s._draw = () => {
      const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
      const keys = [...pts.map(p => p[0]), ...fc.slice(1).map(p => p[0])], N = keys.length;
      if (!N) { s.innerHTML = ''; return; }
      const vals = [...pts, ...fc].map(p => p[1]), raw = Math.max(...vals) || 1, mag = 10 ** Math.floor(Math.log10(raw / 4)), st = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(s => s * mag).find(s => s * 4 >= raw * 1.05), max = st * 4;
      const pl = W < 520 ? 8 : 64, pr = 12, pt = 12, pb = 28;
      const x = i => pl + (W - pl - pr) * (N > 1 ? i / (N - 1) : .5), y = v => pt + (H - pt - pb) * (1 - v / max);
      const path = (arr, o) => arr.map((p, i) => (i ? 'L' : 'M') + x(i + o).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('');
      let g = '';
      for (let i = 0; i <= 4; i++) { const v = max * i / 4; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`; if (W >= 520) g += `<text x="${pl - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${esc(c.f(v))}</text>`; }
      const step = Math.ceil(N / (W < 520 ? 4 : 10));
      keys.forEach((k, i) => { if (i % step === 0 || i === N - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === N - 1 && N > 1 ? 'end' : i === 0 && W < 520 ? 'start' : 'middle'}" font-size="12" fill="var(--mute)">${esc(k)}</text>`; });
      g += `<path d="${path(pts, 0)}" fill="none" stroke="var(--sup)" stroke-width="2.5" stroke-linejoin="round"/>`;
      g += pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[1])}" r="3.5" fill="var(--sup)"><title>${esc(p[0])}: ${esc(c.f(p[1]))}</title></circle>`).join('');
      if (fc.length) g += `<path d="${path(fc, pts.length - 1)}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-dasharray="6 5"/>` + fc.slice(1).map((p, i) => `<circle cx="${x(pts.length + i)}" cy="${y(p[1])}" r="3.5" fill="var(--acc)"><title>Forecast ${esc(p[0])}: ${esc(c.f(p[1]))}</title></circle>`).join('');
      s.innerHTML = g;
    };
    if (!s._ro) { s._ro = new ResizeObserver(() => s._draw()); s._ro.observe(s); }
    s._draw();
  }

  function table() {
    const t = cfg.table, ql = q.toLowerCase();
    let rows = filtered();
    if (ql) rows = rows.filter(r => t.cols.some(c => String(r[c] ?? '').toLowerCase().includes(ql)));
    if (sortCol) rows = rows.slice().sort((a, b) => { const x = a[sortCol], y = b[sortCol]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, {numeric: true})) * sortDir; });
    const pages = Math.max(1, Math.ceil(rows.length / PER)); page = Math.min(page, pages - 1);
    const num = c => (t.num || []).includes(c), f = (c, v) => t.fmt && t.fmt[c] ? t.fmt[c](v) : v;
    $('thead').innerHTML = '<tr>' + t.cols.map(c => `<th class="${num(c) ? 'n' : ''}" aria-sort="${sortCol === c ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-c="${esc(c)}">${esc(c)} ${sortCol === c ? (sortDir > 0 ? '▲' : '▼') : ''}</button></th>`).join('') + '</tr>';
    $('tbody').innerHTML = rows.slice(page * PER, page * PER + PER).map(r => '<tr>' + t.cols.map(c => `<td class="${num(c) ? 'n' : ''}">${esc(r[c] == null ? '' : f(c, r[c]))}</td>`).join('') + '</tr>').join('') || `<tr><td colspan="${t.cols.length}" class="hint">No matching records.</td></tr>`;
    $('pinfo').textContent = rows.length ? `${(page * PER + 1).toLocaleString()}–${Math.min(rows.length, page * PER + PER).toLocaleString()} of ${rows.length.toLocaleString()} records` : '0 records';
    $('prev').disabled = page === 0; $('next').disabled = page >= pages - 1;
  }

  function render() {
    chips();
    const rows = filtered();
    $('kpis').innerHTML = cfg.kpis.map(k => `<div class="kpi"><span>${esc(k.l)}</span><b>${esc(rows.length ? k.f(rows) : '–')}</b></div>`).join('');
    cfg.charts.forEach((c, i) => { const el = $('c' + i); c.kind === 'line' ? lineChart(c, el) : barChart(c, el); });
    table();
  }

  // layout
  $('charts').innerHTML = cfg.charts.map((c, i) => `<section class="panel${c.wide ? ' wide' : ''}" id="c${i}"></section>`).join('');
  $('charts').addEventListener('click', e => { const b = e.target.closest('.bar'); if (b) setSel(b.dataset.by, b.dataset.k); });
  $('chips').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) setSel(b.dataset.k, ''); });
  $('thead').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; const c = b.dataset.c; if (sortCol === c) sortDir = -sortDir; else { sortCol = c; sortDir = (cfg.table.num || []).includes(c) ? -1 : 1; } table(); });
  $('q').addEventListener('input', e => { q = e.target.value; page = 0; table(); });
  $('prev').addEventListener('click', () => { page--; table(); });
  $('next').addEventListener('click', () => { page++; table(); });

  fetch(cfg.data).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
    all = d.rows.map(row => Object.fromEntries(d.cols.map((c, i) => [c, row[i]])));
    if (cfg.prep) all.forEach(cfg.prep);
    $('loading').remove(); $('app').hidden = false;
    buildFilters(); render();
  }).catch(() => { $('loading').textContent = 'The data could not be loaded. Please refresh the page.'; });
};
window.Dash.fmt = {
  money: v => '$' + (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(0)),
  num: v => Math.round(v).toLocaleString(),
  dec: (v, d = 2) => (+v).toFixed(d),
  pct: v => (v * 100).toFixed(1) + '%',
  sum: (rs, k) => rs.reduce((a, r) => a + (r[k] || 0), 0),
  avg: (rs, k) => { const v = rs.filter(r => r[k] != null); return v.length ? v.reduce((a, r) => a + r[k], 0) / v.length : 0; }
};
