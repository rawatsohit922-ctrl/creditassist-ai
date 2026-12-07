// AI layer.
// Demo mode (default): built-in assistant that answers from the analysis and drafts messages from templates.
// Claude mode (optional): if the advisor adds an Anthropic API key in Settings, questions and drafts go to Claude,
// with only the MASKED analysis (no name, PAN, phone or address) as context.
(function () {
  const { fmt, pct } = window.Analyzer;
  const KEY = 'creditassist.apiKey';
  const MODEL = 'claude-sonnet-5-5';

  const getKey = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const setKey = (k) => { try { k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY); } catch (e) {} };

  function firstName(c) { return (c && c.name ? c.name.split(' ')[0] : 'there'); }

  function maskedContext(an) {
    if (!an) return 'No credit report has been analysed for this customer yet.';
    const { name, ...rest } = an;
    return JSON.stringify({ ...rest, accounts: an.accounts.map(({ accountNo, ...a }) => ({ ...a, accountNo: 'XX**' })) });
  }

  async function callClaude(system, messages) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': getKey(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 900, system, messages }),
    });
    if (!res.ok) throw new Error('Claude API error ' + res.status + ': ' + (await res.text()).slice(0, 200));
    const data = await res.json();
    return data.content.map((b) => b.text || '').join('');
  }

  // ---------- Message drafts ----------
  function issuesLine(an) {
    if (!an) return 'your credit profile';
    const items = [];
    if (an.errors.length) items.push(`${an.errors.length} item(s) on your report that look incorrect`);
    if (an.metrics.utilisation != null && an.metrics.utilisation > 0.3) items.push(`credit card usage at ${pct(an.metrics.utilisation)} of your limit`);
    if (an.metrics.maxDpd > 0) items.push(`${an.metrics.late12} late payment(s) in the last year`);
    if (an.metrics.enquiries6m > 3) items.push(`${an.metrics.enquiries6m} recent credit applications`);
    return items.length ? items.join(', ') : 'a healthy profile with no major issues';
  }

  function draft(kind, cust, an, advisor) {
    const fn = firstName(cust);
    const recs = an ? an.recommendations.slice(0, 3) : [];
    const stepsText = recs.map((r, i) => `${i + 1}. ${r.title}`).join('\n');
    if (kind === 'email') {
      return `Subject: Your credit report review and next steps\n\nDear ${fn},\n\nThank you for sharing your credit report. I have reviewed it and found ${issuesLine(an)}.\n\n` +
        (recs.length ? `Here is what I suggest we work on:\n${stepsText}\n\n` : '') +
        `I would like to walk you through these on a short call. Please let me know a time that suits you this week.\n\nBest regards,\n${advisor ? advisor.name : 'Your Credit Advisor'}\nCreditAssist`;
    }
    if (kind === 'whatsapp') {
      return `Hi ${fn}, this is ${advisor ? advisor.name.split(' ')[0] : 'your advisor'} from CreditAssist. I've reviewed your credit report. ` +
        `Key points: ${issuesLine(an)}. ` + (recs[0] ? `First step: ${recs[0].title.toLowerCase()}. ` : '') + `Can we speak for 10 minutes today or tomorrow?`;
    }
    // follow-up
    return `Hi ${fn}, just following up on our discussion about your credit report. ` +
      (recs[0] ? `Have you been able to ${recs[0].steps[0].charAt(0).toLowerCase() + recs[0].steps[0].slice(1).replace(/\.$/, '')}? ` : '') +
      `Let me know if you need any help or documents from my side.\n\nRegards,\n${advisor ? advisor.name : 'Your Credit Advisor'}`;
  }

  // ---------- Built-in (demo) assistant ----------
  function localAnswer(q, cust, an, advisor) {
    const s = q.toLowerCase();
    if (/whatsapp|wa msg/.test(s)) return { text: draft('whatsapp', cust, an, advisor), draft: 'WhatsApp' };
    if (/follow.?up/.test(s)) return { text: draft('followup', cust, an, advisor), draft: 'Follow-up' };
    if (/email|mail/.test(s)) return { text: draft('email', cust, an, advisor), draft: 'Email' };
    if (!an) return { text: `I don't have a credit report for ${cust.name} yet. Go to **Report Analysis**, upload their PDF (or use a sample), and then ask me again. I can still draft a general message: try "draft a WhatsApp message".` };
    const m = an.metrics;
    if (/utili[sz]|card usage|limit/.test(s)) {
      if (m.utilisation == null) return { text: 'There are no active credit cards on this report, so utilisation does not apply.' };
      return { text: `Card utilisation is **${pct(m.utilisation)}** of a combined limit of ${fmt(m.cardLimit)}. ${m.utilisation > 0.3 ? 'That is above the 30% guideline. ' + (an.recommendations.find((r) => /utilisation/.test(r.title)) || {}).why : 'That is within the healthy range (under 30%).'}` };
    }
    if (/late|dpd|delay|missed/.test(s)) return { text: m.maxDpd ? `There are **${m.late12} late payment(s)** in the last 12 months, the worst being **${m.maxDpd} days** past due. ${(an.attention.find((a) => a.id === 'dpd') || {}).detail || ''}` : 'No late payments in the last 12 months.' };
    if (/error|wrong|dispute|mistake|incorrect/.test(s)) return { text: an.errors.length ? `I found **${an.errors.length} possible error(s)**:\n` + an.errors.map((e) => `- **${e.title}** (${e.ref}): ${e.detail}`).join('\n') + '\n\nSuggested action: raise a dispute with the bureau after confirming with the customer.' : 'I did not find any obvious errors on this report.' };
    if (/enquir|inquir|application/.test(s)) return { text: `${m.enquiries6m} enquiries in the last 6 months. ${m.enquiries6m > 3 ? 'That is high; advise pausing new applications for 6 months.' : 'That is within a normal range.'}` };
    if (/improve|score|increase|raise|next step|what should|discuss|plan|recommend/.test(s)) return { text: `To improve ${firstName(cust)}'s score, I'd discuss these in order:\n` + an.recommendations.map((r, i) => `${i + 1}. **${r.title}** (${r.priority}): ${r.why}`).join('\n') };
    if (/summar|overview|tell me|explain|how is|profile/.test(s)) return { text: summary(cust, an) };
    if (/loan|eligib|approve/.test(s)) return { text: `Based on the report: score ${an.score || 'n/a'}, attention level **${an.attentionLevel}**. ${an.attentionLevel === 'High' ? 'New loan approval is likely to be difficult until the high-priority items are fixed.' : an.attentionLevel === 'Medium' ? 'Approval is possible, but fixing the flagged items first should improve the rate offered.' : 'The profile looks strong for new credit.'} The final decision is the lender's, based on its own policy.` };
    return { text: summary(cust, an) + '\n\nYou can ask me about utilisation, late payments, errors, enquiries, how to improve the score, or ask me to draft an email, WhatsApp message or follow-up.' };
  }

  function summary(cust, an) {
    const m = an.metrics;
    return `**${cust.name}**: score ${an.score || 'n/a'}, attention level **${an.attentionLevel}**. ${m.accounts} accounts, total balance ${fmt(m.totalBalance)}` +
      (m.utilisation != null ? `, card utilisation ${pct(m.utilisation)}` : '') + `, ${m.late12} late payment(s) in 12 months, ${m.enquiries6m} enquiries in 6 months.` +
      (an.errors.length ? ` **${an.errors.length} possible report error(s)** found.` : '') +
      (an.positives.length ? `\n\nPositives: ${an.positives.join(' ')}` : '');
  }

  async function ask(q, history, cust, an, advisor) {
    if (!getKey()) return { ...localAnswer(q, cust, an, advisor), source: 'Demo assistant' };
    const system = `You are CreditAssist AI, helping a credit advisor in India. Be concise and practical. Use only the facts in the analysis JSON; never invent numbers. ` +
      `If asked to draft an email/WhatsApp/follow-up, write it ready to send, addressed to "${firstName(cust)}" and signed by "${advisor ? advisor.name : 'Your Credit Advisor'}". ` +
      `Never promise approval; lending decisions belong to the lender.\n\nMasked credit analysis:\n${maskedContext(an)}`;
    const msgs = history.slice(-8).map((h) => ({ role: h.role, content: h.text })).concat([{ role: 'user', content: q }]);
    const text = await callClaude(system, msgs);
    const d = /whatsapp/i.test(q) ? 'WhatsApp' : /follow.?up/i.test(q) ? 'Follow-up' : /email|mail/i.test(q) ? 'Email' : null;
    return { text, draft: d, source: 'Claude' };
  }

  async function explainWithClaude(an) {
    const system = 'You are a credit advisor assistant in India. Explain the issues in plain language for the advisor in under 150 words, then list 3 talking points for the customer. Use only facts in the JSON.';
    return callClaude(system, [{ role: 'user', content: maskedContext(an) }]);
  }

  // For report layouts the rule-based parser doesn't know: Claude reads the MASKED text and returns structured JSON.
  async function extractWithClaude(maskedText) {
    const system = 'Extract data from an Indian consumer credit report. Return ONLY JSON, no prose: ' +
      '{"score":int|null,"reportDate":"YYYY-MM-DD"|null,"totalAccounts":int|null,"totalBalance":int|null,' +
      '"accounts":[{"lender":str,"type":str,"accountNo":str,"limit":int|null,"balance":int|null,"opened":"YYYY-MM-DD"|null,"status":str,"dpd":[int, latest month first]}],' +
      '"enquiries":[{"date":"YYYY-MM-DD","lender":str,"type":str}]}. Copy values exactly; use null when a value is missing; never guess.';
    const raw = await callClaude(system, [{ role: 'user', content: maskedText.slice(0, 60000) }]);
    const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const d = (x) => (x ? new Date(x) : null);
    return {
      reportDate: d(j.reportDate) || new Date(), name: null, score: j.score, totalAccounts: j.totalAccounts, totalBalance: j.totalBalance,
      accounts: (j.accounts || []).map((a, i) => ({ ...a, n: i + 1, opened: d(a.opened), dpd: a.dpd || [], limit: a.limit || 0, balance: a.balance || 0 })),
      enquiries: (j.enquiries || []).filter((e) => e.date).map((e) => ({ ...e, date: d(e.date) })),
    };
  }

  window.AI = { extractWithClaude, ask, draft, getKey, setKey, explainWithClaude, MODEL };
})();
