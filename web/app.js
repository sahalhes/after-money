/* pnp-world-sim: page logic.
 * Turns a run from engine.js into a plain-language story: chapters, a picture of
 * 240 people, a five-year ribbon, and a few numbers. No dependencies.
 */
(() => {
  "use strict";

  const E = window.PnpEngine;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "style") node.style.cssText = v;
        else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
    return node;
  }

  // ------------------------------------------------------------------ words

  const FONT = getComputedStyle(document.body).fontFamily;
  const COLORS = {
    text: cssVar("--text"), muted: cssVar("--muted"), faint: cssVar("--faint"),
    grid: "#232323", bad: "#f0706a", violet: "#b79cf5",
  };

  // Ways of paying, indexed by the code the engine stores per person (0 = bought nothing).
  const PAY = [
    { key: null, label: "Bought nothing", color: cssVar("--pay-none") },
    { key: "share_digital_fiat", label: "Card or bank", color: cssVar("--pay-card") },
    { key: "share_cash_fiat", label: "Cash", color: cssVar("--pay-cash") },
    { key: "share_barter", label: "Swapping goods", color: cssVar("--pay-swap") },
    { key: "share_silver", label: "Silver", color: cssVar("--pay-silver") },
    { key: "share_gold", label: "Gold", color: cssVar("--pay-gold") },
  ];
  const STACK = [1, 2, 3, 4, 5];        // bottom to top in every stacked picture
  const GRID_ORDER = [1, 2, 3, 4, 5, 0];

  const REGION = {
    metro: { name: "Big city", short: "City" },
    agri: { name: "Farmland", short: "Farms" },
    industrial: { name: "Factory towns", short: "Factories" },
    coastal: { name: "Port towns", short: "Ports" },
    mining: { name: "Mining country", short: "Mines" },
  };

  const SCENARIOS = {
    baseline_collapse: {
      name: "Sudden shock",
      blurb: "The breakthrough is published for everyone at once. This is the reference run.",
    },
    quiet_state_exploit: {
      name: "Secret break-ins first",
      blurb: "Someone uses the method in secret for 18 weeks before it leaks. Everything happens later, and the locks are already broken on the day the world finds out.",
    },
    hyperinflation_bailout: {
      name: "Print as much as it takes",
      blurb: "Central banks flood the system with new money. Prices climb faster. The ending is the same.",
    },
    fast_assay_recovery: {
      name: "Ready for coins",
      blurb: "More people already own silver and gold, and coin-testing shops appear fast. Recovery comes months sooner.",
    },
    high_barter_resilience: {
      name: "Hardly any coins",
      blurb: "Few people own silver or gold, and swap markets organise quickly. A bit more is paid for by swapping, and the slump is a little deeper.",
    },
  };

  const CHAPTERS = [
    { id: "normal", name: "Normal life" },
    { id: "breakthrough", name: "The breakthrough" },
    { id: "locks", name: "The locks break" },
    { id: "panic", name: "Trust collapses" },
    { id: "newnormal", name: "A new normal" },
  ];

  const speedWords = (t) => (t < 0.2 ? "very slowly" : t < 0.4 ? "slowly" : t < 0.6 ? "at a steady pace" : t < 0.8 ? "quickly" : "very quickly");
  const three = (a, b, c) => (t) => (t < 0.34 ? a : t < 0.67 ? b : c);

  const CONTROL_GROUPS = [
    {
      title: "When things happen",
      controls: [
        { key: "pnp_breakthrough_week", min: 4, max: 60, step: 1,
          label: "When does the breakthrough happen?",
          help: "Moves the whole story earlier or later.",
          show: (v) => `week ${v}`, ends: ["sooner", "later"] },
        { key: "covert_delay_weeks", min: 0, max: 40, step: 1,
          label: "How long is it kept secret?",
          help: "Someone uses the method in secret first and quietly takes money from banks. With a long secret, the locks are already broken on the day the world finds out.",
          show: (v) => (v === 0 ? "published at once" : `${v} weeks`), ends: ["no secret", "40 weeks"] },
        { key: "solver_midpoint_delay", min: 4, max: 30, step: 1,
          label: "How long until the cracking tools are fast enough?",
          help: "The first tools are slow. This is how long they take to break the main lock once the method is public. Time spent improving them in secret counts.",
          show: (v, t, cfg) => {
            const w = E.weeksUntilLocksBreak({ ...cfg, solver_midpoint_delay: v });
            return w == null ? "never" : w === 0 ? "ready on day one" : `about ${plural(w, "week")}`;
          },
          ends: ["days", "half a year"] },
      ],
    },
    {
      title: "What replaces money",
      controls: [
        { key: "initial_metal_adoption", min: 0.05, max: 0.70, step: 0.01,
          label: "How many people already have savings in silver or gold?",
          help: "More coin owners means a shallower slump.",
          show: (v) => `${Math.round(v * 100)} in 100`, ends: ["few", "most"] },
        { key: "assay_guild_speed", min: 0.03, max: 0.35, step: 0.01,
          label: "How quickly do coin-testing shops appear?",
          help: "Shops that test and stamp metal, so a stranger can trust a coin. The faster they appear, the sooner trade recovers.",
          show: (v, t) => speedWords(t), ends: ["slowly", "quickly"] },
        { key: "barter_network_adaptability", min: 0.03, max: 0.35, step: 0.01,
          label: "How quickly do swap markets get organised?",
          help: "Local markets and tally books that make swapping goods easier. If they are slow to appear, less ends up being paid for by swapping.",
          show: (v, t) => speedWords(t), ends: ["slowly", "quickly"] },
      ],
    },
    {
      title: "Five settings that barely change the outcome",
      folded: true,
      note: "Each was tested from its lowest to its highest value. The depth of the slump and the final mix moved by a couple of points at most, about the same as luck.",
      controls: [
        { key: "cb_money_printing", min: 0, max: 1, step: 0.05,
          label: "How much money do central banks print?",
          help: "Changes how fast the old money loses value: prices are roughly 40 times higher after a year with no printing, and thousands of times higher with the most. It does not change what replaces money.",
          show: (v, t) => (t < 0.05 ? "none" : t < 0.35 ? "a little" : t < 0.65 ? "a fair amount" : t < 0.9 ? "a lot" : "the most"), ends: ["none", "the most"] },
        { key: "bank_freeze_severity", min: 0.1, max: 1, step: 0.05,
          label: "How strictly do banks limit withdrawals?",
          help: "Stricter limits leave more people unable to pay for a few weeks.",
          show: (v, t) => three("loosely", "firmly", "very strictly")(t), ends: ["loosely", "strictly"] },
        { key: "trust_contagion_strength", min: 0.1, max: 0.8, step: 0.02,
          label: "How much do people copy their neighbours?",
          help: "Everyone is hit by the same failed payments and price jumps at the same time, so copying neighbours adds almost nothing here.",
          show: (v, t) => three("a little", "somewhat", "a lot")(t), ends: ["a little", "a lot"] },
        { key: "pqc_readiness", min: 0, max: 0.9, step: 0.05,
          label: "How many banks already use newer locks?",
          help: "Newer, so-called post-quantum locks last a few weeks longer. With nearly every bank on them the collapse starts about a month later. They break too.",
          show: (v) => `${Math.round(v * 100)} in 100`, ends: ["none", "nearly all"] },
        { key: "gold_hoarding_intensity", min: 0.1, max: 0.95, step: 0.05,
          label: "How tightly do people hold on to their gold?",
          help: "Hoarders pay with silver or swap instead. The overall mix barely moves.",
          show: (v, t) => three("loosely", "fairly tightly", "very tightly")(t), ends: ["loosely", "tightly"] },
      ],
    },
  ];
  const ALL_CONTROLS = CONTROL_GROUPS.flatMap((g) => g.controls);

  // ---------------------------------------------------------------- numbers

  const WEEKS_PER_MONTH = 52 / 12;
  const monthOf = (week) => Math.round(week / WEEKS_PER_MONTH);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const inHundred = (x) => `${Math.round(x * 100)} in 100`;
  const fiatShare = (s) => s.share_digital_fiat + s.share_cash_fiat;

  function whenShort(week) {
    if (week == null) return "Not reached";
    if (week <= 0) return "Start";
    const m = monthOf(week);
    return m < 1 ? `Week ${week}` : `Month ${m}`;
  }

  function elapsed(week) {
    if (week <= 0) return "the start";
    const m = monthOf(week);
    if (m < 1) return `${plural(week, "week")} in`;
    if (m < 12) return `${plural(m, "month")} in`;
    const y = Math.floor(m / 12), r = m % 12;
    return `${plural(y, "year")}${r ? ` ${plural(r, "month")}` : ""} in`;
  }

  function times(x) {
    if (x < 9.95) return `${x.toFixed(1)}×`;
    if (x < 1e6) return `${Math.round(x).toLocaleString("en")}×`;
    if (x < 1e9) return `${(x / 1e6).toFixed(x < 1e7 ? 1 : 0)} million×`;
    return "over a billion×";
  }

  // ------------------------------------------------------------------ state

  const VIEWS = ["story", "scenarios", "assumptions", "charts", "about"];
  const state = {
    presetKey: "baseline_collapse",
    cfg: { ...E.PRESETS.baseline_collapse },
    run: null,
    week: 0,
    playing: false,
    timer: null,
    pauseAtChapters: true,
    view: "story",
    compare: {},
    compareBusy: false,
  };

  const lastWeek = () => state.run.snapshots.length - 1;

  function isPresetDefault(cfg, key) {
    const p = E.PRESETS[key];
    return Object.keys(p).every((k) => k === "seed" || p[k] === cfg[k]);
  }

  /** Everything the page derives from a finished run. */
  function derive(run) {
    const n = run.snapshots.length;
    const starts = run.summary.stages.map((s) => s.start);
    run.chapters = CHAPTERS.map((c, i) => ({ ...c, index: i, start: starts[i], reached: starts[i] != null }));
    run.chapters.forEach((c, i) => {
      const next = run.chapters.slice(i + 1).find((x) => x.reached);
      c.end = next ? next.start : n;
    });

    run.byRegion = {};
    for (const r of run.regions) run.byRegion[r.id] = [];
    for (const p of run.people) run.byRegion[p.region].push(p.id);

    // Four-week average of buying and selling, so one noisy week does not jump out.
    run.gdp4 = run.snapshots.map((_, i) => {
      let s = 0, c = 0;
      for (let j = Math.max(0, i - 3); j <= i; j++) { s += run.snapshots[j].real_gdp_index; c++; }
      return s / c;
    });

    run.moments = [];
    for (const ev of run.events) {
      const copy = momentCopy(ev, run);
      if (copy) run.moments.push({ week: ev.week, title: copy[0], detail: copy[1] });
    }
    const settled = run.chapters[4];
    if (settled.reached) {
      run.moments.push({
        week: settled.start,
        title: "Trade settles into a new normal",
        detail: `Buying and selling is back to about ${Math.round(run.gdp4[settled.start])}% of normal.`,
      });
    }
    run.moments.sort((a, b) => a.week - b.week);
    return run;
  }

  function chapterAt(week) {
    let cur = state.run.chapters[0];
    for (const c of state.run.chapters) if (c.reached && c.start <= week) cur = c;
    return cur;
  }

  function chapterCopy(ch, run) {
    const cfg = run.cfg, s = run.summary;
    const secret = cfg.covert_delay_weeks > 0;
    switch (ch.id) {
      case "normal":
        return {
          title: "Normal life",
          body: "Almost everything is paid for by card, phone or bank transfer. Every one of those payments is protected by a digital lock: a maths puzzle so hard that no computer could crack it in a lifetime.",
          look: "Nearly every square is blue. People pay by card or bank.",
        };
      case "breakthrough":
        if (secret) {
          return {
            title: "A secret breakthrough",
            body: `Someone finds a fast way to solve exactly that kind of puzzle and keeps it secret for ${cfg.covert_delay_weeks} weeks. They quietly open bank locks and money goes missing. Nobody outside knows why.`,
            look: "Still mostly blue. Balances are quietly shrinking.",
          };
        }
        return {
          title: "The breakthrough",
          body: "A researcher publishes a fast way to solve exactly that kind of puzzle. That is what a practical P = NP result would mean. The first tools built on it are slow, so for a few weeks nothing seems to change.",
          look: "Still blue. Nothing has changed yet.",
        };
      case "locks": {
        const alreadyBroken = secret && s.week_locks_broken != null && s.week_public >= s.week_locks_broken;
        return {
          title: "The locks break",
          body: `${alreadyBroken ? "The secret is out, and the tools are already fast enough" : "The tools are now fast enough"} to open the locks that banks and websites use. A fake payment looks exactly like a real one, so banks block transfers and limit withdrawals. Cards stop working and people rush to paper cash.`,
          look: "Blue turns green as people switch to cash. Hollow squares are people who bought nothing this week.",
        };
      }
      case "panic":
        return {
          title: "Trust in money collapses",
          body: `People rush to spend money before it loses more value, and central banks print extra to keep things running. Prices start jumping every week, so sellers stop accepting money at all. With no trusted way to pay, trade falls to about ${Math.round(s.trough_gdp / 5) * 5}% of normal.`,
          look: "Blue and green vanish. Orange spreads first: with no easy way to check that a coin is real, most people swap goods. Silver and gold spread as coin-testing shops appear.",
        };
      default:
        return {
          title: "Swapping, silver and gold take over",
          body: `Trade recovers without ordinary money. Silver pays for everyday shopping, gold for big purchases, and people swap goods directly for the rest. Buying and selling settles at about ${Math.round(s.final_gdp)}% of what it was before.`,
          look: "No blue or green is left. The mix shifts a little from week to week, but this is how people pay now.",
        };
    }
  }

  function momentCopy(ev, run) {
    const secret = run.cfg.covert_delay_weeks > 0;
    const d = ev.data;
    switch (ev.key) {
      case "secret_use":
        return ["Someone starts using the method in secret", "Money begins to go missing from banks. Nobody outside knows why."];
      case "published":
        return secret
          ? ["The secret method leaks", "Now anyone can build tools that open the locks on online money."]
          : ["The breakthrough is published", "A fast way to solve 'impossible' puzzles is public. Online money relies on those puzzles being hard."];
      case "locks_broken":
        return ["The main lock on the internet is broken", "The lock most banks and websites rely on, called RSA, can now be opened."];
      case "wallets_broken":
        return ["Bitcoin-style money is broken too", "Digital coins use a similar lock, so they are no escape."];
      case "banks_limit":
        return ["Banks block payments and limit withdrawals", `Only about ${Math.round(d.paymentsWorking * 100)} in 100 online payments still go through.`];
      case "money_minority":
        return ["Most trade no longer uses money", `Of everything bought: swapping ${pct(d.barter)}, silver ${pct(d.silver)}, gold ${pct(d.gold)}.`];
      case "trust_lost":
        return ["Most people have stopped trusting money", `Prices are rising about ${Math.round(d.weeklyInflationPct)}% a week.`];
      case "coin_shops":
        return ["Coin-testing shops are part of everyday life", "Tested, stamped silver and gold is now easy to spend with strangers."];
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------- drawing

  function fit(canvas) {
    const w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (!w || !hgt) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr), ph = Math.round(hgt * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    return { ctx, w, h: hgt };
  }

  function square(ctx, x, y, size, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, size, size, r);
    else ctx.rect(x, y, size, size);
  }

  /** 240 people as squares: one stack per region, coloured by how each paid this week. */
  function drawPeople(canvas, run, week) {
    const c = fit(canvas);
    if (!c) return;
    const { ctx, w, h: H } = c;
    const pay = run.pay[week];
    const regions = run.regions;
    const cols = 5, labelH = 26;
    const maxRows = Math.max(...regions.map((r) => Math.ceil(r.count / cols)));
    const gap = clamp(Math.round(w * 0.05), 10, 34);
    const pitch = Math.max(4, Math.min(
      20,
      Math.floor((w - gap * (regions.length - 1)) / (regions.length * cols)),
      Math.floor((H - labelH) / maxRows),
    ));
    const inset = Math.max(1, Math.round(pitch * 0.22));
    const size = pitch - inset;
    const blockW = cols * pitch - inset;
    const totalW = regions.length * blockW + (regions.length - 1) * gap;
    const left = Math.round((w - totalW) / 2);
    const bottom = Math.round((H - labelH - maxRows * pitch) / 2) + maxRows * pitch;

    ctx.font = `13px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    regions.forEach((r, ri) => {
      const bx = left + ri * (blockW + gap);
      const counts = [0, 0, 0, 0, 0, 0];
      for (const id of run.byRegion[r.id]) counts[pay[id]]++;
      let k = 0;
      for (const code of GRID_ORDER) {
        for (let j = 0; j < counts[code]; j++, k++) {
          const x = bx + (k % cols) * pitch;
          const y = bottom - (Math.floor(k / cols) + 1) * pitch + inset;
          if (code === 0) {
            ctx.strokeStyle = PAY[0].color;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
          } else {
            ctx.fillStyle = PAY[code].color;
            square(ctx, x, y, size, Math.min(2.5, size / 4));
            ctx.fill();
          }
        }
      }
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(REGION[r.id].short, bx + blockW / 2, bottom + 19);
    });
  }

  /** One chart over the five years. def.type is "stack" (ways of paying) or "lines". */
  function drawChart(canvas, run, week, def) {
    const c = fit(canvas);
    if (!c) return;
    const { ctx, w, h: H } = c;
    const snaps = run.snapshots, n = snaps.length;
    const axis = def.axis !== false;
    const yMax = typeof def.yMax === "function" ? def.yMax(run) : (def.yMax || 1);
    const ticks = axis ? (typeof def.ticks === "function" ? def.ticks(yMax) : def.ticks) : [];
    ctx.font = `13px ${FONT}`;
    // Leave exactly enough room on the left for the widest axis label.
    const padL = axis ? Math.ceil(Math.max(...ticks.map(([, label]) => ctx.measureText(label).width))) + 14 : 0;
    const padR = axis ? 10 : 0;
    const padT = def.chapterTicks ? 22 : 10;
    const padB = def.years === false ? 2 : 22;
    const x0 = padL, x1 = w - padR, y0 = padT, y1 = H - padB;
    const X = (i) => x0 + (i / (n - 1)) * (x1 - x0);
    const Y = (v) => y1 - (clamp(v, 0, yMax) / yMax) * (y1 - y0);
    const cx = week == null ? x1 : X(week);
    canvas._geom = { x0, x1, n };

    if (axis) {
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (const [v, label] of ticks) {
        const y = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
        ctx.fillStyle = COLORS.faint;
        ctx.fillText(label, x0 - 8, y);
      }
    }

    if (def.years !== false) {
      ctx.fillStyle = COLORS.faint;
      ctx.textBaseline = "alphabetic";
      for (let yr = 0; yr * 52 <= n; yr++) {
        const i = Math.min(n - 1, yr * 52);
        ctx.textAlign = yr === 0 ? "left" : (i === n - 1 ? "right" : "center");
        ctx.fillText(yr === 0 ? "Start" : (x1 - x0 < 380 ? `Yr ${yr}` : `Year ${yr}`), X(i), H - 5);
      }
    }

    if (def.type === "stack") {
      // Draw each layer as the whole area under its top edge, top layer first: no seams.
      const tops = STACK.map(() => new Float64Array(n));
      for (let i = 0; i < n; i++) {
        let acc = 0;
        STACK.forEach((code, k) => { acc += snaps[i][PAY[code].key]; tops[k][i] = acc; });
      }
      for (let k = STACK.length - 1; k >= 0; k--) {
        ctx.fillStyle = PAY[STACK[k]].color;
        ctx.beginPath();
        ctx.moveTo(X(0), y1);
        for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(tops[k][i] * yMax));
        ctx.lineTo(X(n - 1), y1);
        ctx.closePath();
        ctx.fill();
      }
      if (week != null && cx < x1) {
        ctx.fillStyle = "rgba(8, 8, 8, 0.42)";   // the weeks that have not happened yet
        ctx.fillRect(cx, y0 - 1, x1 - cx, y1 - y0 + 2);
      }

      if (def.bandLabels) {
        ctx.font = `600 13px ${FONT}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const put = (code, text, i0, i1, x, align) => {
          const k = STACK.indexOf(code);
          let lo = 0, hi = 0;
          for (let i = i0; i <= i1; i++) { lo += k ? tops[k - 1][i] : 0; hi += tops[k][i]; }
          lo /= (i1 - i0 + 1); hi /= (i1 - i0 + 1);
          if ((hi - lo) * (y1 - y0) < 22) return;
          const tw = ctx.measureText(text).width;
          const xa = align === "right" ? x - tw : x;
          if (xa < x0 || xa + tw > x1) return;
          ctx.fillStyle = cx >= xa + tw / 2 ? "#0a0a0a" : "#f5f5f5";
          ctx.fillText(text, xa, Y(((lo + hi) / 2) * yMax));
        };
        // Name the blue block only if the name fits inside it.
        let cardEnds = 0;
        while (cardEnds < n - 1 && snaps[cardEnds].share_digital_fiat > 0.5) cardEnds++;
        const room = X(cardEnds) - x0 - 14;
        const cardName = [PAY[1].label, "Card"].find((t) => ctx.measureText(t).width <= room);
        if (cardName && cardEnds > 2) put(1, cardName, 1, Math.min(8, cardEnds - 1), x0 + 10, "left");
        for (const code of [3, 4, 5]) put(code, PAY[code].label, Math.max(0, n - 30), n - 1, x1 - 10, "right");
      }
    } else {
      const trace = (s) => {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width || 2;
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = X(i), y = Y(s.fn(snaps[i], run, i));
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      ctx.save();
      ctx.globalAlpha = 0.32;
      def.series.forEach(trace);
      ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, 0, Math.max(0, cx - x0) + 1, H); ctx.clip();
      def.series.forEach(trace);
      ctx.restore();
      if (week != null) {
        for (const s of def.series) {
          ctx.fillStyle = s.color;
          ctx.beginPath(); ctx.arc(cx, Y(s.fn(snaps[week], run, week)), 3.5, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    if (def.chapterTicks) {
      const cur = week == null ? -1 : chapterAt(week).index;
      let lastRight = -99;
      ctx.font = `600 13px ${FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      for (const ch of run.chapters) {
        if (!ch.reached) continue;
        const x = Math.round(X(ch.start));
        const label = String(ch.index + 1);
        const tw = ctx.measureText(label).width;
        // Chapters a few weeks apart sit almost on top of each other: nudge the
        // number right so all five stay readable. The tick keeps its true place.
        const lx = Math.min(Math.max(x, lastRight + 3), x1 - tw);
        ctx.fillStyle = ch.index === cur ? COLORS.text : COLORS.faint;
        ctx.fillRect(x, y0 - 6, 1.5, 5);
        ctx.fillText(label, lx, y0 - 9);
        lastRight = lx + tw;
      }
    }

    if (week != null) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, y0 - 2); ctx.lineTo(cx, y1 + 1); ctx.stroke();
      if (def.type === "stack") {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(cx, y0 - 2, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  const RIBBON = { type: "stack", axis: false, chapterTicks: true, bandLabels: true };
  const MINI_RIBBON = { type: "stack", axis: false };

  const share = (v) => `${Math.round(v * 100)} in 100`;
  const CHARTS = [
    {
      id: "pay", type: "stack", chapterTicks: true,
      title: "Money gives way to swapping, silver and gold",
      note: "Share of everything bought each week, by how it was paid for. The small numbers along the top mark where each chapter of the story starts.",
      ticks: [[0, "0%"], [0.5, "50%"], [1, "100%"]],
      legend: STACK.map((code) => ({ label: PAY[code].label, color: PAY[code].color, value: (s) => pct(s[PAY[code].key]) })),
    },
    {
      id: "locks", type: "lines",
      title: "The locks fail first, then payments, then trust",
      note: "Each line runs from 100 (fine) to 0 (gone). The newer locks hold out a little longer than the main one, then fail as well.",
      ticks: [[0, "0"], [0.5, "50"], [1, "100"]],
      series: [
        { label: "Main lock (RSA) still safe", color: COLORS.bad, fn: (s) => s.rsa_2048_integrity },
        { label: "Newer locks still safe", color: COLORS.violet, fn: (s) => s.pqc_integrity },
        { label: "Online payments that go through", color: PAY[1].color, fn: (s) => s.clearing_uptime },
        { label: "People who still trust money", color: "#f2f2f2", fn: (s) => s.share_trusting },
      ],
      legendValue: (v) => share(v),
    },
    {
      id: "economy", type: "lines", yMax: 1.2,
      title: "Trade slumps, then recovers as coin-testing shops and swap markets take hold",
      note: "Buying and selling is measured against normal, which is 100. The other two lines show how established the new institutions are, from 0 to 100.",
      ticks: [[0, "0"], [0.5, "50"], [1, "100"]],
      series: [
        { label: "Buying and selling", color: "#f2f2f2", width: 2.5, fn: (s, run, i) => run.gdp4[i] / 100 },
        { label: "Coin-testing shops", color: PAY[5].color, fn: (s) => s.mean_assay_trust },
        { label: "Swap markets", color: PAY[3].color, fn: (s) => s.mean_barter_hub },
      ],
      legendValue: (v) => String(Math.round(v * 100)),
    },
    {
      id: "metal", type: "lines",
      title: "Silver and gold buy more once they are used as money",
      note: "How much one gram buys compared with the start, which is 1×. Silver gains the most because it takes over everyday shopping.",
      yMax: (run) => Math.max(4, Math.ceil(Math.max(...run.snapshots.map((s) => Math.max(s.silver_basket_price / 0.1, s.gold_basket_price / 8))) / 2) * 2),
      ticks: (yMax) => { const t = []; for (let v = 0; v <= yMax; v += yMax > 8 ? 4 : 2) t.push([v, `${v}×`]); return t; },
      series: [
        { label: "One gram of silver", color: PAY[4].color, fn: (s) => s.silver_basket_price / 0.1 },
        { label: "One gram of gold", color: PAY[5].color, fn: (s) => s.gold_basket_price / 8 },
      ],
      legendValue: (v) => `${v.toFixed(1)}×`,
      extra: (s) => `One gram of gold is worth ${Math.round(s.gold_silver_ratio)} grams of silver (80 at the start).`,
    },
    {
      id: "prices", type: "lines",
      title: "The old money loses its value",
      note: "Prices in ordinary money, compared with the start. Each step up this scale is 100 times more, so a straight climb means prices keep multiplying.",
      yMax: (run) => Math.max(2, Math.ceil(Math.log10(Math.max(10, run.snapshots[run.snapshots.length - 1].fiat_price_index / 10)) / 2) * 2),
      ticks: (yMax) => {
        const names = { 0: "1×", 2: "100×", 4: "10,000×", 6: "1 million×", 8: "100 million×", 10: "10 billion×", 12: "1 trillion×" };
        const t = [];
        for (let v = 0; v <= yMax; v += 2) t.push([v, names[v] || `10^${v}×`]);
        return t;
      },
      series: [{ label: "Prices in money", color: COLORS.bad, width: 2.5, fn: (s) => Math.log10(Math.max(1, s.fiat_price_index / 10)) }],
      legendValue: (v, s) => times(s.fiat_price_index / 10),
    },
  ];

  // ------------------------------------------------------------- time control

  function setWeek(week) {
    state.week = clamp(Math.round(week), 0, lastWeek());
    render();
  }

  function pause() {
    state.playing = false;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    if (state.run) renderControls();
  }

  /** Slow down while the picture is changing fast, hurry through the quiet stretches. */
  function delayFor(week) {
    const chs = state.run.chapters;
    const cur = chapterAt(week);
    const len = Math.max(1, cur.end - cur.start);
    const locks = chs[2].reached ? chs[2].start : null;
    const panic = chs[3].reached ? chs[3].start : null;
    if (locks != null && week >= locks && week < (panic == null ? locks + 10 : panic + 6)) return 480;
    switch (cur.index) {
      case 0: return clamp(1800 / len, 40, 200);   // nothing changes yet, so keep it brisk
      case 1: return clamp(2400 / len, 60, 350);
      case 3: return clamp(3500 / Math.max(1, len - 6), 60, 200);
      case 4: return clamp(6000 / len, 25, 120);
      default: return 200;
    }
  }

  function tick() {
    if (!state.playing) return;
    const next = state.week + 1;
    if (next > lastWeek()) { pause(); return; }
    state.week = next;
    render();
    const startsChapter = state.run.chapters.some((c) => c.reached && c.index > 0 && c.start === next);
    if (next >= lastWeek() || (state.pauseAtChapters && startsChapter)) { pause(); return; }
    state.timer = setTimeout(tick, delayFor(next));
  }

  function play() {
    if (!state.run) return;
    if (state.week >= lastWeek()) state.week = 0;
    state.playing = true;
    render();
    state.timer = setTimeout(tick, delayFor(state.week));
  }

  function attachScrub(canvas) {
    const setFrom = (ev) => {
      const g = canvas._geom;
      if (!g || !state.run) return;
      const r = canvas.getBoundingClientRect();
      setWeek(clamp((ev.clientX - r.left - g.x0) / (g.x1 - g.x0), 0, 1) * (g.n - 1));
    };
    canvas.addEventListener("pointerdown", (ev) => {
      pause();
      canvas._drag = true;
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* older browsers */ }
      setFrom(ev);
    });
    canvas.addEventListener("pointermove", (ev) => { if (canvas._drag) setFrom(ev); });
    const end = () => { canvas._drag = false; };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  // -------------------------------------------------------------------- story

  const NOW_ROWS = [
    { label: "Online payments that go through", now: (s) => inHundred(s.clearing_uptime) },
    { label: "People who still trust money", now: (s) => inHundred(s.share_trusting) },
    { label: "Prices in money, compared with the start", now: (s) => times(s.fiat_price_index / 10),
      sub: (s) => (s.week > 0 && fiatShare(s) < 0.005 ? "nobody accepts it" : "") },
    { label: "Buying and selling, compared with normal", now: (s, run) => `${Math.round(run.gdp4[s.week])}%`, was: () => "100%" },
    { label: "People holding some silver or gold", now: (s) => inHundred(s.metal_holder_share) },
  ];

  const story = { chapterIndex: -1, built: false, reservedFor: -1 };

  function writeChapter(ch, run) {
    const copy = chapterCopy(ch, run);
    $("st-title").textContent = copy.title;
    $("st-body").textContent = copy.body;
    $("st-look").textContent = copy.look;
  }

  /** Make the text column as tall as its longest chapter, so nothing jumps during playback. */
  function reserveStoryHeight(run) {
    const box = $("st-text");
    const width = box.clientWidth;          // 0 on phones, where the text flows below the picture
    if (width === story.reservedFor) return;
    story.reservedFor = width;
    box.style.minHeight = "";
    if (!width) return;
    box.style.minHeight = "0";
    box.style.alignSelf = "start";          // shrink to the text, not to the picture beside it
    let tallest = 0;
    for (const ch of run.chapters) {
      if (!ch.reached) continue;
      writeChapter(ch, run);
      tallest = Math.max(tallest, box.getBoundingClientRect().height);
    }
    box.style.alignSelf = "";
    box.style.minHeight = `${Math.ceil(tallest)}px`;
    story.chapterIndex = -1;                // the right chapter's words are written back below
  }

  function buildStory() {
    const run = state.run;

    const list = $("chapters");
    list.replaceChildren(...run.chapters.map((c) => h("li", null,
      h("button", {
        class: "chapter", type: "button", disabled: !c.reached,
        onclick: () => { pause(); setWeek(c.start); },
      },
        h("span", { class: "line" },
          h("span", { class: "num", text: String(c.index + 1) }),
          h("span", { class: "name", text: c.name })),
        h("span", { class: "when", text: c.index === 0 ? "Start" : whenShort(c.start) }),
        h("span", { class: "tick", "aria-hidden": "true" })))));

    $("people-legend").replaceChildren(...GRID_ORDER.map((code) => h("li", null,
      h("span", { class: `swatch${code === 0 ? " hollow" : ""}`, style: `background:${PAY[code].color}` }),
      PAY[code].label, " ", h("b", { "data-code": code, text: "0" }))));

    const first = run.snapshots[0];
    $("now-table").tBodies[0].replaceChildren(...NOW_ROWS.map((row) => h("tr", null,
      h("th", { scope: "row", text: row.label }),
      h("td", { class: "now" }),
      h("td", { class: "was", text: row.was ? row.was() : row.now(first, run) }))));

    $("moments").replaceChildren(...run.moments.map((m) => h("li", null,
      h("button", { class: "moment", type: "button", "data-week": m.week, onclick: () => { pause(); setWeek(m.week); } },
        h("span", { class: "dot", "aria-hidden": "true" }),
        h("span", null, h("span", { class: "t", text: m.title }), h("span", { class: "d", text: m.detail })),
        h("span", { class: "w", text: whenShort(m.week) })))));

    $("week-range").max = String(lastWeek());
    story.chapterIndex = -1;
    story.reservedFor = -1;
    story.built = true;
  }

  function renderControls() {
    const btn = $("btn-play");
    btn.textContent = state.playing ? "Pause"
      : state.week >= lastWeek() ? "Watch again"
        : state.week === 0 ? "Play the story" : "Continue";
    const hasNext = state.run.chapters.some((c) => c.reached && c.start > state.week);
    $("btn-next").disabled = !hasNext;
  }

  function renderStory() {
    const run = state.run, week = state.week, snap = run.snapshots[week];
    if (!story.built) buildStory();
    reserveStoryHeight(run);
    const ch = chapterAt(week);

    if (ch.index !== story.chapterIndex) {
      story.chapterIndex = ch.index;
      writeChapter(ch, run);
      [...$("chapters").children].forEach((li, i) => {
        const b = li.firstElementChild;
        li.classList.toggle("current", i === ch.index);
        b.classList.toggle("past", i < ch.index);
        if (i === ch.index) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
    }
    $("st-when").textContent = `Chapter ${ch.index + 1} of ${CHAPTERS.length} · ${elapsed(week)} · week ${week + 1} of ${run.snapshots.length}`;
    renderControls();

    drawPeople($("people"), run, week);
    const counts = [0, 0, 0, 0, 0, 0];
    for (const code of run.pay[week]) counts[code]++;
    for (const b of $("people-legend").querySelectorAll("b")) b.textContent = String(counts[+b.dataset.code]);

    drawChart($("ribbon"), run, week, RIBBON);
    $("week-range").value = String(week);
    $("week-range").setAttribute("aria-valuetext", `Week ${week + 1}, ${elapsed(week)}`);

    const rows = $("now-table").tBodies[0].rows;
    NOW_ROWS.forEach((row, i) => {
      const cell = rows[i].cells[1];
      const sub = row.sub ? row.sub(snap, run) : "";
      cell.textContent = row.now(snap, run);
      if (sub) cell.append(h("span", { class: "sub", text: sub }));
    });

    for (const b of $("moments").querySelectorAll(".moment")) b.classList.toggle("future", +b.dataset.week > week);
  }

  // ---------------------------------------------------------------- scenarios

  function choosePreset(key) {
    state.presetKey = key;
    state.cfg = { ...E.PRESETS[key] };
    syncControls();
    location.hash = "#story";
    rerun();
  }

  function buildScenarios() {
    $("scenario-list").replaceChildren(...Object.keys(E.PRESETS).map((key, i) => h("button",
      { class: "row", type: "button", "data-key": key, onclick: () => choosePreset(key) },
      h("span", { class: "tile", text: String(i + 1) }),
      h("span", null, h("span", { class: "t", text: SCENARIOS[key].name }), h("span", { class: "d", text: SCENARIOS[key].blurb })),
      h("span", { class: "go" }))));
    $("compare-note").textContent = "Each row is one run of 240 people. Run the same scenario again with different luck and the lowest point moves by a point or two, and each share of the final mix by several points. Read small differences as noise.";
  }

  function renderScenarios() {
    const showing = isPresetDefault(state.cfg, state.presetKey) ? state.presetKey : null;
    for (const row of $("scenario-list").children) {
      const on = row.dataset.key === showing;
      row.classList.toggle("current", on);
      row.querySelector(".go").textContent = on ? "Showing now" : "Watch";
    }

    const head = h("thead", null, h("tr", null,
      ...["Scenario", "The locks break", "Money is abandoned", "Trade at its lowest", "A new normal by", "Trade at the end", "How people pay at the end", "Prices after a year"]
        .map((t) => h("th", { scope: "col", text: t }))));
    const body = h("tbody", null, ...Object.keys(E.PRESETS).map((key) => {
      const s = state.compare[key];
      const cells = s ? [
        whenShort(s.stages[2].start),
        whenShort(s.stages[3].start),
        `${Math.round(s.trough_gdp)}% of normal`,
        s.stages[4].start == null ? "not in five years" : whenShort(s.stages[4].start),
        `${Math.round(s.final_gdp)}% of normal`,
        h("span", null,
          h("span", { class: "mixbar", "aria-hidden": "true" },
            ...[[3, s.final_share_barter], [4, s.final_share_silver], [5, s.final_share_gold]]
              .map(([code, v]) => h("i", { style: `width:${(v * 100).toFixed(1)}%;background:${PAY[code].color}` }))),
          `swap ${pct(s.final_share_barter)}, silver ${pct(s.final_share_silver)}, gold ${pct(s.final_share_gold)}`),
        times(s.price_multiple_1y),
      ] : Array(7).fill("working it out");
      return h("tr", { class: key === showing ? "current" : null },
        h("th", { scope: "row", text: SCENARIOS[key].name }),
        ...cells.map((cell) => h("td", { class: s ? null : "pending" }, cell)));
    }));
    $("compare-table").replaceChildren(head, body);
  }

  function ensureCompare() {
    if (state.compareBusy) return;
    const todo = Object.keys(E.PRESETS).filter((k) => !state.compare[k]);
    if (!todo.length) return;
    state.compareBusy = true;
    const step = () => {
      const key = todo.shift();
      if (!key) { state.compareBusy = false; return; }
      state.compare[key] = E.runSimulation(E.PRESETS[key]).summary;
      if (state.view === "scenarios") renderScenarios();
      setTimeout(step, 30);
    };
    setTimeout(step, 30);
  }

  // -------------------------------------------------------------- assumptions

  function buildControls() {
    const makeControl = (ctl) => {
      const id = `ctl-${ctl.key}`;
      const out = h("output", { for: id, id: `out-${ctl.key}` });
      const input = h("input", { type: "range", id, min: ctl.min, max: ctl.max, step: ctl.step });
      // One slider's wording can depend on another (a long secret shortens the wait), so
      // every label is repainted from the settings whenever any slider moves.
      ctl.paint = () => {
        const v = state.cfg[ctl.key];
        out.textContent = ctl.show(v, (v - ctl.min) / (ctl.max - ctl.min), state.cfg);
        out.title = `${ctl.key} = ${v}`;
      };
      input.addEventListener("input", () => {
        state.cfg[ctl.key] = parseFloat(input.value);
        paintControls();
      });
      input.addEventListener("change", () => rerun({ keepWeek: true }));
      ctl.sync = () => { input.value = String(state.cfg[ctl.key]); };
      return h("div", { class: "ctl" },
        h("div", { class: "ctl-head" }, h("label", { for: id, text: ctl.label }), out),
        h("p", { class: "help", text: ctl.help }),
        input,
        h("div", { class: "ends", "aria-hidden": "true" }, h("span", { text: ctl.ends[0] }), h("span", { text: ctl.ends[1] })));
    };
    $("controls").replaceChildren(...CONTROL_GROUPS.map((g) => (g.folded
      ? h("details", { class: "card group" },
        h("summary", { text: g.title }),
        h("p", { class: "group-note", text: g.note }),
        ...g.controls.map(makeControl))
      : h("section", { class: "card group" },
        h("h3", { text: g.title }),
        ...g.controls.map(makeControl)))));

    $("mini-legend").replaceChildren(...STACK.map((code) => h("li", null,
      h("span", { class: "swatch", style: `background:${PAY[code].color}` }), PAY[code].label)));
    syncControls();
  }

  function paintControls() {
    for (const ctl of ALL_CONTROLS) if (ctl.paint) ctl.paint();
  }

  function syncControls() {
    for (const ctl of ALL_CONTROLS) if (ctl.sync) ctl.sync();
    paintControls();
  }

  function renderAssumptions() {
    const run = state.run, s = run.summary;
    drawChart($("mini-ribbon"), run, null, MINI_RIBBON);
    const rows = [
      ["The locks break", whenShort(s.stages[2].start)],
      ["Money is abandoned", whenShort(s.stages[3].start)],
      ["Trade at its lowest", `${Math.round(s.trough_gdp)}% of normal`],
      ["A new normal by", s.stages[4].start == null ? "not in five years" : whenShort(s.stages[4].start)],
      ["Trade at the end", `${Math.round(s.final_gdp)}% of normal`],
      ["Paid by swapping", pct(s.final_share_barter)],
      ["Paid in silver", pct(s.final_share_silver)],
      ["Paid in gold", pct(s.final_share_gold)],
    ];
    $("result-table").tBodies[0].replaceChildren(...rows.map(([k, v]) => h("tr", null, h("th", { scope: "row", text: k }), h("td", { text: v }))));
    $("result-note").textContent = `World ${run.cfg.seed}. Roll the dice to re-run with different luck and see how much of this is chance.`;
  }

  // ------------------------------------------------------------------- charts

  function buildCharts() {
    $("chart-list").replaceChildren(...CHARTS.map((def) => {
      const items = def.type === "stack" ? def.legend : def.series;
      const canvas = h("canvas", { id: `chart-${def.id}`, "aria-hidden": "true" });
      attachScrub(canvas);
      def.canvas = canvas;
      def.values = [];
      def.extraNode = def.extra ? h("li", { class: "extra" }) : null;
      return h("section", { class: "card chart-card" },
        h("h2", { text: def.title }),
        h("p", { text: def.note }),
        h("ul", { class: "legend" },
          ...items.map((it) => {
            const b = h("b");
            def.values.push(b);
            return h("li", null, h("span", { class: `swatch${def.type === "stack" ? "" : " line"}`, style: `background:${it.color}` }), it.label, " ", b);
          }),
          def.extraNode),
        canvas);
    }));
  }

  function renderCharts() {
    const run = state.run, week = state.week, snap = run.snapshots[week];
    for (const def of CHARTS) {
      drawChart(def.canvas, run, week, def);
      const items = def.type === "stack" ? def.legend : def.series;
      items.forEach((it, i) => {
        def.values[i].textContent = def.type === "stack" ? it.value(snap) : def.legendValue(it.fn(snap, run, week), snap);
      });
      if (def.extraNode) def.extraNode.textContent = def.extra(snap);
    }

    $("h-regions").textContent = `Region by region, ${elapsed(week)}`;
    const head = h("thead", null, h("tr", null,
      ...["Region", "People", "Still trust money", "Paid with money", "Paid by swapping", "Paid in silver or gold"].map((t) => h("th", { scope: "col", text: t }))));
    const body = h("tbody", null, ...run.regions.map((r) => {
      const m = snap.region_metrics[r.id];
      return h("tr", null,
        h("th", { scope: "row", text: REGION[r.id].name }),
        h("td", { text: String(r.count) }),
        h("td", { text: inHundred(m.share_trusting) }),
        h("td", { text: pct(m.share_fiat) }),
        h("td", { text: pct(m.share_barter) }),
        h("td", { text: pct(m.share_metals) }));
    }));
    $("region-table").replaceChildren(head, body);
  }

  function download(name, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv() {
    const cols = [
      "week", "phase", "attack_bits", "rsa_2048_integrity", "ecdsa_integrity", "pqc_integrity", "pki_integrity",
      "clearing_uptime", "mean_fiat_trust", "share_trusting", "fiat_price_index", "weekly_inflation_pct",
      "gold_basket_price", "silver_basket_price", "gold_silver_ratio",
      "share_digital_fiat", "share_cash_fiat", "share_barter", "share_silver", "share_gold",
      "real_gdp_index", "trade_success_rate", "mean_assay_trust", "mean_barter_hub", "metal_holder_share",
      "total_gold_g", "total_silver_g",
    ];
    const lines = [cols.join(",")];
    for (const s of state.run.snapshots) lines.push(cols.map((k) => (typeof s[k] === "number" ? +s[k].toFixed(6) : s[k])).join(","));
    download(`pnp-world-${state.cfg.name}-world${state.cfg.seed}.csv`, lines.join("\n"), "text/csv");
  }

  function exportJson() {
    const { cfg, summary, events, snapshots } = state.run;
    download(`pnp-world-${state.cfg.name}-world${state.cfg.seed}.json`,
      JSON.stringify({ config: cfg, summary, events, snapshots }, null, 2), "application/json");
  }

  // -------------------------------------------------------------------- shell

  function renderChip() {
    const isDefault = isPresetDefault(state.cfg, state.presetKey);
    const name = isDefault ? SCENARIOS[state.presetKey].name : "Your own settings";
    $("chip-name").textContent = name;
    $("chip-avatar").textContent = name[0];
    $("chip-sub").textContent = `${state.cfg.num_agents} people, world ${state.cfg.seed}`;
  }

  function render() {
    if (!state.run) return;
    if (state.view === "story") renderStory();
    else if (state.view === "scenarios") renderScenarios();
    else if (state.view === "assumptions") renderAssumptions();
    else if (state.view === "charts") renderCharts();
  }

  function route() {
    const want = (location.hash || "#story").slice(1);
    state.view = VIEWS.includes(want) ? want : "story";
    if (state.view !== "story") pause();
    for (const sec of document.querySelectorAll(".view")) sec.hidden = sec.dataset.view !== state.view;
    for (const a of document.querySelectorAll("[data-nav]")) {
      const on = a.dataset.nav === state.view;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
    window.scrollTo(0, 0);
    render();
    if (state.view === "scenarios") ensureCompare();
  }

  function rerun(opts = {}) {
    pause();
    document.body.classList.add("busy");
    $("busy-note").textContent = "Working out five years";
    setTimeout(() => {
      const run = derive(E.runSimulation(state.cfg));
      state.run = run;
      state.week = opts.keepWeek ? Math.min(state.week, run.snapshots.length - 1) : 0;
      if (isPresetDefault(state.cfg, state.presetKey) && state.cfg.seed === E.PRESETS[state.presetKey].seed) {
        state.compare[state.presetKey] = run.summary;
      }
      story.built = false;
      document.body.classList.remove("busy");
      $("busy-note").textContent = "";
      renderChip();
      render();
      if (opts.then) opts.then();
    }, 30);
  }

  function init() {
    buildScenarios();
    buildControls();
    buildCharts();
    attachScrub($("ribbon"));

    $("btn-play").addEventListener("click", () => (state.playing ? pause() : play()));
    $("btn-next").addEventListener("click", () => {
      const next = state.run && state.run.chapters.find((c) => c.reached && c.start > state.week);
      if (next) { pause(); setWeek(next.start); }
    });
    $("btn-restart").addEventListener("click", () => { pause(); setWeek(0); });
    $("chk-pause").addEventListener("change", (ev) => { state.pauseAtChapters = ev.target.checked; });
    $("week-range").addEventListener("input", (ev) => { pause(); setWeek(+ev.target.value); });
    $("side-watch").addEventListener("click", () => {
      if (!state.run) return;
      pause();
      location.hash = "#story";
      state.week = 0;
      setTimeout(play, 60);
    });
    $("btn-dice").addEventListener("click", () => {
      state.cfg.seed = 1 + Math.floor(Math.random() * 999);
      rerun({ keepWeek: true });
    });
    $("btn-reset").addEventListener("click", () => {
      state.cfg = { ...E.PRESETS[state.presetKey] };
      syncControls();
      rerun({ keepWeek: true });
    });
    $("btn-watch-story").addEventListener("click", () => { pause(); state.week = 0; });
    $("btn-csv").addEventListener("click", exportCsv);
    $("btn-json").addEventListener("click", exportJson);

    document.addEventListener("keydown", (ev) => {
      if (ev.code !== "Space" || state.view !== "story" || !state.run) return;
      if (ev.target instanceof Element && ev.target.closest("button, a, input, select, textarea, summary")) return;
      ev.preventDefault();
      if (state.playing) pause(); else play();
    });

    let resizeQueued = false;
    window.addEventListener("resize", () => {
      if (resizeQueued) return;
      resizeQueued = true;
      requestAnimationFrame(() => { resizeQueued = false; render(); });
    });
    window.addEventListener("hashchange", route);

    route();
    renderChip();
    rerun();
  }

  init();
})();
