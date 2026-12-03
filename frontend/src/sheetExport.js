// The month's two sheets as files, same layout as the desk's Monthly Sheet:
//   Paise Bharna (what each member pays) and the month-end Statement.
// Image = drawn on a canvas (no library); Excel = .xlsx made on the server (nova_core.excel).

import { call } from './api.js';

const MR_MONTHS = ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'];
const EN_MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const mrDigits = (s) => String(s).replace(/\d/g, (d) => '०१२३४५६७८९'[d]);
const num = (v) => Math.round(v || 0).toLocaleString('en-IN');
const parse = (d) => new Date(String(d).slice(0, 10) + 'T00:00:00');

export function demandSpec(d) {
  const m = parse(d.month);
  const due = parse(d.due_date);
  const rows = d.rows.map((r) => [r.no, r.member_name, r.loan, r.interest, r.saving, '', r.saving + r.interest]);
  const sum = (i) => rows.reduce((a, r) => a + (+r[i] || 0), 0);
  return {
    file: `paise-bharna-${d.month.slice(0, 7)}`,
    title: `${MR_MONTHS[m.getMonth()]} ${mrDigits(m.getFullYear())} – या महिन्याचे पैसे भरणा`,
    meta: [`Interest ${d.interest_rate}%`, `Monthly ₹${num(d.monthly_saving)}`,
      `शेवटची तारीख ${mrDigits(`${String(due.getDate()).padStart(2, '0')}/${String(due.getMonth() + 1).padStart(2, '0')}/${due.getFullYear()}`)}`],
    cols: [['NO', 'c', 50], ['NAME', 'l', 230], ['BALANCE LOAN', 'r', 140, '#2563eb'], ['INTEREST', 'r', 110],
      ['MONTHLY', 'r', 110], ['EMI', 'r', 100, null, '#fef9c3'], ['TOTAL TO PAY', 'r', 140]],
    rows,
    total: ['', 'TOTAL', sum(2), sum(3), sum(4), '', sum(6)],
    note: 'EMI खाना भरा, TOTAL मध्ये EMI जोडा. उशीर झाल्यास दंड लागेल.',
  };
}

export function statementSpec(d) {
  const m = parse(d.month);
  // only approved payments count; a sent-but-not-approved one shows as not paid yet
  const rows = d.rows.map((r) => {
    const ok = r.state === 'paid';
    return [r.no, r.member_name, ok ? r.saving : 0, r.loan, ok ? r.interest : 0, ok ? r.emi : 0, ok ? r.fine : 0, ok ? r.total : 0, r.balance];
  });
  const sum = (i) => rows.reduce((a, r) => a + (+r[i] || 0), 0);
  const unpaid = d.rows.filter((r) => r.state !== 'paid').map((r) => r.member_name);
  return {
    file: `statement-${d.month.slice(0, 7)}`,
    title: 'FINANCIAL STATEMENT / REPORT',
    subtitle: `MONTH: ${EN_MONTHS[m.getMonth()]} ${m.getFullYear()}`,
    cols: [['NO', 'c', 50], ['NAME', 'l', 220], ['SHARES', 'r', 100], ['LOAN', 'r', 110], ['INTEREST', 'r', 100],
      ['EMI', 'r', 100], ['PENALTY', 'r', 100], ['TOTAL RE', 'r', 110], ['BALANCE LOAN', 'r', 130]],
    rows,
    total: ['', 'TOTAL', sum(2), sum(3), sum(4), sum(5), sum(6), sum(7), sum(8)],
    note: unpaid.length ? `बाकी: ${unpaid.join(', ')}` : 'सर्वांनी पैसे भरले ✔',
  };
}

