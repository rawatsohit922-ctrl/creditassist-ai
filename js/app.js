// CreditAssist AI - single-page app (no build step). State lives in the browser (localStorage).
(function () {
  const { DAY, STATUSES, CASE_TYPES, TASK_MINUTES } = window.SEED;
  const { fmt, pct } = window.Analyzer;
  const STORE = 'creditassist.state';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const daysBetween = (a, b) => (new Date(b) - new Date(a)) / DAY;
  const BLUE = '#257de0', ORANGE = '#f47230', GRID = '#eef0f3', MUTED = '#666666';

  // ---------------- State ----------------
  let S;
  function load() {
    try { S = JSON.parse(localStorage.getItem(STORE)); } catch (e) { S = null; }
    if (!S || S.version !== 3) { S = window.SEED.seed(); save(); }
    if (!S.user) S.user = 'A1';
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} }
  const advisor = (id) => S.advisors.find((a) => a.id === id);
  const customer = (id) => S.customers.find((c) => c.id === id);
  const isManager = () => S.user === 'M';
  const me = () => (isManager() ? null : advisor(S.user));
  const myCustomers = () => S.customers.filter((c) => isManager() || c.advisorId === S.user);
  const myCases = () => S.cases.filter((c) => isManager() || c.advisorId === S.user);
  function logActivity(task, minutes) {
    S.activities.push({ advisorId: isManager() ? 'A1' : S.user, task, mode: 'AI-assisted', minutes, date: todayStr(), live: true });
    save();
  }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }

  // Selected customer shared by Analysis / Recommendations / Assistant
  function selectedCustomer() {
    const list = myCustomers();
    if (!list.find((c) => c.id === S.selected)) S.selected = (list.find((c) => c.sample) || list[0] || {}).id;
    return customer(S.selected);
  }
  function customerPicker(onChange) {
    const sel = selectedCustomer();
    const opts = myCustomers().slice().sort((a, b) => (S.analyses[b.id] ? 1 : 0) - (S.analyses[a.id] ? 1 : 0) || a.name.localeCompare(b.name))
      .map((c) => `<option value="${c.id}" ${sel && c.id === sel.id ? 'selected' : ''}>${esc(c.name)} (${c.id})${S.analyses[c.id] ? ' ✓ analysed' : ''}</option>`).join('');
    setTimeout(() => { const el = $('#custPick'); if (el) el.onchange = (e) => { S.selected = e.target.value; save(); onChange(); }; });
    return `<label class="f">Customer<select id="custPick">${opts}</select></label>`;
  }

  // ---------------- Router ----------------
  const ROUTES = {
    home: ['Today', viewHome], analysis: ['Credit Report Analysis', viewAnalysis], recommendations: ['AI Recommendations', viewRecs],
    assistant: ['AI Chat Assistant', viewAssistant], customers: ['Customers & Cases', viewCustomers],
    productivity: ['Advisor Productivity Dashboard', viewProductivity], impact: ['AI Impact Dashboard', viewImpact], settings: ['Settings', viewSettings],
  };
  let charts = [];
  function render() {
    charts.forEach((c) => c.destroy()); charts = [];
    const r = (location.hash.replace(/^#\/?/, '').split('?')[0] || 'home');
    const [title, fn] = ROUTES[r] || ROUTES.home;
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === (ROUTES[r] ? r : 'home')));
    $('#pageTitle').textContent = title;
    document.title = title + ' · CreditAssist AI';
    $('#sidebar').classList.remove('open');
    $('#drawer').classList.remove('open');
    const pill = $('#modePill');
    pill.textContent = window.AI.getKey() ? 'Claude connected' : 'Demo AI';
    pill.classList.toggle('live', !!window.AI.getKey());
    fn($('#view'));
    window.scrollTo(0, 0);
  }

  function initUser() {
    const sel = $('#userSelect');
    sel.innerHTML = S.advisors.map((a) => `<option value="${a.id}">${esc(a.name)} (Advisor)</option>`).join('') + '<option value="M">Priya Desai (Manager)</option>';
    sel.value = S.user;
    sel.onchange = () => { S.user = sel.value; save(); render(); };
  }

  // ---------------- Helpers ----------------
  const statusBadge = (s) => `<span class="badge ${{ New: 'b-new', 'In Progress': 'b-progress', 'Waiting on Customer': 'b-waiting', Resolved: 'b-resolved' }[s] || ''}">${esc(s)}</span>`;
  const sevBadge = (s) => `<span class="badge b-${String(s).toLowerCase()}">${esc(s)}</span>`;
  const isOverdue = (c) => c.status !== 'Resolved' && c.followUpDate && c.followUpDate < todayStr();
  const isDueToday = (c) => c.status !== 'Resolved' && c.followUpDate === todayStr();
  function tile(label, value, sub) { return `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`; }
  function chartDefaults() {
    Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily;
    Chart.defaults.font.size = 12; Chart.defaults.color = MUTED;
    Chart.defaults.plugins.legend.display = false;
    Chart.defaults.plugins.tooltip.backgroundColor = '#0f1b2d';
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.maintainAspectRatio = false;
  }
  function barOpts(extra = {}) {
    return { responsive: true, interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, border: { color: '#d0d4da' } }, y: { beginAtZero: true, grid: { color: GRID }, border: { display: false }, ...(extra.y || {}) } },
      plugins: { tooltip: extra.tooltip || {} }, indexAxis: extra.indexAxis || 'x' };
  }
  const barDs = (label, data, color) => ({ label, data, backgroundColor: color, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 34, borderWidth: 0 });

  // ---------------- Today ----------------
  function viewHome(v) {
    const cases = myCases();
    const open = cases.filter((c) => c.status !== 'Resolved');
    const overdue = open.filter(isOverdue), today = open.filter(isDueToday);
    const who = isManager() ? 'the team' : me().name.split(' ')[0];
    const upcoming = open.filter((c) => c.followUpDate).sort((a, b) => a.followUpDate.localeCompare(b.followUpDate)).slice(0, 8);
    const resolved30 = cases.filter((c) => c.resolvedAt && daysBetween(c.resolvedAt, new Date()) <= 30).length;
    const aiMins = S.activities.filter((a) => a.mode === 'AI-assisted' && (isManager() || a.advisorId === S.user) && daysBetween(a.date, new Date()) <= 30)
      .reduce((s, a) => s + (TASK_MINUTES[a.task].manual - a.minutes), 0);
    v.innerHTML = `
      <p class="lead">Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc(who)}. Here's what needs attention today.</p>
      <div class="grid g4">
        ${tile('Open cases', open.length, `${cases.length} total`)}
        ${tile('Follow-ups overdue', `<span style="color:${overdue.length ? 'var(--bad)' : 'inherit'}">${overdue.length}</span>`, `${today.length} due today`)}
        ${tile('Resolved (30 days)', resolved30)}
        ${tile('Time saved by AI (30 days)', (aiMins / 60).toFixed(1) + ' h', 'vs doing the same tasks manually')}
      </div>
      <div class="grid g2 mt">
        <div class="card"><h2>Follow-ups</h2>
          ${upcoming.length ? `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>Case</th><th>Follow-up</th><th>Status</th></tr></thead><tbody>
          ${upcoming.map((c) => `<tr class="click" data-case="${c.id}"><td>${esc(customer(c.customerId).name)}</td><td>${esc(c.type)}</td>
            <td>${isOverdue(c) ? '<span class="badge b-overdue">Overdue</span> ' : isDueToday(c) ? '<span class="badge b-new">Today</span> ' : ''}${c.followUpDate}</td><td>${statusBadge(c.status)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">No follow-ups scheduled.</div>'}
        </div>
        <div class="card"><h2>Quick start</h2>
          <ol style="line-height:1.9;margin:0;padding-left:18px">
            <li><a href="#/analysis">Analyse a credit report</a>. Upload a PDF, or try one of the 3 sample reports.</li>
            <li><a href="#/recommendations">Review AI recommendations</a> to discuss with the customer.</li>
            <li><a href="#/assistant">Ask the AI assistant</a> a question, or draft an email / WhatsApp message.</li>
            <li><a href="#/customers">Update the case</a> and set the next follow-up.</li>
            <li>Switch to <b>Manager</b> (top right) to see the <a href="#/productivity">productivity</a> and <a href="#/impact">AI impact</a> dashboards.</li>
          </ol>
          <div class="note mt">This is a proof of concept. All customers and reports are synthetic. Data stays in your browser.</div>
        </div>
      </div>`;
    v.querySelectorAll('[data-case]').forEach((tr) => tr.onclick = () => openCase(tr.dataset.case));
  }

  // ---------------- Report analysis ----------------
  function viewAnalysis(v) {
    const c = selectedCustomer();
    if (!c) { v.innerHTML = '<div class="empty">No customers assigned.</div>'; return; }
    const an = S.analyses[c.id];
    v.innerHTML = `
      <p class="lead">Upload a customer's credit report (PDF). The AI reads it, masks personal identifiers, extracts every account, checks for possible errors and highlights what needs attention. Every finding points back to the line of the report it came from.</p>
      <div class="grid g2">
        <div class="card">
          <div class="row" style="align-items:flex-end">${customerPicker(() => render())}</div>
          <div class="drop mt" id="drop"><div style="font-size:15px;font-weight:600">Drop a credit report PDF here</div><div class="muted small" style="margin-top:4px">or click to choose a file</div>
            <input type="file" id="file" accept="application/pdf" hidden></div>
          <div class="row mt small"><span class="muted">No PDF? Try a sample:</span>
            <button class="link-btn" data-sample="priya-menon">Priya Menon (minor issues)</button>·
            <button class="link-btn" data-sample="rahul-verma">Rahul Verma (high risk)</button>·
            <button class="link-btn" data-sample="neha-kapoor">Neha Kapoor (report errors)</button>
          </div>
          <div class="small muted mt">Download the samples: <a href="samples/priya-menon.pdf" target="_blank">Priya</a>, <a href="samples/rahul-verma.pdf" target="_blank">Rahul</a>, <a href="samples/neha-kapoor.pdf" target="_blank">Neha</a></div>
          <div class="steps" id="steps"></div>
        </div>
        <div class="card" id="scoreCard">${an ? scoreCard(c, an) : '<div class="empty">No report analysed for ' + esc(c.name) + ' yet.</div>'}</div>
      </div>
      <div id="result">${an ? analysisDetail(an) : ''}</div>`;
    const drop = $('#drop'), file = $('#file');
    drop.onclick = () => file.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) runAnalysis(c, e.dataTransfer.files[0]); };
    file.onchange = () => file.files[0] && runAnalysis(c, file.files[0]);
    v.querySelectorAll('[data-sample]').forEach((b) => b.onclick = async () => {
      const s = b.dataset.sample;
      const target = S.customers.find((x) => x.sample === s);
      if (target && (isManager() || target.advisorId === S.user)) S.selected = target.id;
      const res = await fetch('samples/' + s + '.pdf');
      runAnalysis(customer(S.selected), new File([await res.blob()], s + '.pdf'), true);
    });
  }

  async function runAnalysis(c, f, isSample) {
    if (location.hash.indexOf('analysis') < 0) location.hash = '#/analysis';
    if ($('#custPick')) $('#custPick').value = c.id;
    const steps = ['Reading PDF', 'Masking PII', 'Extracting accounts', 'Checking for errors', 'Scoring risk', 'Writing recommendations'];
    const el = $('#steps');
    const show = (i) => { el.innerHTML = steps.map((s, j) => `<span class="step ${j < i ? 'done' : j === i ? 'run' : ''}">${j < i ? '✓ ' : ''}${s}</span>`).join(''); };
    const t0 = performance.now();
    try {
      show(0); const text = await window.Analyzer.pdfToText(await f.arrayBuffer());
      show(1); await tick(); const masked = window.Analyzer.maskPII(text);
      show(2); await tick(); let rep = window.Analyzer.parse(text);
      if (!rep.accounts.length && window.AI.getKey()) { el.insertAdjacentHTML('beforeend', '<span class="step run">Unknown layout: asking Claude to read it…</span>'); rep = await window.AI.extractWithClaude(masked); }
      if (!rep.accounts.length) throw new Error(window.AI.getKey() ? 'No credit accounts were found in this PDF.' : 'This PDF layout is not recognised by the built-in reader (it reads the sample report format). Add a Claude API key in Settings so Claude can read other report layouts, or try a sample report.');
      show(3); await tick(); show(4); await tick();
      const an = window.Analyzer.analyse(rep);
      an.file = f.name; an.analysedAt = new Date().toISOString(); an.maskedPreview = masked.slice(0, 600);
      an.seconds = +((performance.now() - t0) / 1000).toFixed(1);
      show(5); await tick(); show(6);
      S.analyses[c.id] = an;
      if (rep.score) c.score = rep.score;
      const cs = S.cases.find((x) => x.customerId === c.id && x.status !== 'Resolved');
      if (cs) cs.notes.push({ at: new Date().toISOString(), text: `AI analysed credit report (${f.name}): ${an.errors.length} possible error(s), ${an.attention.length} attention area(s).` });
      logActivity('Report analysis', TASK_MINUTES['Report analysis'].ai);
      save();
      if (rep.name && rep.name !== c.name && !isSample) toast(`Note: report name "${rep.name}" differs from customer "${c.name}"`);
      $('#scoreCard').innerHTML = scoreCard(c, an);
      $('#result').innerHTML = analysisDetail(an);
      toast(`Analysed in ${an.seconds}s`);
    } catch (e) {
      el.innerHTML = `<div class="note">${esc(e.message)}</div>`;
    }
  }
  const tick = () => new Promise((r) => setTimeout(r, 220));

  function scoreCard(c, an) {
    const m = an.metrics;
    const col = an.attentionLevel === 'High' ? 'var(--bad)' : an.attentionLevel === 'Medium' ? 'var(--warn)' : 'var(--good)';
    return `<div class="row"><h2 style="margin:0">${esc(c.name)}</h2><span class="spacer"></span>${sevBadge(an.attentionLevel)}<span class="small muted">attention level</span></div>
      <div class="grid g3 mt">
        ${tile('Credit score', an.score || 'n/a')}
        ${tile('Card utilisation', m.utilisation == null ? 'n/a' : `<span style="color:${m.utilisation > 0.3 ? 'var(--bad)' : 'inherit'}">${pct(m.utilisation)}</span>`, 'target under 30%')}
        ${tile('Late payments (12m)', m.late12, m.maxDpd ? `worst ${m.maxDpd} days` : 'none')}
        ${tile('Total balance', fmt(m.totalBalance).replace('Rs. ', '₹'), `${m.accounts} accounts`)}
        ${tile('Enquiries (6m)', m.enquiries6m)}
        ${tile('Possible errors', `<span style="color:${an.errors.length ? col : 'inherit'}">${an.errors.length}</span>`)}
      </div>
      <div class="row mt small muted">Analysed ${new Date(an.analysedAt).toLocaleString('en-IN')} · ${esc(an.file)} · ${an.seconds}s<span class="spacer"></span>
        <a class="btn primary" href="#/recommendations">View recommendations →</a></div>`;
  }

  function issueList(items, empty) {
    return items.length ? items.map((i) => `<div class="issue ${i.severity}"><div class="t"><span>${esc(i.title)}</span>${sevBadge(i.severity)}</div><div class="d">${esc(i.detail)}</div><div class="ref">Source: ${esc(i.ref)}</div></div>`).join('') : `<div class="muted">${empty}</div>`;
  }

  function analysisDetail(an) {
    return `<div class="grid g2 mt">
        <div class="card"><h2>Possible report errors (${an.errors.length})</h2>${issueList(an.errors, '✓ No obvious errors found.')}</div>
        <div class="card"><h2>Areas that need attention (${an.attention.length})</h2>${issueList(an.attention, '✓ Nothing needs urgent attention.')}
          ${an.positives.length ? `<h3 class="mt">Positives</h3><ul style="margin:0;padding-left:18px;line-height:1.7">${an.positives.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div>
      </div>
      <div class="card mt"><h2>Extracted accounts</h2><div class="table-wrap"><table>
        <thead><tr><th>#</th><th>Lender</th><th>Type</th><th>A/c</th><th class="num">Limit / sanctioned</th><th class="num">Balance</th><th class="num">Used</th><th>Opened</th><th>Status</th><th>Late months (12m)</th></tr></thead>
        <tbody>${an.accounts.map((a) => `<tr><td>${a.n}</td><td>${esc(a.lender)}</td><td>${esc(a.type)}</td><td>${esc(a.accountNo)}</td><td class="num">${fmt(a.limit)}</td><td class="num">${fmt(a.balance)}</td>
          <td class="num">${a.limit ? pct(a.balance / a.limit) : ''}</td><td>${a.opened ? new Date(a.opened).toLocaleDateString('en-GB') : ''}</td><td>${esc(a.status)}</td>
          <td>${a.dpd.slice(0, 12).filter((d) => d > 0).length || '–'}</td></tr>`).join('')}</tbody></table></div></div>
      <details class="card mt"><summary style="cursor:pointer;font-weight:600">What the AI sees (PII masked)</summary><pre class="small" style="white-space:pre-wrap;margin:10px 0 0">${esc(an.maskedPreview)}…</pre></details>`;
  }

  // ---------------- Recommendations ----------------
  function viewRecs(v) {
    const c = selectedCustomer();
    const an = c && S.analyses[c.id];
    v.innerHTML = `<p class="lead">The AI explains each credit issue in plain language and suggests next steps to discuss with the customer. These are suggestions for the advisor, not lending decisions.</p>
      <div class="row" style="align-items:flex-end">${customerPicker(() => render())}<span class="spacer"></span>
        ${an ? `<button id="claudeExplain" ${window.AI.getKey() ? '' : 'disabled title="Add a Claude API key in Settings"'}>✦ Explain with Claude</button><a class="btn" href="#/assistant">Draft message to customer →</a>` : ''}</div>
      <div id="recBody" class="mt">${an ? recBody(c, an) : `<div class="card empty">No analysis for ${esc(c ? c.name : '')} yet. <a href="#/analysis">Analyse a report first →</a></div>`}</div>`;
    if (an) {
      logActivity('Recommendations', TASK_MINUTES.Recommendations.ai);
      const b = $('#claudeExplain');
      if (b) b.onclick = async () => {
        b.disabled = true; b.textContent = 'Asking Claude…';
        try { const t = await window.AI.explainWithClaude(an); $('#claudeOut').innerHTML = `<div class="card"><h2>Claude's explanation</h2><div style="white-space:pre-wrap;line-height:1.55">${md(t)}</div></div>`; }
        catch (e) { toast(e.message); }
        b.disabled = false; b.textContent = '✦ Explain with Claude';
      };
    }
  }
  function recBody(c, an) {
    const issues = [...an.errors, ...an.attention];
    return `<div id="claudeOut"></div>
      <div class="card"><h2>In plain words</h2><p style="margin:0;line-height:1.6">${esc(c.name.split(' ')[0])}'s score is <b>${an.score || 'n/a'}</b> with attention level <b>${an.attentionLevel}</b>.
        ${issues.length ? `The main issues are: ${issues.slice(0, 4).map((i) => esc(i.title.toLowerCase())).join('; ')}.` : 'There are no major issues.'}
        ${an.positives.length ? 'On the positive side: ' + esc(an.positives.join(' ').toLowerCase()) : ''}</p></div>
      <div class="grid g2 mt">${an.recommendations.map((r, i) => `<div class="rec"><div class="row"><b>${i + 1}. ${esc(r.title)}</b><span class="spacer"></span>${sevBadge(r.priority)}</div>
        <div class="why">${esc(r.why)}</div><ol>${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div class="impact">Expected impact: ${esc(r.impact)}</div></div>`).join('')}</div>`;
  }

  // ---------------- Assistant ----------------
  function viewAssistant(v) {
    const c = selectedCustomer();
    const an = c && S.analyses[c.id];
    const hist = (S.chats[c.id] = S.chats[c.id] || []);
    v.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1fr) 280px">
      <div class="card chat">
        <div class="row" style="align-items:flex-end">${customerPicker(() => render())}<span class="spacer"></span>
          <span class="small muted">${an ? '✓ Using analysed report' : 'No report analysed yet'}</span><button class="link-btn small" id="clearChat">Clear chat</button></div>
        <div class="chips">${['Summarise this report', 'What are the errors?', 'How can the score improve?', 'Explain the utilisation', 'Draft an email', 'Draft a WhatsApp message', 'Write a follow-up'].map((q) => `<span class="chip" data-q="${q}">${q}</span>`).join('')}</div>
        <div class="chat-log" id="log"></div>
        <form class="chat-input" id="chatForm"><input id="q" placeholder="Ask about ${esc(c.name)}'s credit report, or ask for a message…" autocomplete="off"><button class="primary">Send</button></form>
      </div>
      <div class="card"><h2>Customer</h2><div class="kv">
        <div>Name</div><div>${esc(c.name)}</div><div>Phone</div><div>${esc(c.phone)}</div><div>Email</div><div>${esc(c.email)}</div><div>City</div><div>${esc(c.city)}</div><div>Score</div><div>${c.score}</div></div>
        <div class="note mt">${window.AI.getKey() ? 'Connected to Claude. Only the masked analysis is sent, never the name, PAN, phone or address.' : 'Demo assistant: answers come from the report analysis and message templates. Add a Claude API key in Settings for free-form AI answers.'}</div>
      </div></div>`;
    const log = $('#log');
    const draw = () => {
      log.innerHTML = hist.length ? hist.map((h, i) => `<div class="msg ${h.role}">${md(h.text)}${h.role === 'assistant' ? `<div class="src">${esc(h.source || '')}</div>${h.draft ? `<div class="msg-actions"><button data-copy="${i}">Copy</button>
        ${h.draft === 'WhatsApp' ? `<a class="btn" style="padding:4px 10px;font-size:12px" target="_blank" href="https://wa.me/91${esc(c.phone)}?text=${encodeURIComponent(h.text)}">Open in WhatsApp</a>` : ''}
        ${h.draft === 'Email' ? `<a class="btn" style="padding:4px 10px;font-size:12px" href="mailto:${esc(c.email)}?subject=${encodeURIComponent((h.text.match(/^Subject: (.+)$/m) || [, 'Your credit report'])[1])}&body=${encodeURIComponent(h.text.replace(/^Subject: .+\n\n/, ''))}">Open in email</a>` : ''}
        <button data-fu="${i}">Log &amp; set follow-up</button></div>` : ''}` : ''}</div>`).join('')
        : `<div class="empty">Ask anything about ${esc(c.name)}'s credit report.<br>Try one of the suggestions above.</div>`;
      log.scrollTop = log.scrollHeight;
      log.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(hist[b.dataset.copy].text); toast('Copied'); });
      log.querySelectorAll('[data-fu]').forEach((b) => b.onclick = () => {
        const h = hist[b.dataset.fu];
        let cs = S.cases.find((x) => x.customerId === c.id && x.status !== 'Resolved');
        if (!cs) { cs = newCase(c, 'Score improvement'); }
        cs.notes.push({ at: new Date().toISOString(), text: `${h.draft} sent to customer (AI drafted).` });
        cs.followUpDate = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
        if (cs.status === 'New') cs.status = 'Waiting on Customer';
        save(); toast(`Logged on case ${cs.id}. Follow-up set for ${cs.followUpDate}`);
      });
    };
    draw();
    const send = async (q) => {
      if (!q.trim()) return;
      hist.push({ role: 'user', text: q }); draw();
      log.insertAdjacentHTML('beforeend', '<div class="msg assistant" id="typing">Thinking…</div>'); log.scrollTop = log.scrollHeight;
      try {
        const r = await window.AI.ask(q, hist.slice(0, -1), c, an, me() || advisor(c.advisorId));
        hist.push({ role: 'assistant', text: r.text, draft: r.draft, source: r.source });
        if (r.draft) logActivity('Customer message', TASK_MINUTES['Customer message'].ai);
      } catch (e) { hist.push({ role: 'assistant', text: 'Error: ' + e.message, source: 'System' }); }
      save(); draw();
    };
    $('#chatForm').onsubmit = (e) => { e.preventDefault(); const q = $('#q').value; $('#q').value = ''; send(q); };
    v.querySelectorAll('[data-q]').forEach((ch) => ch.onclick = () => send(ch.dataset.q));
    $('#clearChat').onclick = () => { S.chats[c.id] = []; save(); render(); };
  }

  // ---------------- Customers & cases ----------------
  function newCase(c, type) {
    const cs = { id: 'CS' + String(S.cases.length + 1).padStart(4, '0'), customerId: c.id, advisorId: c.advisorId, type, status: 'New', priority: 'Medium',
      openedAt: new Date().toISOString(), resolvedAt: null, followUpDate: new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10), aiAssisted: true, notes: [{ at: new Date().toISOString(), text: 'Case opened.' }] };
    S.cases.push(cs); save(); return cs;
  }
  function viewCustomers(v) {
    const f = S.caseFilter || (S.caseFilter = { q: '', status: 'Open', fu: 'All' });
    v.innerHTML = `<p class="lead">Manage customers, track cases, update status and keep follow-ups on time. Click a row to open the case.</p>
      <div class="row"><input id="q" placeholder="Search customer or case…" value="${esc(f.q)}" style="width:240px">
        <select id="fs">${['Open', 'All', ...STATUSES].map((s) => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select id="ff">${['All', 'Overdue', 'Due today', 'Next 7 days'].map((s) => `<option ${s === f.fu ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <span class="spacer"></span><button class="primary" id="addCust">+ New customer</button></div>
      <div class="table-wrap mt"><table><thead><tr><th>Case</th><th>Customer</th><th>Type</th>${isManager() ? '<th>Advisor</th>' : ''}<th>Priority</th><th>Status</th><th>Follow-up</th><th class="num">Age (days)</th><th>AI</th></tr></thead><tbody id="rows"></tbody></table></div>`;
    const draw = () => {
      const q = f.q.toLowerCase(), t = todayStr(), wk = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
      const rows = myCases().filter((cs) => {
        const cu = customer(cs.customerId);
        if (q && !(cu.name.toLowerCase().includes(q) || cs.id.toLowerCase().includes(q) || cs.type.toLowerCase().includes(q))) return false;
        if (f.status === 'Open' && cs.status === 'Resolved') return false;
        if (!['Open', 'All'].includes(f.status) && cs.status !== f.status) return false;
        if (f.fu === 'Overdue' && !isOverdue(cs)) return false;
        if (f.fu === 'Due today' && !isDueToday(cs)) return false;
        if (f.fu === 'Next 7 days' && !(cs.followUpDate && cs.followUpDate >= t && cs.followUpDate <= wk && cs.status !== 'Resolved')) return false;
        return true;
      }).sort((a, b) => (isOverdue(b) - isOverdue(a)) || String(a.followUpDate || '9').localeCompare(String(b.followUpDate || '9')));
      $('#rows').innerHTML = rows.length ? rows.map((cs) => `<tr class="click" data-case="${cs.id}"><td>${cs.id}</td><td>${esc(customer(cs.customerId).name)}</td><td>${esc(cs.type)}</td>
        ${isManager() ? `<td>${esc(advisor(cs.advisorId).name)}</td>` : ''}<td>${sevBadge(cs.priority)}</td><td>${statusBadge(cs.status)}</td>
        <td>${cs.followUpDate ? (isOverdue(cs) ? '<span class="badge b-overdue">Overdue</span> ' : '') + cs.followUpDate : '–'}</td>
        <td class="num">${Math.floor(daysBetween(cs.openedAt, cs.resolvedAt || new Date()))}</td><td>${cs.aiAssisted ? '<span class="badge b-ai">AI</span>' : ''}</td></tr>`).join('')
        : `<tr><td colspan="9" class="empty">No cases match these filters.</td></tr>`;
      v.querySelectorAll('[data-case]').forEach((tr) => tr.onclick = () => openCase(tr.dataset.case));
    };
    draw();
    $('#q').oninput = (e) => { f.q = e.target.value; draw(); };
    $('#fs').onchange = (e) => { f.status = e.target.value; save(); draw(); };
    $('#ff').onchange = (e) => { f.fu = e.target.value; save(); draw(); };
    $('#addCust').onclick = openNewCustomer;
  }

  function openDrawer(html) { $('#drawerPanel').innerHTML = html; $('#drawer').classList.add('open'); }
  function closeDrawer() { $('#drawer').classList.remove('open'); render(); }
  $('#drawer') && ($('#drawer').onclick = (e) => { if (e.target.id === 'drawer') closeDrawer(); });

  function openCase(id) {
    const cs = S.cases.find((x) => x.id === id), c = customer(cs.customerId), an = S.analyses[c.id];
    openDrawer(`<div class="row"><h2 style="margin:0;font-size:18px">${esc(c.name)}</h2><span class="spacer"></span><button id="dClose">✕</button></div>
      <div class="muted small" style="margin:4px 0 14px">${cs.id} · ${esc(cs.type)} · opened ${new Date(cs.openedAt).toLocaleDateString('en-GB')} · advisor ${esc(advisor(cs.advisorId).name)}</div>
      <div class="card"><div class="grid g2">
        <label class="f">Status<select id="dStatus">${STATUSES.map((s) => `<option ${s === cs.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="f">Priority<select id="dPri">${['Low', 'Medium', 'High'].map((s) => `<option ${s === cs.priority ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="f">Next follow-up<input type="date" id="dFu" value="${cs.followUpDate || ''}"></label>
        <label class="f">Case type<select id="dType">${CASE_TYPES.map((s) => `<option ${s === cs.type ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      </div>
      <label class="f mt">Add a note<textarea id="dNote" rows="2" placeholder="What happened on this case?"></textarea></label>
      <div class="row mt"><button class="primary" id="dSave">Save changes</button><span class="spacer"></span>
        <button id="dAnalyse">Analyse report</button><button id="dChat">Open in assistant</button></div></div>
      <div class="card mt"><h2>Customer</h2><div class="kv"><div>Phone</div><div>${esc(c.phone)}</div><div>Email</div><div>${esc(c.email)}</div><div>City</div><div>${esc(c.city)}</div><div>Credit score</div><div>${c.score}</div>
        <div>Report</div><div>${an ? `Analysed · ${an.errors.length} error(s), ${an.attention.length} attention area(s), level ${sevBadge(an.attentionLevel)}` : 'Not analysed yet'}</div></div></div>
      <div class="card mt"><h2>Timeline</h2>${cs.notes.slice().reverse().map((n) => `<div style="padding:8px 0;border-bottom:1px solid var(--border)"><div class="small muted">${new Date(n.at).toLocaleString('en-IN')}</div>${esc(n.text)}</div>`).join('')}</div>`);
    $('#dClose').onclick = closeDrawer;
    $('#dSave').onclick = () => {
      const st = $('#dStatus').value;
      if (st !== cs.status) cs.notes.push({ at: new Date().toISOString(), text: `Status changed: ${cs.status} → ${st}` });
      if (st === 'Resolved' && !cs.resolvedAt) { cs.resolvedAt = new Date().toISOString(); cs.followUpDate = null; }
      if (st !== 'Resolved') { cs.resolvedAt = null; cs.followUpDate = $('#dFu').value || null; }
      cs.status = st; cs.priority = $('#dPri').value; cs.type = $('#dType').value;
      const note = $('#dNote').value.trim(); if (note) cs.notes.push({ at: new Date().toISOString(), text: note });
      logActivity('Case update', TASK_MINUTES['Case update'].ai);
      save(); toast('Case updated'); openCase(id);
    };
    $('#dAnalyse').onclick = () => { S.selected = c.id; save(); $('#drawer').classList.remove('open'); location.hash = '#/analysis'; };
    $('#dChat').onclick = () => { S.selected = c.id; save(); $('#drawer').classList.remove('open'); location.hash = '#/assistant'; };
  }

  function openNewCustomer() {
    openDrawer(`<div class="row"><h2 style="margin:0;font-size:18px">New customer</h2><span class="spacer"></span><button id="dClose">✕</button></div>
      <form class="card mt" id="ncForm"><div class="grid g2">
        <label class="f">Full name<input name="name" required></label><label class="f">Phone<input name="phone" required pattern="[0-9]{10}" placeholder="10 digits"></label>
        <label class="f">Email<input name="email" type="email"></label><label class="f">City<input name="city"></label>
        <label class="f">Advisor<select name="advisorId">${S.advisors.map((a) => `<option value="${a.id}" ${a.id === S.user ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="f">Case type<select name="type">${CASE_TYPES.map((s) => `<option>${s}</option>`).join('')}</select></label></div>
        <div class="row mt"><button class="primary">Create customer &amp; case</button></div></form>`);
    $('#dClose').onclick = closeDrawer;
    $('#ncForm').onsubmit = (e) => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      const c = { id: 'CU' + String(S.customers.length + 1).padStart(3, '0'), name: d.name, phone: d.phone, email: d.email || '', city: d.city || '', advisorId: d.advisorId, score: 0, createdAt: new Date().toISOString() };
      S.customers.push(c); const cs = newCase(c, d.type); S.selected = c.id; save(); toast('Customer created'); openCase(cs.id);
    };
  }

  // ---------------- Productivity dashboard ----------------
  function viewProductivity(v) {
    const range = S.prodRange || 30;
    const since = Date.now() - range * DAY;
    const rows = S.advisors.map((a) => {
      const cs = S.cases.filter((c) => c.advisorId === a.id);
      const res = cs.filter((c) => c.resolvedAt && new Date(c.resolvedAt) >= since);
      const handled = cs.filter((c) => new Date(c.openedAt) >= since || (c.resolvedAt && new Date(c.resolvedAt) >= since) || c.status !== 'Resolved');
      const avgRes = res.length ? res.reduce((s, c) => s + daysBetween(c.openedAt, c.resolvedAt), 0) / res.length : null;
      const acts = S.activities.filter((x) => x.advisorId === a.id && new Date(x.date) >= since);
      return { a, customers: new Set(cs.map((c) => c.customerId)).size, handled: handled.length, resolved: res.length, pending: cs.filter((c) => c.status !== 'Resolved').length,
        overdue: cs.filter(isOverdue).length, avgRes, aiShare: acts.length ? acts.filter((x) => x.mode === 'AI-assisted').length / acts.length : 0, tasks: acts.length };
    });
    const allRes = S.cases.filter((c) => c.resolvedAt && new Date(c.resolvedAt) >= since);
    const avgAll = allRes.length ? allRes.reduce((s, c) => s + daysBetween(c.openedAt, c.resolvedAt), 0) / allRes.length : 0;
    const pending = S.cases.filter((c) => c.status !== 'Resolved');
    v.innerHTML = `<div class="row"><p class="lead" style="margin:0">How each advisor is handling customers and cases.</p><span class="spacer"></span>
        <select id="range">${[30, 60, 90].map((d) => `<option value="${d}" ${d === range ? 'selected' : ''}>Last ${d} days</option>`).join('')}</select></div>
      <div class="grid g4 mt">
        ${tile('Cases resolved', allRes.length, `last ${range} days`)}
        ${tile('Avg. resolution time', avgAll.toFixed(1) + ' days')}
        ${tile('Pending cases', pending.length, `${pending.filter(isOverdue).length} with overdue follow-up`)}
        ${tile('Customers handled', new Set(S.cases.filter((c) => new Date(c.openedAt) >= since || c.status !== 'Resolved').map((c) => c.customerId)).size)}
      </div>
      <div class="grid g2 mt">
        <div class="card"><h2>Cases resolved vs pending, by advisor</h2><div class="legend"><span><i style="background:${BLUE}"></i>Resolved (${range}d)</span><span><i style="background:${ORANGE}"></i>Pending now</span></div><div class="chart-box"><canvas id="c1"></canvas></div></div>
        <div class="card"><h2>Average resolution time (days), by advisor</h2><div class="chart-box"><canvas id="c2"></canvas></div></div>
      </div>
      <div class="card mt"><h2>Advisor scorecard</h2><div class="table-wrap"><table><thead><tr><th>Advisor</th><th>Team</th><th class="num">Customers</th><th class="num">Cases handled</th><th class="num">Resolved</th>
        <th class="num">Avg. resolution (days)</th><th class="num">Pending</th><th class="num">Overdue follow-ups</th><th class="num">Tasks done with AI</th></tr></thead><tbody>
        ${rows.sort((x, y) => y.resolved - x.resolved).map((r) => `<tr><td>${esc(r.a.name)}</td><td>${esc(r.a.team)}</td><td class="num">${r.customers}</td><td class="num">${r.handled}</td><td class="num">${r.resolved}</td>
          <td class="num">${r.avgRes == null ? '–' : r.avgRes.toFixed(1)}</td><td class="num">${r.pending}</td><td class="num">${r.overdue ? `<span class="badge b-overdue">${r.overdue}</span>` : 0}</td><td class="num">${pct(r.aiShare)}</td></tr>`).join('')}
      </tbody></table></div></div>`;
    $('#range').onchange = (e) => { S.prodRange = +e.target.value; save(); render(); };
    chartDefaults();
    const names = rows.map((r) => r.a.name.split(' ')[0]);
    charts.push(new Chart($('#c1'), { type: 'bar', data: { labels: names, datasets: [barDs('Resolved', rows.map((r) => r.resolved), BLUE), barDs('Pending', rows.map((r) => r.pending), ORANGE)] }, options: barOpts() }));
    const byRes = rows.filter((r) => r.avgRes != null).sort((x, y) => x.avgRes - y.avgRes);
    charts.push(new Chart($('#c2'), { type: 'bar', data: { labels: byRes.map((r) => r.a.name), datasets: [barDs('Avg. days', byRes.map((r) => +r.avgRes.toFixed(1)), BLUE)] },
      options: barOpts({ indexAxis: 'y', y: { grid: { display: false } } }) }));
    charts[1].options.scales = { x: { beginAtZero: true, grid: { color: GRID }, border: { display: false } }, y: { grid: { display: false } } }; charts[1].update();
  }

  // ---------------- AI impact dashboard ----------------
  function viewImpact(v) {
    const acts = S.activities;
    const tasks = Object.keys(TASK_MINUTES);
    const avg = (arr) => (arr.length ? arr.reduce((s, a) => s + a.minutes, 0) / arr.length : 0);
    const per = tasks.map((t) => ({ t, manual: avg(acts.filter((a) => a.task === t && a.mode === 'Manual')), ai: avg(acts.filter((a) => a.task === t && a.mode === 'AI-assisted')) }));
    const aiActs = acts.filter((a) => a.mode === 'AI-assisted');
    const manualAvgByTask = Object.fromEntries(per.map((p) => [p.t, p.manual]));
    const savedMin = aiActs.reduce((s, a) => s + Math.max(0, manualAvgByTask[a.task] - a.minutes), 0);
    const rollout = new Date(S.aiRollout);
    const before = S.cases.filter((c) => c.resolvedAt && !c.aiAssisted), after = S.cases.filter((c) => c.resolvedAt && c.aiAssisted);
    const avgRes = (arr) => (arr.length ? arr.reduce((s, c) => s + daysBetween(c.openedAt, c.resolvedAt), 0) / arr.length : 0);
    const rb = avgRes(before), ra = avgRes(after);
    const totManual = per.reduce((s, p) => s + p.manual, 0), totAi = per.reduce((s, p) => s + p.ai, 0);
    // Weekly: hours saved + cases resolved per advisor-week
    const weeks = {};
    acts.forEach((a) => { const d = new Date(a.date); const k = new Date(d - ((d.getDay() + 6) % 7) * DAY).toISOString().slice(0, 10); (weeks[k] = weeks[k] || { saved: 0, tasks: 0 }); weeks[k].tasks++; if (a.mode === 'AI-assisted') weeks[k].saved += Math.max(0, manualAvgByTask[a.task] - a.minutes); });
    const thisWeek = new Date(Date.now() - ((new Date().getDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
    const wk = Object.keys(weeks).sort().filter((w) => w < thisWeek); // complete weeks only
    const live = acts.filter((a) => a.live).length;

    v.innerHTML = `<p class="lead">Compares the same tasks done manually (before AI was switched on, ${rollout.toLocaleDateString('en-GB')}) with AI-assisted work since then. Times come from the activity log; actions you take in this app are added live.</p>
      <div class="grid g4">
        ${tile('Time per customer review', `${Math.round(totManual)} → ${Math.round(totAi)} min`, `<span class="delta-good">${pct(1 - totAi / totManual)} faster</span> (all 4 tasks)`)}
        ${tile('Total time saved', (savedMin / 60).toFixed(0) + ' h', `across ${aiActs.length.toLocaleString()} AI-assisted tasks`)}
        ${tile('Avg. case resolution', `${rb.toFixed(1)} → ${ra.toFixed(1)} days`, `<span class="delta-good">${pct(1 - ra / rb)} quicker</span>`)}
        ${tile('Equivalent capacity', '+' + (savedMin / 60 / 8).toFixed(0) + ' advisor-days', live ? `${live} task(s) logged live from this app` : 'try the app to add live tasks')}
      </div>
      <div class="grid g2 mt">
        <div class="card"><h2>Average minutes per task: manual vs AI-assisted</h2><div class="legend"><span><i style="background:${ORANGE}"></i>Manual</span><span><i style="background:${BLUE}"></i>AI-assisted</span></div><div class="chart-box"><canvas id="i1"></canvas></div></div>
        <div class="card"><h2>Hours saved per week (complete weeks)</h2><div class="legend"><span>Dashed line = AI switched on</span></div><div class="chart-box"><canvas id="i2"></canvas></div></div>
      </div>
      <div class="card mt"><h2>Task comparison</h2><div class="table-wrap"><table><thead><tr><th>Task</th><th class="num">Manual (min)</th><th class="num">AI-assisted (min)</th><th class="num">Saved per task</th><th class="num">Faster by</th><th class="num">AI-assisted tasks</th></tr></thead><tbody>
        ${per.map((p) => `<tr><td>${p.t}</td><td class="num">${p.manual.toFixed(1)}</td><td class="num">${p.ai.toFixed(1)}</td><td class="num">${(p.manual - p.ai).toFixed(1)} min</td><td class="num">${pct(1 - p.ai / p.manual)}</td><td class="num">${aiActs.filter((a) => a.task === p.t).length}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="small muted" style="margin:10px 0 0">Method: average handling time per task before AI vs after AI, from the activity log. Time saved = manual average minus actual AI-assisted time, summed over AI-assisted tasks. In a real rollout, times come from system timestamps and a pilot group vs control group.</p></div>`;
    chartDefaults();
    charts.push(new Chart($('#i1'), { type: 'bar', data: { labels: tasks, datasets: [barDs('Manual', per.map((p) => +p.manual.toFixed(1)), ORANGE), barDs('AI-assisted', per.map((p) => +p.ai.toFixed(1)), BLUE)] },
      options: barOpts({ tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.parsed.y} min` } } }) }));
    const rollIdx = wk.findIndex((w) => new Date(w) >= new Date(rollout - 6 * DAY));
    charts.push(new Chart($('#i2'), { type: 'line', data: { labels: wk.map((w) => new Date(w).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })), datasets: [{ label: 'Hours saved', data: wk.map((w) => +(weeks[w].saved / 60).toFixed(1)), borderColor: BLUE, backgroundColor: BLUE, borderWidth: 2, pointRadius: 3, pointHoverRadius: 5, tension: 0 }] },
      options: { ...barOpts({ tooltip: { callbacks: { label: (c) => ` ${c.parsed.y} hours saved` } } }) },
      plugins: [{ id: 'rollout', afterDraw(ch) { if (rollIdx < 0) return; const x = ch.scales.x.getPixelForValue(rollIdx); const { top, bottom } = ch.chartArea; const g = ch.ctx; g.save(); g.setLineDash([4, 4]); g.strokeStyle = '#8a8f98'; g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.setLineDash([]); g.fillStyle = '#666'; g.font = '11px sans-serif'; g.fillText('AI on', x + 4, top + 10); g.restore(); } }] }));
  }

  // ---------------- Settings ----------------
  function viewSettings(v) {
    const k = window.AI.getKey();
    v.innerHTML = `<div class="grid g2">
      <div class="card"><h2>AI mode</h2>
        <p class="muted" style="line-height:1.55">By default the app uses a <b>built-in demo assistant</b>. It answers from the report analysis and drafts messages from templates, and needs no API key. To use <b>Claude</b> for free-form answers and drafts, paste an Anthropic API key below.</p>
        <label class="f">Anthropic API key<input id="key" type="password" placeholder="sk-ant-…" value="${esc(k)}"></label>
        <div class="row mt"><button class="primary" id="saveKey">Save key</button>${k ? '<button id="delKey">Remove key</button>' : ''}</div>
        <div class="note mt">The key is stored only in this browser (localStorage) and sent only to api.anthropic.com. Calling the API from a browser is fine for a demo. In production, calls go through a backend so the key is never in the browser. Only the masked analysis is sent; names, PAN, phone and address are not.</div>
      </div>
      <div class="card"><h2>Demo data</h2>
        <p class="muted" style="line-height:1.55">All customers, cases and reports are synthetic. Your changes are saved in this browser only, and nothing is uploaded to a server.</p>
        <button id="reset">Reset demo data</button>
        <h2 class="mt">How it works</h2>
        <ol class="small" style="line-height:1.7;padding-left:18px;margin:0">
          <li>The PDF is read in the browser (pdf.js). The file never leaves your computer.</li>
          <li>Identifiers (name, PAN, phone, address) are masked.</li>
          <li>Accounts are extracted, and metrics (utilisation, DPD, enquiries) are calculated in code, not by the AI.</li>
          <li>Rules flag possible errors and attention areas, each with its source line.</li>
          <li>The AI explains the findings and drafts messages from the masked results.</li>
        </ol>
      </div></div>`;
    $('#saveKey').onclick = () => { window.AI.setKey($('#key').value.trim()); toast('Saved'); render(); };
    if ($('#delKey')) $('#delKey').onclick = () => { window.AI.setKey(''); toast('Key removed'); render(); };
    $('#reset').onclick = (e) => {
      if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = 'Click again to confirm reset'; return; }
      try { localStorage.removeItem(STORE); } catch (err) {} S = null; load(); initUser(); toast('Demo data reset'); render();
    };
  }

  // ---------------- Boot ----------------
  load(); initUser();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#drawer').classList.contains('open')) closeDrawer(); });
  $('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
  window.addEventListener('hashchange', render);
  render();
})();
