/* viz.js: small cross-filtering chart kit for Lucy's dashboards (SVG + HTML, no libraries) */
window.V = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const S = {all: [], sel: {}, subs: [], metric: null};
  const ns = 'http://www.w3.org/2000/svg';

  // ---------- data & filters ----------
  const match = (r, skip) => Object.entries(S.sel).every(([k, set]) => k === skip || !set.size || set.has(String(r[k])));
  const rows = skip => S.all.filter(r => match(r, skip));
  const group = (rs, by) => { const m = new Map(); for (const r of rs) { const k = typeof by === 'function' ? by(r) : r[by]; if (k == null) continue; (m.get(k) || m.set(k, []).get(k)).push(r); } return m; };
  const sum = (rs, k) => rs.reduce((a, r) => a + (+r[k] || 0), 0);
  const avg = (rs, k) => { const v = rs.filter(r => r[k] != null); return v.length ? sum(v, k) / v.length : 0; };
  const getSet = f => S.sel[f] || (S.sel[f] = new Set());
  function toggle(f, v, multi) { const s = getSet(f); v = String(v); if (multi) { s.has(v) ? s.delete(v) : s.add(v); } else { const only = s.size === 1 && s.has(v); s.clear(); if (!only) s.add(v); } fire(); }
  function setOne(f, v) { const s = getSet(f); s.clear(); if (v) s.add(String(v)); fire(); }
  function clear(f) { if (f) getSet(f).clear(); else S.sel = {}; fire(); }
  const on = fn => S.subs.push(fn);
  const fire = () => S.subs.forEach(fn => fn());
  const state = f => S.sel[f] || new Set();
  const dimmed = (f, k) => state(f).size && !state(f).has(String(k));

  function load(url, prep) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
      S.all = d.rows.map(row => Object.fromEntries(d.cols.map((c, i) => [c, row[i]])));
      if (prep) S.all.forEach(prep);
      return S.all;
    });
  }

  // ---------- helpers ----------
  const fmt = {
    money: (v, d = 2) => '$' + (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(d) + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : (+v).toFixed(0)),
    k: v => Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : (+v).toFixed(0),
    num: v => Math.round(v).toLocaleString(),
    dec: (v, d = 2) => (+v).toFixed(d),
    pct: (v, d = 1) => (v * 100).toFixed(d) + '%'
  };
  // draw an SVG into a .fig container at its real pixel size; redraw on resize
  function svg(el, draw) {
    let s = el.querySelector(':scope > svg');
    if (!s) { s = document.createElementNS(ns, 'svg'); el.appendChild(s); s._ro = new ResizeObserver(() => s._draw && s._draw()); s._ro.observe(el); }
    s._draw = () => { const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return; s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.setAttribute('width', W); s.setAttribute('height', H); s.innerHTML = draw(W, H); };
    s._draw();
    return s;
  }
  // clicks on any [data-f][data-k] element inside a container toggle that filter
  function clickable(el, multi) {
    if (el._click) return; el._click = true;
    el.addEventListener('click', e => { const t = e.target.closest('[data-f]'); if (t && el.contains(t)) toggle(t.dataset.f, t.dataset.k, multi); });
    el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.f) { e.preventDefault(); toggle(e.target.dataset.f, e.target.dataset.k, multi); } });
  }
  const niceMax = (raw, ticks = 4) => { raw = raw || 1; const mag = 10 ** Math.floor(Math.log10(raw / ticks)); const st = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(s => s * mag).find(s => s * ticks >= raw * 1.02); return st * ticks; };
  const trunc = (s, n) => (s = String(s)).length > n ? s.slice(0, n - 1) + '…' : s;
  const tip = t => `<title>${esc(t)}</title>`;

  // ---------- charts ----------
  // horizontal bars (HTML) - items [{k, v}]
  function hbars(el, items, o) {
    const max = o.max || Math.max(...items.map(i => i.v), 0) || 1;
    el.classList.add('hb'); clickable(el);
    el.innerHTML = items.map(i => `<div class="hb-row${o.f && dimmed(o.f, i.k) ? ' dim' : ''}" ${o.f ? `data-f="${esc(o.f)}" data-k="${esc(i.k)}" tabindex="0" role="button"` : ''} title="${esc(i.k)}: ${esc(o.fmt(i.v))}">
      <span class="hb-k">${esc(i.k)}</span><span class="hb-t"><i style="width:${Math.max(0, i.v / max * 100).toFixed(2)}%;background:${i.c || o.color}">${o.inside ? `<b>${esc(o.fmt(i.v))}</b>` : ''}</i>${o.inside ? '' : `<em>${esc(o.fmt(i.v))}</em>`}</span></div>`).join('') || '<p class="empty">No data</p>';
  }
  // vertical columns (SVG) - items [{k, v}]
  function cols(el, items, o) {
    clickable(el);
    svg(el, (W, H) => {
      const small = W < 420, pl = o.axis === false ? 6 : (small ? 30 : 44), pr = 6, pt = 22, pb = 56;
      const max = o.max || niceMax(Math.max(...items.map(i => i.v), 0));
      const n = items.length || 1, bw = (W - pl - pr) / n, gap = Math.min(bw * 0.28, 26);
      const y = v => pt + (H - pt - pb) * (1 - v / max);
      let g = '';
      if (o.axis !== false) for (let t = 0; t <= 2; t++) { const v = max * t / 2; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${o.grid || '#0001'}"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${esc(o.tick ? o.tick(v) : fmt.k(v))}</text>`; }
      items.forEach((it, i) => {
        const x = pl + i * bw + gap / 2, w = bw - gap, top = y(Math.max(it.v, 0)), dim = o.f && dimmed(o.f, it.k);
        g += `<g ${o.f ? `data-f="${esc(o.f)}" data-k="${esc(it.k)}" tabindex="0" role="button" class="hit"` : ''} opacity="${dim ? .3 : 1}">${tip(it.k + ': ' + o.fmt(it.v))}<rect x="${x}" y="${pt}" width="${w}" height="${H - pt - pb}" fill="transparent"/><rect x="${x}" y="${top}" width="${w}" height="${Math.max(0, H - pb - top)}" fill="${it.c || o.color}"/>`;
        g += `<text x="${x + w / 2}" y="${top - 6}" text-anchor="middle" class="dl">${esc(o.fmt(it.v))}</text>`;
        const per = Math.max(4, Math.floor((w + gap * .8) / 6.2)), words = String(it.k).split(' '), parts = [''];
        for (const wd of words) { const cur = parts[parts.length - 1]; if (!cur || (cur + ' ' + wd).length <= per) parts[parts.length - 1] = cur ? cur + ' ' + wd : wd; else if (parts.length < 3) parts.push(wd); else parts[2] += ' ' + wd; }
        parts.forEach((p, j) => parts[j] = trunc(p, per + 1));
        parts.forEach((p, j) => g += `<text x="${x + w / 2}" y="${H - pb + 16 + j * 14}" text-anchor="middle" class="xl">${esc(p)}</text>`);
        g += '</g>';
      });
      return g;
    });
  }
  // donut / pie (SVG) - items [{k, v, c}]
  function donut(el, items, o) {
    clickable(el);
    svg(el, (W, H) => {
      const tot = items.reduce((a, i) => a + i.v, 0) || 1, legH = o.legend ? 26 : 0;
      const cx = W / 2, cy = (H - legH) / 2, R = Math.max(20, Math.min(W / 2 - (o.labels ? 78 : 12), (H - legH) / 2 - (o.labels ? 24 : 10))), r = o.pie ? 0 : R * (o.hole || .62);
      let a0 = -Math.PI / 2, g = '';
      const pt = (a, rad) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
      items.forEach(it => {
        const a1 = a0 + it.v / tot * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0, dim = o.f && dimmed(o.f, it.k);
        const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1 - 1e-6, R), [x2, y2] = pt(a1 - 1e-6, r), [x3, y3] = pt(a0, r);
        const d = r ? `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${r},${r} 0 ${large} 0 ${x3},${y3}Z` : `M${cx},${cy}L${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}Z`;
        g += `<path d="${d}" fill="${it.c}" stroke="${o.stroke || '#fff'}" stroke-width="2" opacity="${dim ? .3 : 1}" ${o.f ? `data-f="${esc(o.f)}" data-k="${esc(it.k)}" tabindex="0" role="button" class="hit"` : ''}>${tip(it.k + ': ' + o.fmt(it.v, tot))}</path>`;
        if (o.labels && it.v / tot > (o.minLabel ?? 0.03)) {
          const m = (a0 + a1) / 2, [lx, ly] = pt(m, R + 14), right = Math.cos(m) >= 0;
          g += `<text x="${lx + (right ? 4 : -4)}" y="${ly}" text-anchor="${right ? 'start' : 'end'}" class="dl">${o.labels === 'both' ? `<tspan x="${lx + (right ? 4 : -4)}" dy="-4">${esc(it.k)}</tspan><tspan x="${lx + (right ? 4 : -4)}" dy="14">${esc(o.fmt(it.v, tot))}</tspan>` : esc(o.fmt(it.v, tot))}</text>`;
        }
        a0 = a1;
      });
      if (legH) { const widths = items.map(it => 24 + String(it.k).length * 7), total = widths.reduce((a, b) => a + b, 0); let lx = (W - total) / 2;
        items.forEach((it, i) => { g += `<g data-f="${esc(o.f)}" data-k="${esc(it.k)}" class="hit" opacity="${o.f && dimmed(o.f, it.k) ? .4 : 1}"><circle cx="${lx + 6}" cy="${H - 10}" r="6" fill="${it.c}"/><text x="${lx + 16}" y="${H - 6}" class="lg">${esc(it.k)}</text></g>`; lx += widths[i]; }); }
      return g;
    });
  }
  // line (SVG) - pts [{k, v}], optional forecast [{k, v, lo, hi}]
  function line(el, pts, o) {
    svg(el, (W, H) => {
      const small = W < 420, pl = small ? 56 : 62, pr = small ? 22 : 34, pt = 26, pb = 30;
      const all = [...pts, ...(o.fc || [])], keys = all.map(p => p.k), N = keys.length || 1;
      const max = niceMax(Math.max(...all.map(p => p.hi ?? p.v), ...(o.second ? o.second.pts.map(p => p.v || 0) : []), 0) * (o.noLabels ? 1.02 : 1.12));
      const ip = 16, x = i => pl + ip + (W - pl - pr - ip * 2) * (N > 1 ? i / (N - 1) : .5), y = v => pt + (H - pt - pb) * (1 - v / max);
      let g = '';
      for (let t = 0; t <= 4; t++) { const v = max * t / 4; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${o.grid || '#0001'}"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${esc(o.tick(v))}</text>`; }
      keys.forEach((k, i) => { const every = o.every || (small && N > 6 ? 2 : 1); if (i % every === 0) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="xl">${esc(o.xfmt ? o.xfmt(k) : k)}</text>`; });
      if (o.fc && o.fc.length) {
        const f = [pts[pts.length - 1], ...o.fc], off = pts.length - 1;
        g += `<path d="${f.map((p, i) => (i ? 'L' : 'M') + x(off + i) + ',' + y(p.hi ?? p.v)).join('')}${f.slice().reverse().map((p, i) => 'L' + x(off + f.length - 1 - i) + ',' + y(p.lo ?? p.v)).join('')}Z" fill="${o.band}" />`;
        g += `<path d="${f.map((p, i) => (i ? 'L' : 'M') + x(off + i) + ',' + y(p.v)).join('')}" fill="none" stroke="${o.fcColor}" stroke-width="2.5"/>`;
        o.fc.forEach((p, i) => g += `<circle cx="${x(off + 1 + i)}" cy="${y(p.v)}" r="3.5" fill="${o.fcColor}">${tip('Forecast ' + p.k + ': ' + o.fmt(p.v))}</circle>${small ? '' : `<text x="${x(off + 1 + i)}" y="${y(p.v) - 9}" text-anchor="middle" class="dl">${esc(o.fmt(p.v))}</text>`}`);
      }
      const series = [{pts, color: o.color, width: o.width || 2.5, dash: '', name: o.name}].concat(o.second ? [{pts: o.second.pts, color: o.second.color, width: o.second.width || 2.5, dash: o.second.dash || '', name: o.second.name}] : []);
      series.forEach((sr, si) => {
        const d = sr.pts.map((p, i) => p.v == null ? null : [x(i), y(p.v)]).reduce((acc, q, i, arr) => q ? acc + (i && arr[i - 1] ? 'L' : 'M') + q[0] + ',' + q[1] : acc, '');
        g += `<path d="${d}" fill="none" stroke="${sr.color}" stroke-width="${sr.width}" stroke-dasharray="${sr.dash}" stroke-linejoin="round"/>`;
        if (o.dot !== 0) sr.pts.forEach((p, i) => { if (p.v == null) return; g += `<circle cx="${x(i)}" cy="${y(p.v)}" r="${o.dot || 3.5}" fill="${si ? sr.color : (o.dotColor || sr.color)}">${tip((sr.name ? sr.name + ', ' : '') + p.k + ': ' + o.fmt(p.v))}</circle>`; if (!o.noLabels && !(small && i % 2) && !si) g += `<text x="${x(i)}" y="${y(p.v) - 9}" text-anchor="middle" class="dl">${esc(o.fmt(p.v))}</text>`; });
      });
      if (o.hover) { // invisible hover columns with a tooltip for every x
        const bw = (W - pl - pr - 32) / Math.max(1, N - 1);
        keys.forEach((k, i) => g += `<rect x="${x(i) - bw / 2}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="transparent">${tip(o.hover(i))}</rect>`);
      }
      return g;
    });
  }
  // stacked columns (SVG) - cats [{k, parts:[{s, v, c}]}]
  function stacked(el, cats, o) {
    clickable(el);
    svg(el, (W, H) => {
      const pl = 40, pr = 6, pt = 10, pb = 30, max = niceMax(Math.max(...cats.map(c => c.parts.reduce((a, p) => a + p.v, 0)), 0), 2);
      const n = cats.length || 1, bw = (W - pl - pr) / n, gap = bw * .35, y = v => pt + (H - pt - pb) * (1 - v / max);
      let g = '';
      for (let t = 0; t <= 2; t++) { const v = max * t / 2; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="#0001"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${fmt.k(v)}</text>`; }
      cats.forEach((c, i) => {
        let acc = 0; const x = pl + i * bw + gap / 2, w = bw - gap, dim = o.f && dimmed(o.f, c.k);
        g += `<g data-f="${esc(o.f)}" data-k="${esc(c.k)}" class="hit" tabindex="0" role="button" opacity="${dim ? .3 : 1}">`;
        c.parts.forEach(p => { g += `<rect x="${x}" y="${y(acc + p.v)}" width="${w}" height="${Math.max(0, y(acc) - y(acc + p.v))}" fill="${p.c}">${tip(c.k + ', ' + p.s + ': ' + fmt.num(p.v))}</rect>`; acc += p.v; });
        g += `<text x="${x + w / 2}" y="${H - pb + 16}" text-anchor="middle" class="xl">${esc(c.k)}</text></g>`;
      });
      return g;
    });
  }
  // packed bubbles for up to ~5 items (SVG)
  function bubbles(el, items, o) {
    clickable(el);
    svg(el, (W, H) => {
      const s = items.slice().sort((a, b) => b.v - a.v), tot = s.reduce((a, i) => a + i.v, 0) || 1;
      const scale = Math.min(W, H) * 0.36, rads = s.map(i => Math.max(14, Math.sqrt(i.v / tot) * scale));
      const pos = [];
      rads.forEach((r, i) => {
        if (i === 0) pos.push([W / 2 - r * .45, H / 2 - r * .3]);
        else if (i === 1) pos.push([pos[0][0] + rads[0] + r + 2, pos[0][1]]);
        else { // tangent to first two, below
          const [x0, y0] = pos[0], [x1, y1] = pos[1], a = rads[0] + r + 2, b = rads[1] + r + 2, d = Math.hypot(x1 - x0, y1 - y0);
          const l = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - l * l));
          pos.push([x0 + l * (x1 - x0) / d - h * (y1 - y0) / d * -1, y0 + l * (y1 - y0) / d + h * (x1 - x0) / d]);
        }
      });
      // centre the group
      const minX = Math.min(...pos.map((p, i) => p[0] - rads[i])), maxX = Math.max(...pos.map((p, i) => p[0] + rads[i])), minY = Math.min(...pos.map((p, i) => p[1] - rads[i])), maxY = Math.max(...pos.map((p, i) => p[1] + rads[i]));
      const dx = (W - (maxX - minX)) / 2 - minX, dy = (H - (maxY - minY)) / 2 - minY;
      return s.map((it, i) => `<g data-f="${esc(o.f)}" data-k="${esc(it.k)}" class="hit" tabindex="0" role="button" opacity="${dimmed(o.f, it.k) ? .3 : 1}">${tip(it.k + ': ' + fmt.num(it.v))}<circle cx="${pos[i][0] + dx}" cy="${pos[i][1] + dy}" r="${rads[i]}" fill="${it.c}"/><text x="${pos[i][0] + dx}" y="${pos[i][1] + dy - 3}" text-anchor="middle" class="bl" fill="${it.t}">${esc(it.k)}</text><text x="${pos[i][0] + dx}" y="${pos[i][1] + dy + 14}" text-anchor="middle" class="bl" fill="${it.t}">${esc(fmt.num(it.v))}</text></g>`).join('');
    });
  }

  // ---------- data table: sort, search, page ----------
  function table(el, cfg) {
    const PER = 15; let sortCol = null, dir = 1, page = 0, q = '';
    el.innerHTML = `<div class="tb-bar"><h2>All records</h2><input type="search" placeholder="Search records" aria-label="Search records"></div><div class="tb-scroll"><table><thead></thead><tbody></tbody></table></div><div class="tb-pager"><span></span><button type="button">Previous</button><button type="button">Next</button></div>`;
    const [inp] = el.getElementsByTagName('input'), thead = el.querySelector('thead'), tbody = el.querySelector('tbody'), info = el.querySelector('.tb-pager span'), [prev, next] = el.querySelectorAll('.tb-pager button');
    const num = c => (cfg.num || []).includes(c), f = (c, v) => v == null ? '' : cfg.fmt && cfg.fmt[c] ? cfg.fmt[c](v) : v;
    function draw() {
      let rs = rows(); const ql = q.toLowerCase();
      if (ql) rs = rs.filter(r => cfg.cols.some(c => String(r[c] ?? '').toLowerCase().includes(ql)));
      if (sortCol) rs = rs.slice().sort((a, b) => { const x = a[sortCol], y = b[sortCol]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, {numeric: true})) * dir; });
      const pages = Math.max(1, Math.ceil(rs.length / PER)); page = Math.min(page, pages - 1);
      thead.innerHTML = '<tr>' + cfg.cols.map(c => `<th class="${num(c) ? 'n' : ''}" aria-sort="${sortCol === c ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-c="${esc(c)}">${esc(cfg.labels?.[c] || c)} ${sortCol === c ? (dir > 0 ? '▲' : '▼') : ''}</button></th>`).join('') + '</tr>';
      tbody.innerHTML = rs.slice(page * PER, page * PER + PER).map(r => '<tr>' + cfg.cols.map(c => `<td class="${num(c) ? 'n' : ''}">${esc(f(c, r[c]))}</td>`).join('') + '</tr>').join('') || `<tr><td colspan="${cfg.cols.length}">No matching records</td></tr>`;
      info.textContent = rs.length ? `${page * PER + 1}–${Math.min(rs.length, page * PER + PER)} of ${rs.length.toLocaleString()}` : '0 records';
      prev.disabled = page === 0; next.disabled = page >= pages - 1;
    }
    thead.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; const c = b.dataset.c; if (sortCol === c) dir = -dir; else { sortCol = c; dir = num(c) ? -1 : 1; } draw(); });
    inp.addEventListener('input', () => { q = inp.value; page = 0; draw(); });
    prev.addEventListener('click', () => { page--; draw(); }); next.addEventListener('click', () => { page++; draw(); });
    on(() => { page = 0; draw(); }); draw();
  }

  // dropdown filter bound to a field
  function dropdown(sel, field, order) {
    const vals = [...new Set(S.all.map(r => r[field]).filter(v => v != null).map(String))];
    vals.sort(order ? (a, b) => order.indexOf(a) - order.indexOf(b) : (a, b) => a.localeCompare(b, undefined, {numeric: true}));
    sel.innerHTML = '<option value="">All</option>' + vals.map(v => `<option>${esc(v)}</option>`).join('');
    sel.addEventListener('change', () => setOne(field, sel.value));
    on(() => { const s = state(field); sel.value = s.size === 1 ? [...s][0] : ''; });
  }

  return {S, esc, fmt, rows, group, sum, avg, toggle, setOne, clear, on, fire, state, dimmed, load, hbars, cols, donut, line, stacked, bubbles, table, dropdown, niceMax};
})();
