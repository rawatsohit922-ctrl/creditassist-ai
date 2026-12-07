// Seed data for the demo. Everything here is synthetic.
// Dates are generated relative to today so the demo always looks current.
(function () {
  const DAY = 86400000;

  function rng(seed) { // mulberry32, deterministic
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const ADVISORS = [
    { id: 'A1', name: 'Ananya Rao', team: 'Mumbai' },
    { id: 'A2', name: 'Karan Mehta', team: 'Mumbai' },
    { id: 'A3', name: 'Sneha Iyer', team: 'Bengaluru' },
    { id: 'A4', name: 'Vikram Singh', team: 'Delhi' },
    { id: 'A5', name: 'Farah Khan', team: 'Pune' },
  ];

  const FIRST = ['Aarav', 'Diya', 'Rohan', 'Isha', 'Kabir', 'Meera', 'Arjun', 'Sara', 'Dev', 'Ira', 'Nikhil', 'Pooja',
    'Siddharth', 'Tara', 'Yash', 'Zoya', 'Manish', 'Ritu', 'Aditya', 'Kavya', 'Harsh', 'Nisha', 'Rahul', 'Divya',
    'Amit', 'Leela', 'Varun', 'Simran', 'Gaurav', 'Anjali', 'Rajat', 'Mira', 'Tanvi', 'Om', 'Esha', 'Kunal'];
  const LAST = ['Sharma', 'Iyer', 'Patel', 'Reddy', 'Das', 'Gupta', 'Nair', 'Singh', 'Rao', 'Bose', 'Joshi', 'Shah'];
  const CITIES = ['Mumbai', 'Pune', 'Bengaluru', 'Chennai', 'Delhi', 'Hyderabad'];
  const CASE_TYPES = ['Score improvement', 'Report dispute', 'Loan eligibility', 'Card limit review', 'Debt restructuring'];
  const STATUSES = ['New', 'In Progress', 'Waiting on Customer', 'Resolved'];

  // Minutes per task, manual vs AI-assisted (used for seed activity + AI impact baseline)
  const TASK_MINUTES = {
    'Report analysis': { manual: 18, ai: 5 },
    'Recommendations': { manual: 12, ai: 3 },
    'Customer message': { manual: 8, ai: 2 },
    'Case update': { manual: 5, ai: 3 },
  };

  function seed() {
    const r = rng(20261207);
    const pick = (a) => a[Math.floor(r() * a.length)];
    const now = Date.now();
    const today = new Date(new Date().toDateString()).getTime();
    const AI_ROLLOUT = today - 45 * DAY; // AI tool switched on 45 days ago
    const iso = (t) => new Date(t).toISOString();

    const customers = [
      { id: 'CU001', name: 'Priya Menon', city: 'Bengaluru', score: 742, sample: 'priya-menon' },
      { id: 'CU002', name: 'Rahul Verma', city: 'Pune', score: 611, sample: 'rahul-verma' },
      { id: 'CU003', name: 'Neha Kapoor', city: 'Mumbai', score: 705, sample: 'neha-kapoor' },
    ];
    for (let i = 4; i <= 40; i++) {
      customers.push({
        id: 'CU' + String(i).padStart(3, '0'),
        name: FIRST[(i * 7) % FIRST.length] + ' ' + pick(LAST),
        city: pick(CITIES),
        score: Math.round(560 + r() * 290),
      });
    }
    customers.forEach((c, i) => {
      c.advisorId = i < 3 ? 'A1' : ADVISORS[Math.floor(r() * ADVISORS.length)].id;
      c.phone = '98' + String(Math.floor(10000000 + r() * 89999999));
      c.email = c.name.toLowerCase().replace(/\s+/g, '.') + '@example.com';
      c.createdAt = iso(now - (20 + Math.floor(r() * 100)) * DAY);
    });

    // Advisor skill factor -> different performance in the dashboard
    const speed = { A1: 0.8, A2: 1.0, A3: 0.9, A4: 1.3, A5: 1.1 };

    const cases = [];
    let n = 1;
    customers.forEach((c) => {
      const k = c.sample ? 1 : 1 + Math.floor(r() * 2);
      for (let j = 0; j < k; j++) {
        const opened = c.sample ? now - (2 + j) * DAY : now - Math.floor(r() * 90) * DAY;
        const ai = opened >= AI_ROLLOUT ? r() < 0.85 : false;
        const baseDays = ai ? 3.2 : 6.5;
        const resDays = Math.max(0.5, baseDays * speed[c.advisorId] * (0.5 + r()));
        const resolvedAt = opened + resDays * DAY;
        const isResolved = !c.sample && resolvedAt < now && r() < 0.9;
        let status = 'Resolved';
        if (!isResolved) status = c.sample ? 'New' : pick(STATUSES.slice(0, 3));
        const fu = today + Math.round(-5 + r() * 12) * DAY;
        cases.push({
          id: 'CS' + String(n++).padStart(4, '0'),
          customerId: c.id,
          advisorId: c.advisorId,
          type: c.sample ? (c.id === 'CU003' ? 'Report dispute' : c.id === 'CU002' ? 'Debt restructuring' : 'Score improvement') : pick(CASE_TYPES),
          status,
          priority: pick(['Low', 'Medium', 'Medium', 'High']),
          openedAt: iso(opened),
          resolvedAt: status === 'Resolved' ? iso(resolvedAt) : null,
          followUpDate: status === 'Resolved' ? null : new Date(fu).toISOString().slice(0, 10),
          aiAssisted: ai || !!c.sample,
          notes: [{ at: iso(opened), text: 'Case opened.' }],
        });
      }
    });

    // Activity log: one row per task done, used by the AI Impact dashboard
    const activities = [];
    for (let d = 89; d >= 0; d--) {
      const day = today - d * DAY;
      const wd = new Date(day).getDay();
      if (wd === 0 || wd === 6) continue;
      ADVISORS.forEach((a) => {
        const tasks = 4 + Math.floor(r() * 4);
        for (let t = 0; t < tasks; t++) {
          const task = pick(Object.keys(TASK_MINUTES));
          const ai = day >= AI_ROLLOUT && r() < 0.85;
          const base = TASK_MINUTES[task][ai ? 'ai' : 'manual'];
          activities.push({
            advisorId: a.id, task, mode: ai ? 'AI-assisted' : 'Manual',
            minutes: Math.max(1, Math.round(base * speed[a.id] * (0.7 + r() * 0.6))),
            date: new Date(day).toISOString().slice(0, 10),
          });
        }
      });
    }

    return { version: 3, advisors: ADVISORS, customers, cases, activities, analyses: {}, chats: {}, aiRollout: iso(AI_ROLLOUT) };
  }

  window.SEED = { seed, TASK_MINUTES, CASE_TYPES, STATUSES, DAY };
})();
