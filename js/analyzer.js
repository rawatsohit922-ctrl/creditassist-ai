// Credit report analysis: PDF -> text -> structured accounts -> errors, attention areas, recommendations.
// Maths and rules run in code (deterministic). The language model (optional) only explains and drafts.
(function () {
  const POLICY = { utilMax: 0.30, cardUtilHigh: 0.75, enq6mMax: 3 };

  async function pdfToText(arrayBuffer) {
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const rows = {};
      content.items.forEach((it) => {
        const y = Math.round(it.transform[5]);
        (rows[y] = rows[y] || []).push(it);
      });
      Object.keys(rows).map(Number).sort((a, b) => b - a).forEach((y) => {
        lines.push(rows[y].sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str).join('').trim());
      });
    }
    return lines.join('\n');
  }

  const PII = [
    [/^(Name:\s*).+$/gm, '$1[NAME]'],
    [/^(Address:\s*).+$/gm, '$1[ADDRESS]'],
    [/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[PAN]'],
    [/\b[6-9]\d{9}\b/g, '[PHONE]'],
    [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[AADHAAR]'],
  ];
  function maskPII(text) { return PII.reduce((t, [re, rep]) => t.replace(re, rep), text); }

  const money = (s) => (s == null ? null : parseInt(String(s).replace(/[^\d]/g, ''), 10));
  const dmy = (s, sep) => { const [d, m, y] = s.split(sep).map(Number); return new Date(y, m - 1, d); };

  function parse(text) {
    const get = (re) => { const m = text.match(re); return m ? m[1].trim() : null; };
    const reportDateStr = get(/Report Date:\s*(\S+)/);
    const out = {
      reportDate: reportDateStr ? dmy(reportDateStr, '-') : new Date(),
      name: get(/Name:\s*(.+)/),
      score: money(get(/Credit Score:\s*(\d+)/)),
      totalAccounts: money(get(/Total Accounts:\s*(\d+)/)),
      totalBalance: money(get(/Total Current Balance:\s*(Rs\.[\d,\s]+)/)),
      accounts: [], enquiries: [],
    };
    const [accPart, enqPart = ''] = text.split(/\nENQUIRIES\n?/);
    accPart.split(/--- Account \d+ ---/).slice(1).forEach((b, i) => {
      const head = b.match(/Member:\s*(.+?)\s*\|\s*Type:\s*(.+?)\s*\|\s*A\/c:\s*(\S+)/);
      if (!head) return;
      const f = (re) => { const m = b.match(re); return m ? m[1].trim() : null; };
      const opened = f(/Date Opened:\s*(\S+)/);
      out.accounts.push({
        n: i + 1, lender: head[1], type: head[2], accountNo: head[3],
        limit: money(f(/(?:Credit Limit|Sanctioned Amount):\s*(Rs\.[\d,\s]+)/)),
        balance: money(f(/Current Balance:\s*(Rs\.[\d,\s]+)/)),
        opened: opened ? dmy(opened, '/') : null,
        status: f(/Status:\s*(.+)/),
        dpd: (f(/latest first\):\s*([\d\s]+)/) || '').split(/\s+/).filter(Boolean).map(Number),
      });
    });
    (enqPart.match(/^\d{2}-\d{2}-\d{4}.*$/gm) || []).forEach((l) => {
      const m = l.match(/^(\d{2}-\d{2}-\d{4})\s+(.+?)\s{2,}(.+)$/) || l.match(/^(\d{2}-\d{2}-\d{4})\s+(.+)$/);
      out.enquiries.push({ date: dmy(m[1], '-'), lender: m[2], type: m[3] || '' });
    });
    return out;
  }

  const fmt = (v) => 'Rs. ' + Number(v || 0).toLocaleString('en-IN');
  const pct = (v) => Math.round(v * 100) + '%';

  function analyse(rep) {
    const errors = [], attention = [], positives = [];
    const accs = rep.accounts;
    const months = (a, b) => (a - b) / (30.44 * 86400000);

    // --- Potential report errors (things to dispute with the bureau) ---
    const seen = {};
    accs.forEach((a) => {
      const key = [a.lender, a.type, a.accountNo].join('|');
      if (seen[key]) errors.push({ id: 'dup-' + a.n, title: `Duplicate account: ${a.lender} ${a.type} ${a.accountNo}`,
        detail: `Account ${seen[key]} and account ${a.n} have the same lender, type and account number. The balance may be counted twice.`, ref: `Accounts ${seen[key]} & ${a.n}`, severity: 'High' });
      else seen[key] = a.n;
      if (a.type !== 'Credit Card' && a.limit && a.balance > a.limit * 1.02) errors.push({ id: 'bal-' + a.n,
        title: `Balance above sanctioned amount: ${a.lender} ${a.type}`, detail: `Balance ${fmt(a.balance)} is higher than the sanctioned amount ${fmt(a.limit)}. This is unusual for an instalment loan and may be a reporting error.`, ref: `Account ${a.n}`, severity: 'Medium' });
      if (a.status === 'Closed' && a.balance > 0) errors.push({ id: 'closed-' + a.n,
        title: `Closed account still shows a balance: ${a.lender}`, detail: `The account is marked Closed but shows ${fmt(a.balance)} outstanding. Ask the customer for the closure / NOC letter.`, ref: `Account ${a.n}`, severity: 'Medium' });
      if (a.opened && a.opened > rep.reportDate) errors.push({ id: 'date-' + a.n,
        title: `Opening date in the future: ${a.lender} ${a.type}`, detail: `Date opened is ${a.opened.toLocaleDateString('en-GB')}, after the report date. The date is likely wrong.`, ref: `Account ${a.n}`, severity: 'Low' });
    });
    const sumBal = accs.reduce((s, a) => s + (a.balance || 0), 0);
    if (rep.totalBalance != null && Math.abs(sumBal - rep.totalBalance) > 1) errors.push({ id: 'total',
      title: 'Report totals do not add up', detail: `Accounts add up to ${fmt(sumBal)} but the report total says ${fmt(rep.totalBalance)}. Verify every balance manually before advising.`, ref: 'Report summary', severity: 'High' });
    if (rep.totalAccounts != null && rep.totalAccounts !== accs.length) errors.push({ id: 'count',
      title: 'Account count mismatch', detail: `Found ${accs.length} accounts but the report says ${rep.totalAccounts}.`, ref: 'Report summary', severity: 'High' });

    // --- Metrics ---
    const active = accs.filter((a) => a.status === 'Active');
    const cards = active.filter((a) => a.type === 'Credit Card');
    const cardLimit = cards.reduce((s, a) => s + a.limit, 0);
    const util = cardLimit ? cards.reduce((s, a) => s + a.balance, 0) / cardLimit : null;
    const late12 = accs.reduce((s, a) => s + a.dpd.slice(0, 12).filter((d) => d > 0).length, 0);
    const maxDpd = Math.max(0, ...accs.map((a) => Math.max(0, ...a.dpd.slice(0, 12))));
    const enq6 = rep.enquiries.filter((e) => months(rep.reportDate, e.date) <= 6).length;
    const oldest = accs.filter((a) => a.opened && a.opened <= rep.reportDate).map((a) => months(rep.reportDate, a.opened) / 12);
    const ageYears = oldest.length ? Math.max(...oldest) : 0;
    const bad = accs.filter((a) => ['Settled', 'Written Off'].includes(a.status));

    // --- Areas that need attention ---
    if (util != null && util > POLICY.utilMax) attention.push({ id: 'util', title: `High credit card utilisation (${pct(util)})`, severity: util > 0.75 ? 'High' : 'Medium',
      detail: `Cards use ${pct(util)} of their combined limit of ${fmt(cardLimit)}. Lenders prefer under 30%.`, ref: 'Card accounts' });
    cards.filter((a) => a.balance / a.limit > POLICY.cardUtilHigh).forEach((a) => attention.push({ id: 'cardmax-' + a.n,
      title: `${a.lender} card almost maxed out (${pct(a.balance / a.limit)})`, severity: 'Medium', detail: `${fmt(a.balance)} used of ${fmt(a.limit)}.`, ref: `Account ${a.n}` }));
    if (maxDpd > 0) attention.push({ id: 'dpd', title: `${late12} late payment(s) in the last 12 months (worst: ${maxDpd} days)`, severity: maxDpd >= 60 ? 'High' : 'Medium',
      detail: accs.filter((a) => a.dpd.slice(0, 12).some((d) => d > 0)).map((a) => `${a.lender} ${a.type}: ${a.dpd.slice(0, 12).filter((d) => d > 0).length} late month(s)`).join('; ') + '.', ref: 'Payment history' });
    if (enq6 > POLICY.enq6mMax) attention.push({ id: 'enq', title: `${enq6} credit enquiries in 6 months`, severity: 'Medium',
      detail: 'Many applications in a short time make the customer look credit-hungry to lenders.', ref: 'Enquiries' });
    bad.forEach((a) => attention.push({ id: 'bad-' + a.n, title: `${a.status} account: ${a.lender} ${a.type}`, severity: 'High',
      detail: `A ${a.status.toLowerCase()} status stays on the report for up to 7 years and strongly lowers approval chances.`, ref: `Account ${a.n}` }));

    if (maxDpd === 0) positives.push('No late payments in the last 12 months.');
    if (util != null && util <= POLICY.utilMax) positives.push(`Card utilisation is healthy at ${pct(util)}.`);
    if (ageYears >= 5) positives.push(`Long credit history (oldest account ${ageYears.toFixed(1)} years).`);
    if (enq6 <= 1) positives.push('Few recent credit enquiries.');

    const high = [...errors, ...attention].filter((x) => x.severity === 'High').length;
    const level = high >= 2 || (rep.score && rep.score < 650) ? 'High' : high === 1 || attention.length >= 2 ? 'Medium' : 'Low';

    return {
      name: rep.name, score: rep.score, reportDate: rep.reportDate.toISOString(),
      metrics: { accounts: accs.length, activeAccounts: active.length, totalBalance: sumBal, utilisation: util, cardLimit, late12, maxDpd, enquiries6m: enq6, oldestYears: +ageYears.toFixed(1), badAccounts: bad.length },
      accounts: accs.map((a) => ({ ...a, opened: a.opened ? a.opened.toISOString() : null })),
      enquiries: rep.enquiries.map((e) => ({ ...e, date: e.date.toISOString() })),
      errors, attention, positives, attentionLevel: level,
      recommendations: recommend(errors, attention, { util, cardLimit, cards, enq6, maxDpd }),
    };
  }

  function recommend(errors, attention, m) {
    const recs = [];
    if (errors.length) recs.push({ title: 'Raise a dispute for the possible report errors', priority: 'High', impact: 'Can lift the score quickly once corrected (usually within 30 days of the bureau fixing it).',
      why: `${errors.length} item(s) look wrong on the report. Errors can lower the score and confuse lenders.`,
      steps: ['Show the customer each item and confirm it is wrong.', 'Collect proof: statements, closure / NOC letters.', 'File an online dispute with the credit bureau and the lender.', 'Set a follow-up for 30 days to check the correction.'] });
    if (m.util != null && m.util > POLICY.utilMax) {
      const target = Math.max(0, Math.round(m.cards.reduce((s, a) => s + a.balance, 0) - m.cardLimit * 0.3));
      recs.push({ title: 'Bring card utilisation under 30%', priority: m.util > 0.75 ? 'High' : 'Medium', impact: 'Utilisation is one of the fastest levers; improvement shows within 1-2 billing cycles.',
        why: `Utilisation is ${pct(m.util)}. Paying down about ${fmt(target)} gets it to 30%.`,
        steps: ['Pay down the most-used card first.', 'Pay before the statement date so a lower balance is reported.', 'Consider asking for a limit increase (without new spending).', 'Avoid closing old cards - it reduces total limit.'] });
    }
    if (m.maxDpd > 0) recs.push({ title: 'Stop new late payments', priority: m.maxDpd >= 60 ? 'High' : 'Medium', impact: 'Each on-time month reduces the weight of old delays.',
      why: `The report shows delays of up to ${m.maxDpd} days in the last year.`,
      steps: ['Set up auto-debit for at least the minimum due on every account.', 'Bring any overdue account to current immediately.', m.maxDpd >= 60 ? 'Discuss restructuring or EMI rescheduling if the customer cannot pay.' : 'Add payment reminders 3 days before each due date.'] });
    if (m.enq6 > POLICY.enq6mMax) recs.push({ title: 'Pause new credit applications', priority: 'Medium', impact: 'Enquiries older than 6-12 months matter much less.',
      why: `${m.enq6} enquiries in 6 months.`, steps: ['Advise no new applications for 6 months.', 'Use pre-approved / soft-check offers where possible.'] });
    if (attention.some((a) => a.id.startsWith('bad-'))) recs.push({ title: 'Handle the settled / written-off account', priority: 'High', impact: 'Converting to "Closed" after full payment improves how lenders read the report.',
      why: 'Settled or written-off status is a strong negative.', steps: ['Check with the lender what is needed to pay the remaining amount and get status changed to Closed.', 'Get a written NOC and ask the lender to update the bureau.'] });
    if (!recs.length) recs.push({ title: 'Keep the profile healthy', priority: 'Low', impact: 'Maintains a strong score.', why: 'No major issues found.', steps: ['Keep paying on time and utilisation under 30%.', 'Review the report again in 6 months.'] });
    return recs;
  }

  window.Analyzer = { pdfToText, maskPII, parse, analyse, fmt, pct, POLICY };
})();