// Loan report: who got a loan, on which date, how much, what came back, what is left.
//   page 1 = the month (running loans + the ones given or closed in it), page 2 = the gat year
export function loanSpecs(r) {
  const dmy = (d) => { const x = parse(d); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
  const my = (d) => { const x = parse(d); const n = EN_MONTHS[x.getMonth()]; return `${n[0]}${n.slice(1, 3).toLowerCase()} ${x.getFullYear()}`; };
  const m = parse(r.month);
  const ym = (d) => String(d).slice(0, 7);
  const isNew = (l) => ym(l.disbursed_on) === ym(r.month);
  const sumOf = (rows, i) => rows.reduce((a, x) => a + (+x[i] || 0), 0);

  const inMonth = r.loans.filter((l) => l.balance > 0 || isNew(l) || ym(l.closed_in || '') === ym(r.month));
  const mRows = inMonth.map((l, i) => [i + 1, isNew(l) ? `${l.member_name} (NEW)` : l.member_name, dmy(l.disbursed_on), l.amount,
    l.emi_month, l.interest_month, l.repaid, l.balance, l.balance > 0 ? (l.due_date ? dmy(l.due_date) : '—') : 'CLOSED']);
  const given = inMonth.filter(isNew);
  const month = {
    file: `loan-report-${ym(r.month)}`,
    sheet: 'Loan Month',
    title: 'LOAN REPORT',
    subtitle: `MONTH: ${EN_MONTHS[m.getMonth()]} ${m.getFullYear()}`,
    cols: [['NO', 'c', 50], ['NAME', 'l', 220], ['LOAN DATE', 'c', 120], ['LOAN', 'r', 110], ['EMI THIS MONTH', 'r', 160],
      ['INTEREST THIS MONTH', 'r', 200], ['TOTAL REPAID', 'r', 120], ['BALANCE LOAN', 'r', 130, '#2563eb'], ['CLOSE BY', 'c', 120]],
    rows: mRows,
    total: ['', 'TOTAL', '', sumOf(mRows, 3), sumOf(mRows, 4), sumOf(mRows, 5), sumOf(mRows, 6), sumOf(mRows, 7), ''],
    note: given.length
      ? `या महिन्यात दिलेले कर्ज: ${given.map((l) => `${l.member_name} ₹${num(l.amount)} (${dmy(l.disbursed_on)})`).join(', ')} · व्याज पुढच्या महिन्यापासून`
      : 'या महिन्यात नवीन कर्ज दिले नाही',
  };

  const yStart = ym(r.start);
  const inYear = r.loans.filter((l) => ym(l.disbursed_on) >= yStart || l.amount - l.before_year > 0);
  const yRows = inYear.map((l, i) => [i + 1, l.member_name, dmy(l.disbursed_on), l.amount, l.emi_year, l.interest_year, l.balance,
    l.balance > 0 ? 'RUNNING' : `CLOSED ${my(l.closed_in)}`]);
  const newInYear = inYear.filter((l) => ym(l.disbursed_on) >= yStart);
  const range = `${my(r.start)} – ${my(r.end)}`;
  const year = {
    file: `loan-report-year-${yStart}`,
    sheet: 'Loan Year',
    title: 'YEARLY LOAN REPORT',
    subtitle: `YEAR: ${range.toUpperCase()} (UP TO ${EN_MONTHS[m.getMonth()]} ${m.getFullYear()})`,
    cols: [['NO', 'c', 50], ['NAME', 'l', 220], ['LOAN DATE', 'c', 120], ['LOAN', 'r', 110], ['EMI IN YEAR', 'r', 120],
      ['INTEREST IN YEAR', 'r', 140], ['BALANCE LOAN', 'r', 130, '#2563eb'], ['STATUS', 'c', 150]],
    rows: yRows,
    total: ['', 'TOTAL', '', sumOf(yRows, 3), sumOf(yRows, 4), sumOf(yRows, 5), sumOf(yRows, 6), ''],
    note: `या वर्षात दिलेले कर्ज: ${newInYear.length} · ₹${num(newInYear.reduce((a, l) => a + l.amount, 0))}`
      + ` · व्याज मिळाले ₹${num(sumOf(yRows, 5))} · बंद झालेले कर्ज: ${inYear.filter((l) => l.balance <= 0).length}`,
  };
  return [month, year];
}

// the whole gat year: a summary per member, then every month's statement on its own tab
export function yearSpecs(y) {
  const label = (d) => { const x = parse(d); const n = EN_MONTHS[x.getMonth()]; return `${n[0]}${n.slice(1, 3).toLowerCase()} ${x.getFullYear()}`; };
  const months = y.sheets.map((d) => ({ ...statementSpec(d), sheet: label(d.month) }));
  const byMember = new Map();
  y.sheets.forEach((d) => d.rows.forEach((r) => {
    const ok = r.state === 'paid';
    const m = byMember.get(r.member) || { name: r.member_name, shares: 0, interest: 0, emi: 0, fine: 0, total: 0, months: 0, balance: 0 };
    if (ok) { m.shares += r.saving; m.interest += r.interest; m.emi += r.emi; m.fine += r.fine; m.total += r.total; m.months += 1; }
    m.balance = r.balance; // loan left after the last month in the list
    byMember.set(r.member, m);
  }));
  const rows = [...byMember.values()].map((m, i) => [i + 1, m.name, m.months, m.shares, m.interest, m.emi, m.fine, m.total, m.balance]);
  const sum = (i) => rows.reduce((a, r) => a + (+r[i] || 0), 0);
  const range = `${label(y.start)} – ${label(y.end)}`;
  const summary = {
    file: `gat-year-${String(y.start).slice(0, 7)}`,
    sheet: 'Year Total',
    title: 'YEARLY STATEMENT / TOTAL',
    subtitle: `YEAR: ${range.toUpperCase()}`,
    cols: [['NO', 'c', 50], ['NAME', 'l', 220], ['MONTHS PAID', 'r', 110], ['SHARES', 'r', 110], ['INTEREST', 'r', 110],
      ['EMI', 'r', 100], ['PENALTY', 'r', 100], ['TOTAL PAID', 'r', 120], ['BALANCE LOAN', 'r', 130, '#2563eb']],
    rows,
    total: ['', 'TOTAL', '', sum(3), sum(4), sum(5), sum(6), sum(7), sum(8)],
    note: `${y.sheets.length} महिने · ${range} · फक्त मंजूर झालेले पैसे`,
  };
  if (!y.summary) return [summary, ...months];
  return [summary, ...fullYearSpecs(y, range), ...months];
}

// The rest of the year's full account, so one year PDF holds everything even with no backup:
// the Total Summary card, the month-wise money flow, every loan with its date, every expense, exits.
function fullYearSpecs(y, range) {
  const ym = (d) => String(d || '').slice(0, 7);
  const dmy = (d) => { const x = parse(d); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
  const mon = (d) => { const x = parse(d); const n = EN_MONTHS[x.getMonth()]; return `${n[0]}${n.slice(1, 3).toLowerCase()} ${x.getFullYear()}`; };
  const sumOf = (rows, i) => rows.reduce((a, r) => a + (+r[i] || 0), 0);
  const card = { ...summarySpec(y.summary), sheet: 'Year Summary' };

  const flow = y.sheets.map((d, i) => {
    const paid = d.rows.filter((r) => r.state === 'paid');
    const add = (k) => paid.reduce((a, r) => a + (r[k] || 0), 0);
    const given = y.loans.loans.filter((l) => ym(l.disbursed_on) === ym(d.month)).reduce((a, l) => a + l.amount, 0);
    const spent = y.expenses.filter((e) => ym(e.date) === ym(d.month)).reduce((a, e) => a + e.amount, 0);
    const t = y.month_totals[i];
    return [mon(d.month), add('saving'), add('interest'), add('fine'), add('emi'), given, spent, t.loan, t.cash];
  });
  const monthWise = {
    file: `month-wise-${ym(y.start)}`,
    sheet: 'Month-wise',
    title: 'MONTH-WISE HISAAB',
    subtitle: `YEAR: ${range.toUpperCase()}`,
    cols: [['MONTH', 'l', 120], ['SHARES', 'r', 110], ['INTEREST', 'r', 110], ['PENALTY', 'r', 100], ['EMI BACK', 'r', 110],
      ['LOAN GIVEN', 'r', 120, '#b45309'], ['EXPENSES', 'r', 110, '#a3124a'], ['LOAN OUT (END)', 'r', 140, '#2563eb'], ['CASH (END)', 'r', 130, '#15803d']],
    rows: flow,
    total: ['TOTAL', sumOf(flow, 1), sumOf(flow, 2), sumOf(flow, 3), sumOf(flow, 4), sumOf(flow, 5), sumOf(flow, 6), '', ''],
    note: 'आले: SHARES + INTEREST + PENALTY + EMI BACK · गेले: LOAN GIVEN + EXPENSES · LOAN OUT आणि CASH महिन्याच्या शेवटी',
  };

  const loans = loanSpecs(y.loans)[1];

  // a long expense note goes on several lines, so nothing is cut off
  const expRows = [];
  y.expenses.forEach((e, i) => {
    const words = String(e.description || '').split(/\s+/);
    const lines = [''];
    words.forEach((w) => { if ((lines[lines.length - 1] + ' ' + w).length > 80) lines.push(w); else lines[lines.length - 1] = `${lines[lines.length - 1]} ${w}`.trim(); });
    lines.forEach((t, k) => expRows.push(k ? ['', '', t, ''] : [i + 1, dmy(e.date), t, e.amount]));
  });
  const expenses = {
    file: `expenses-${ym(y.start)}`,
    sheet: 'Expenses',
    title: 'GROUP EXPENSES',
    subtitle: `YEAR: ${range.toUpperCase()}`,
    cols: [['NO', 'c', 50], ['DATE', 'c', 120], ['DETAILS', 'l', 640], ['AMOUNT', 'r', 120, '#a3124a']],
    rows: expRows.length ? expRows : [['', '', 'No expense this year', '']],
    total: ['', '', 'TOTAL', sumOf(expRows, 3)],
    note: `${y.expenses.length} खर्च · ${range}`,
  };

  const out = [card, monthWise, loans, expenses];
  if (y.exits.length) {
    const xr = y.exits.map((x, i) => [i + 1, x.member_name, dmy(x.exit_date), x.total_savings, x.earnings_share, x.loan_outstanding, x.payable]);
    out.push({
      file: `member-exit-${ym(y.start)}`,
      sheet: 'Member Exit',
      title: 'MEMBER EXIT',
      subtitle: `YEAR: ${range.toUpperCase()}`,
      cols: [['NO', 'c', 50], ['NAME', 'l', 220], ['EXIT DATE', 'c', 120], ['SAVINGS', 'r', 110], ['EARNINGS SHARE', 'r', 140],
        ['LOAN LEFT', 'r', 110], ['PAID OUT', 'r', 120]],
      rows: xr,
      total: ['', 'TOTAL', '', sumOf(xr, 3), sumOf(xr, 4), sumOf(xr, 5), sumOf(xr, 6)],
      note: 'गट सोडलेले सभासद',
    });
  }
  return out;
}

// month-end "Total Summary" card: what came in = where the money is
export function summarySpec(t) {
  const m = parse(t.month);
  const left = t.shares + t.interest + t.fine;
  const right = t.loan + t.cash + t.expense + t.exits;
  const rows = [['TOTAL SHARES', t.shares, 'LOAN', t.loan], ['INTEREST', t.interest, 'CASH IN HAND', t.cash],
    ['PENALTY', t.fine, 'EXPENSES', t.expense]];
  if (t.exits) rows.push(['', '', 'MEMBER EXIT', t.exits]);
  return {
    card: true,
    file: `total-summary-${String(t.month).slice(0, 7)}`,
    sheet: 'Total Summary',
    title: 'TOTAL SUMMARY',
    subtitle: `MONTH OF ${EN_MONTHS[m.getMonth()]} ${m.getFullYear()}`,
    cols: [['IN', 'l', 190], ['AMOUNT', 'r', 150], ['WHERE IT IS', 'l', 190], ['AMOUNT', 'r', 150]],
    rows,
    total: ['TOTAL', left, 'TOTAL', right],
    note: left === right ? 'Both totals match ✔' : `Difference ${num(left - right)}`,
  };
}

function drawCard(spec) {
  const S = 2, W = 760, pad = 40, rowH = 84, cw = (W - pad * 2) / 4;
  const top = 190, H = top + rowH * (spec.rows.length + 1) + 50;
  const cv = document.createElement('canvas');
  cv.width = W * S;
  cv.height = H * S;
  const c = cv.getContext('2d');
  c.scale(S, S);
  const font = (s) => `800 ${s}px Inter, Arial, sans-serif`;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#1f6b3a';
  c.lineWidth = 5;
  c.beginPath(); c.roundRect(12, 12, W - 24, H - 24, 14); c.stroke();
  c.textAlign = 'center';
  c.fillStyle = '#0b2545'; c.font = font(46); c.fillText(spec.title, W / 2, 92);
  c.fillStyle = '#1e3a8a'; c.font = font(22); c.fillText(spec.subtitle, W / 2, 132);
  c.fillStyle = '#e2e8f0'; c.fillRect(pad, 156, W - pad * 2, 3);
  const label = ['#0b3356', '#1f6b3a', '#a3124a', '#ffffff'];
  const light = ['#e2e8f0', '#d1fae5', '#fbcfe8', '#e2e8f0'];
  const cell = (x, y, w, bg, text, color, align) => {
    c.fillStyle = bg; c.fillRect(x, y, w, rowH);
    c.strokeStyle = '#0b2545'; c.lineWidth = 2; c.strokeRect(x, y, w, rowH);
    if (text === '' || text == null) return;
    c.fillStyle = color; c.font = font(24);
    const lines = typeof text === 'number' ? [num(text)] : String(text).split(' ').length > 1 && String(text).length > 10 ? String(text).split(/ (.+)/).filter(Boolean) : [String(text)];
    c.textAlign = align;
    const tx = align === 'right' ? x + w - 18 : align === 'center' ? x + w / 2 : x + 18;
    lines.forEach((l, i) => c.fillText(l, tx, y + rowH / 2 + 9 + (i - (lines.length - 1) / 2) * 28));
  };
  let y = top;
  spec.rows.forEach((r, i) => {
    const lbg = label[i] || '#ffffff', vbg = i === 0 ? '#e2e8f0' : light[i] || '#ffffff';
    cell(pad, y, cw, r[0] ? lbg : '#ffffff', r[0], '#ffffff', 'left');
    cell(pad + cw, y, cw, r[0] ? '#e2e8f0' : '#ffffff', r[1], '#000000', 'right');
    cell(pad + cw * 2, y, cw, vbg, r[2], '#0b3356', 'left');
    cell(pad + cw * 3, y, cw, vbg, r[3], '#000000', 'right');
    y += rowH;
  });
  cell(pad, y, cw * 2, '#e6b00a', spec.total[1], '#000000', 'center');
  cell(pad + cw * 2, y, cw * 2, '#e6b00a', spec.total[3], '#000000', 'center');
  return cv;
}

export function drawSheet(spec) {
  if (spec.card) return drawCard(spec);
  const S = 2; // sharp on phones
  const pad = 28, rowH = 34, headH = 40;
  const width = spec.cols.reduce((a, c) => a + c[2], 0) + pad * 2;
  const top = pad + 40 + (spec.subtitle ? 26 : 0) + (spec.meta ? 30 : 0) + 10;
  const height = top + headH + rowH * (spec.rows.length + 1) + 50;
  const cv = document.createElement('canvas');
  cv.width = width * S;
  cv.height = height * S;
  const c = cv.getContext('2d');
  c.scale(S, S);
  const font = (w, s) => `${w} ${s}px "Noto Sans Devanagari", Inter, Arial, sans-serif`;

  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#14532d';
  c.font = font(800, 24);
  c.textAlign = 'center';
  c.fillText(spec.title, width / 2, pad + 24);
  let y = pad + 40;
  if (spec.subtitle) {
    c.fillStyle = '#16a34a';
    c.font = font(700, 16);
    c.fillText(spec.subtitle, width / 2, y + 12);
    y += 26;
  }
  if (spec.meta) {
    c.fillStyle = '#b45309';
    c.font = font(700, 14);
    c.fillText(spec.meta.join('     ·     '), width / 2, y + 14);
  }
  y = top;

  const xs = [];
  let x = pad;
  spec.cols.forEach((col) => { xs.push(x); x += col[2]; });
  const text = (v, i, yy, bold, color) => {
    const [, align, w] = spec.cols[i];
    c.fillStyle = color || '#0f172a';
    c.font = font(bold ? 700 : 500, 14);
    c.textAlign = align === 'r' ? 'right' : align === 'c' ? 'center' : 'left';
    const tx = align === 'r' ? xs[i] + w - 10 : align === 'c' ? xs[i] + w / 2 : xs[i] + 10;
    c.fillText(typeof v === 'number' ? num(v) : String(v ?? ''), tx, yy);
  };

  c.fillStyle = '#15803d';
  c.fillRect(pad, y, width - pad * 2, headH);
  spec.cols.forEach((col, i) => text(col[0], i, y + 26, true, '#ffffff'));
  y += headH;
  spec.rows.forEach((r, ri) => {
    c.fillStyle = ri % 2 ? '#f0fdf4' : '#ffffff';
    c.fillRect(pad, y, width - pad * 2, rowH);
    spec.cols.forEach((col, i) => { if (col[4]) { c.fillStyle = col[4]; c.fillRect(xs[i], y, col[2], rowH); } });
    r.forEach((v, i) => text(v, i, y + 22, i === 1 || i === r.length - 1, spec.cols[i][3]));
    y += rowH;
  });
  c.fillStyle = '#dcfce7';
  c.fillRect(pad, y, width - pad * 2, rowH);
  spec.total.forEach((v, i) => text(v, i, y + 22, true, '#14532d'));
  y += rowH;

  c.strokeStyle = '#bbf7d0';
  c.lineWidth = 1;
  c.strokeRect(pad, top, width - pad * 2, y - top);
  xs.slice(1).forEach((gx) => { c.beginPath(); c.moveTo(gx, top); c.lineTo(gx, y); c.stroke(); });

  c.fillStyle = '#64748b';
  c.font = font(500, 13);
  c.textAlign = 'left';
  c.fillText(spec.note, pad, y + 26);
  c.textAlign = 'right';
  c.fillText('Abhimanyu Family Bachat Gat', width - pad, y + 26);
  return cv;
}

// several sheets one under the other (the whole month = Paise Bharna + Statement)
export function drawMany(specs) {
  const cvs = specs.map(drawSheet);
  if (cvs.length === 1) return cvs[0];
  const gap = 40;
  const out = document.createElement('canvas');
  out.width = Math.max(...cvs.map((c) => c.width));
  out.height = cvs.reduce((a, c) => a + c.height, 0) + gap * (cvs.length - 1);
  const c = out.getContext('2d');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, out.width, out.height);
  let y = 0;
  cvs.forEach((cv, i) => {
    c.drawImage(cv, (out.width - cv.width) / 2, y);
    y += cv.height;
    if (i < cvs.length - 1) { c.fillStyle = '#e2e8f0'; c.fillRect(0, y + gap / 2 - 1, out.width, 2); y += gap; }
  });
  return out;
}

const list = (s) => (Array.isArray(s) ? s : [s]);
// PDF with one sheet per page (A4 landscape), drawn from the same pictures; no library:
// each page is a JPEG placed on the page, the file is written by hand.
export async function pdfBlob(specs) {
  const cvs = list(specs).map(drawSheet);
  const jpgs = await Promise.all(cvs.map((c) => new Promise((ok) => c.toBlob((b) => b.arrayBuffer().then((a) => ok(new Uint8Array(a))), 'image/jpeg', 0.9))));
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, ...body) => { offsets[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  const W = 842, H = 595;
  push('%PDF-1.4\n');
  const kids = [];
  cvs.forEach((c, i) => {
    const page = 3 + i * 3, content = page + 1, img = page + 2;
    kids.push(`${page} 0 R`);
    const k = Math.min((W - 40) / c.width, (H - 40) / c.height);
    const w = c.width * k, h = c.height * k;
    const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((W - w) / 2).toFixed(2)} ${(H - 20 - h).toFixed(2)} cm /I Do Q`;
    obj(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${img} 0 R >> >> /Contents ${content} 0 R >>`);
    obj(content, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(img, `<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgs[i].length} >>\nstream\n`, jpgs[i], '\nendstream');
  });
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`);
  const size = 3 + cvs.length * 3;
  const xref = len;
  push(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let n = 1; n < size; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export const imageBlob = (spec) => new Promise((resolve) => drawMany(list(spec)).toBlob(resolve, 'image/png'));

// designed Excel (.xlsx) made on the server from the same specs, one tab per sheet
export async function xlsxBlob(spec) {
  const b64 = await call('nova_core.excel.sheet_xlsx', { specs: list(spec) });
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

// The files the Share button sends, made when the sheet opens, not on the tap: a phone lets a page
// share only right after the tap, and making a many-page PDF then took too long, so the phone
// refused the share and the page fell back to a download.
//   pdf = one PDF of all pages (year, loan report); else each sheet as its own picture,
//   because one tall stacked picture gets shrunk by WhatsApp and looks blurred.
export async function shareFilesFor(spec, name, pdf) {
  const specs = list(spec);
  if (pdf) return [new File([await pdfBlob(specs)], `${name}.pdf`, { type: 'application/pdf' })];
  const blobs = await Promise.all(specs.map((x) => new Promise((ok) => drawSheet(x).toBlob(ok, 'image/png'))));
  return blobs.map((b, i) => new File([b], `${specs.length > 1 ? specs[i].file : name}.png`, { type: 'image/png' }));
}

// phone share sheet (WhatsApp, Drive...); a plain download when the phone cannot share these files
export async function shareFiles(files, name) {
  if (navigator.canShare && navigator.canShare({ files })) {
    try {
      await navigator.share({ files, title: name });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  files.forEach((f) => saveFile(f, f.name));
  return 'downloaded';
}
