/* pnp-world-sim: browser simulation engine (no DOM, no dependencies).
 *
 * The same model as the Python package in ../pnp_world, ported to JavaScript so the
 * whole five-year run happens in the visitor's browser. It uses a different random
 * number generator from Python, so numbers are close to the CLI's but not identical.
 *
 * Loads as a plain <script> (window.PnpEngine) or with require() in Node, which is
 * how tests/web_engine_check.js exercises it.
 *
 * Goods and ways of paying are handled as small integers (indexes into GOODS and
 * RAILS) because this loop runs about 190,000 purchases per run.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PnpEngine = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const GOODS = ["food", "energy", "craft", "medicine"];
  const GOOD_VALUE = [1.0, 1.25, 1.5, 2.2]; // real value of one unit of each good
  const NG = GOODS.length;

  const RAILS = ["digital_fiat", "cash_fiat", "barter", "silver", "gold"];
  const R_DIGITAL = 0, R_CASH = 1, R_BARTER = 2, R_SILVER = 3, R_GOLD = 4;
  // Code stored per person per week: 0 = bought nothing, otherwise index into RAILS + 1.
  const RAIL_CODE = { digital_fiat: 1, cash_fiat: 2, barter: 3, silver: 4, gold: 5 };

  const DEFAULTS = {
    name: "baseline_collapse",
    seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
    pnp_breakthrough_week: 16, covert_delay_weeks: 0,
    solver_optimization_rate: 0.28, solver_midpoint_delay: 10.0, max_attack_bits: 384.0,
    pqc_readiness: 0.15, pqc_resistance_factor: 1.0,
    cb_money_printing: 0.65, bank_freeze_severity: 0.80,
    trust_contagion_strength: 0.38, trust_recovery_rate: 0.015,
    initial_metal_adoption: 0.28, gold_supply_multiplier: 1.0, silver_supply_multiplier: 1.0,
    weekly_mining_rate: 0.0003, assay_guild_speed: 0.10,
    barter_network_adaptability: 0.12, gold_hoarding_intensity: 0.65,
  };

  // Mirrors ../scenarios/*.json (tests/web_engine_check.js fails if they drift apart).
  // Only num_agents differs: 240 in the browser so a run takes a fraction of a second.
  const PRESETS = {
    baseline_collapse: { ...DEFAULTS },
    quiet_state_exploit: {
      ...DEFAULTS, name: "quiet_state_exploit",
      pnp_breakthrough_week: 12, covert_delay_weeks: 18,
      solver_optimization_rate: 0.32, solver_midpoint_delay: 7.0,
      pqc_readiness: 0.12, cb_money_printing: 0.60, bank_freeze_severity: 0.85,
      trust_contagion_strength: 0.42, trust_recovery_rate: 0.012,
      initial_metal_adoption: 0.26, barter_network_adaptability: 0.11,
      gold_hoarding_intensity: 0.72,
    },
    hyperinflation_bailout: {
      ...DEFAULTS, name: "hyperinflation_bailout",
      pqc_readiness: 0.10, pqc_resistance_factor: 0.95,
      cb_money_printing: 0.95, bank_freeze_severity: 0.75,
      trust_contagion_strength: 0.48, trust_recovery_rate: 0.010,
      assay_guild_speed: 0.12, barter_network_adaptability: 0.13,
      gold_hoarding_intensity: 0.78,
    },
    fast_assay_recovery: {
      ...DEFAULTS, name: "fast_assay_recovery",
      cb_money_printing: 0.55, bank_freeze_severity: 0.75, trust_contagion_strength: 0.36,
      initial_metal_adoption: 0.48, gold_supply_multiplier: 1.35, silver_supply_multiplier: 1.45,
      weekly_mining_rate: 0.0004, assay_guild_speed: 0.24,
      barter_network_adaptability: 0.14, gold_hoarding_intensity: 0.45,
    },
    high_barter_resilience: {
      ...DEFAULTS, name: "high_barter_resilience",
      cb_money_printing: 0.70, trust_contagion_strength: 0.40,
      initial_metal_adoption: 0.12, gold_supply_multiplier: 0.55, silver_supply_multiplier: 0.55,
      weekly_mining_rate: 0.0002, assay_guild_speed: 0.09,
      barter_network_adaptability: 0.28, gold_hoarding_intensity: 0.75,
    },
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sigmoid(x) {
    if (x >= 35) return 1.0;
    if (x <= -35) return 0.0;
    return 1.0 / (1.0 + Math.exp(-x));
  }

  class RNG {
    constructor(seed) { this.next = mulberry32(seed); }
    random() { return this.next(); }
    uniform(a, b) { return a + (b - a) * this.next(); }
    choice(arr) { return arr[Math.floor(this.next() * arr.length)]; }
    gauss(mu, sigma) {
      let u = 0, v = 0;
      while (u === 0) u = this.next();
      while (v === 0) v = this.next();
      return mu + sigma * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }
    lognorm(mu, sigma) { return Math.exp(this.gauss(mu, sigma)); }
    weightedChoice(items, weights) {
      let tot = 0;
      for (const w of weights) tot += w;
      let r = this.next() * tot;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    }
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }
  }

  // specialty is an index into GOODS.
  function defaultRegions() {
    return [
      { idx: 0, id: "metro", name: "Metro Finance", specialty: 3, miningShare: 0.0, metalBias: 0.65, fiatBias: 1.75, assay: 0.22, hub: 0.18 },
      { idx: 1, id: "agri", name: "Agri Heartland", specialty: 0, miningShare: 0.05, metalBias: 1.05, fiatBias: 0.75, assay: 0.22, hub: 0.18 },
      { idx: 2, id: "industrial", name: "Industrial Core", specialty: 2, miningShare: 0.10, metalBias: 0.90, fiatBias: 1.05, assay: 0.22, hub: 0.18 },
      { idx: 3, id: "coastal", name: "Coastal Trade", specialty: 0, miningShare: 0.10, metalBias: 1.20, fiatBias: 1.10, assay: 0.22, hub: 0.18 },
      { idx: 4, id: "mining", name: "Mining Frontier", specialty: 1, miningShare: 0.75, metalBias: 1.60, fiatBias: 0.65, assay: 0.22, hub: 0.18 },
    ];
  }

  class WorldSimEngine {
    constructor(cfg) {
      this.cfg = { ...cfg };
      this.rng = new RNG(cfg.seed);
      this.regions = defaultRegions();
      this.agents = [];
      this.byRegion = this.regions.map(() => []);
      this._initAgents();

      // Who is a coin dealer and who receives newly mined metal never changes.
      this.dealers = this.agents.filter((a) => a.role === "bullion_dealer");
      this.dealersByRegion = this.regions.map((r) => this.dealers.filter((d) => d.regionIdx === r.idx));
      this.miners = this.regions.map((r) => {
        const loc = this.byRegion[r.idx];
        const recs = loc.filter((a) => a.role === "bullion_dealer" || a.role === "producer");
        return recs.length ? recs : loc;
      });

      this.initialGold = this.agents.reduce((s, a) => s + a.gold_g, 0);
      this.initialSilver = this.agents.reduce((s, a) => s + a.silver_g, 0);
      this.initialFiat = this.agents.reduce((s, a) => s + a.digital_fiat + a.cash_fiat, 0);
      this.minedGold = 0;
      this.minedSilver = 0;

      this.fiatPriceIndex = 10.0;
      this.goldBasketPrice = 8.0;
      this.silverBasketPrice = 0.10;
      this.weeklyInflation = 0.0005;

      this.preShockVolumes = [];
      this.baselineVol = null;
      this.snapshots = [];
      this.events = [];
      this.pay = []; // per week: Uint8Array, one rail code per person
      this._weekPay = new Float64Array(this.agents.length * 6);
      this._railVol = new Float64Array(RAILS.length);
      this._regRailVol = this.regions.map(() => new Float64Array(RAILS.length));
      this.triggered = new Set();
      this.currentWeek = 0;
    }

    _initAgents() {
      const rWeights = [0.26, 0.22, 0.22, 0.18, 0.12];
      const roles = ["household", "merchant", "producer", "bullion_dealer"];
      const roleWeights = [0.56, 0.20, 0.19, 0.05];

      for (let i = 0; i < this.cfg.num_agents; i++) {
        const reg = this.rng.weightedChoice(this.regions, rWeights);
        const role = this.rng.weightedChoice(roles, roleWeights);
        const specialty = (role === "producer" && this.rng.random() < 0.72) ? reg.specialty : Math.floor(this.rng.next() * NG);

        let baseFiat = this.rng.lognorm(5.4, 0.55) * reg.fiatBias;
        if (role === "merchant") baseFiat *= 1.35;
        if (role === "bullion_dealer") baseFiat *= 1.60;
        const cashShare = this.rng.uniform(0.06, 0.16);

        const hasMetal = role === "bullion_dealer" || this.rng.random() < this.cfg.initial_metal_adoption;
        let gold_g = 0, silver_g = 0;
        if (role === "bullion_dealer") {
          gold_g = this.rng.uniform(55, 120) * reg.metalBias * this.cfg.gold_supply_multiplier;
          silver_g = this.rng.uniform(1800, 4200) * reg.metalBias * this.cfg.silver_supply_multiplier;
        } else if (hasMetal) {
          gold_g = this.rng.lognorm(1.1, 0.7) * reg.metalBias * this.cfg.gold_supply_multiplier;
          silver_g = this.rng.lognorm(4.0, 0.75) * reg.metalBias * this.cfg.silver_supply_multiplier;
        } else {
          gold_g = (this.rng.random() < 0.20 ? this.rng.uniform(0, 0.6) : 0) * this.cfg.gold_supply_multiplier;
          silver_g = (this.rng.random() < 0.25 ? this.rng.uniform(0, 14) : 0) * this.cfg.silver_supply_multiplier;
        }

        const inv = [0.5, 0.5, 0.5, 0.5];
        for (let g = 0; g < NG; g++) inv[g] = this.rng.uniform(1.5, 4.5);
        inv[specialty] += this.rng.uniform(4.0, 10.0);

        const ag = {
          id: i, role, regionId: reg.id, regionIdx: reg.idx, specialty,
          digital_fiat: baseFiat * (1 - cashShare),
          cash_fiat: baseFiat * cashShare,
          gold_g, silver_g, inv,
          fiat_trust: Math.min(0.99, Math.max(0.75, this.rng.gauss(0.92, 0.04))),
          threshold: Math.min(0.72, Math.max(0.22, this.rng.gauss(0.46, 0.11))),
          metal_affinity: Math.min(0.95, Math.max(0.15, this.rng.gauss(hasMetal ? 0.55 : 0.42, 0.15))),
          neighbors: [], failedFiat: 0, totalFiat: 0,
        };
        this.agents.push(ag);
        this.byRegion[reg.idx].push(ag);
      }

      for (const a of this.agents) {
        const local = this.byRegion[a.regionIdx].filter((o) => o.id !== a.id);
        for (let k = 0; k < Math.min(6, local.length); k++) {
          a.neighbors.push(this.rng.choice(local).id);
        }
        for (let k = 0; k < 2; k++) {
          const other = this.rng.choice(this.agents);
          if (other.id !== a.id) a.neighbors.push(other.id);
        }
      }
    }

    evalCrypto(week) {
      const t0 = this.cfg.pnp_breakthrough_week;
      const pubWeek = t0 + this.cfg.covert_delay_weeks;
      const discovered = week >= t0;
      const isPublic = week >= pubWeek;

      if (!discovered) {
        return {
          discovered: false, isPublic: false, attackBits: 0,
          rsa2048: 1, rsa4096: 1, ecdsa: 1, pqc: 1, pki: 1,
          clearing: 0.995, covertDrain: 0,
        };
      }

      let attackBits;
      if (!isPublic) {
        const elapsed = week - t0;
        attackBits = this.cfg.max_attack_bits * 0.55 *
          sigmoid(this.cfg.solver_optimization_rate * 0.55 * (elapsed - this.cfg.solver_midpoint_delay * 1.4));
      } else {
        const elapsedEff = (week - pubWeek) + this.cfg.covert_delay_weeks * 0.45;
        attackBits = this.cfg.max_attack_bits *
          sigmoid(this.cfg.solver_optimization_rate * (elapsedEff - this.cfg.solver_midpoint_delay));
      }

      const rsa2048 = sigmoid((112.0 - attackBits) / 11.0);
      const rsa4096 = sigmoid((148.0 - attackBits) / 13.0);
      const ecdsa = sigmoid((124.0 - attackBits) / 11.5);
      const pqc = sigmoid((245.0 * this.cfg.pqc_resistance_factor - attackBits) / 20.0);
      const legacy = 0.55 * rsa2048 + 0.15 * rsa4096 + 0.30 * ecdsa;
      const pki = (1 - this.cfg.pqc_readiness) * legacy + this.cfg.pqc_readiness * pqc;

      let covertDrain = 0, clearing;
      if (!isPublic) {
        covertDrain = Math.max(0, Math.min(1, (1 - rsa2048) * 0.85));
        clearing = Math.max(0.75, 0.995 - covertDrain * 0.18);
      } else {
        const floor = 0.24 - 0.14 * this.cfg.bank_freeze_severity;
        clearing = Math.max(floor, Math.min(0.995, floor + Math.pow(pki, 1.35) * (1 - floor)));
      }
      return { discovered, isPublic, attackBits, rsa2048, rsa4096, ecdsa, pqc, pki, clearing, covertDrain };
    }

    emitOnce(key, week, data) {
      if (!this.triggered.has(key)) {
        this.triggered.add(key);
        this.events.push({ key, week, data: data || {} });
      }
    }

    step() {
      if (this.currentWeek >= this.cfg.weeks) return null;
      const week = this.currentWeek++;
      const crypto = this.evalCrypto(week);
      const agents = this.agents;
      const rng = this.rng;

      // 1. Production & mining
      const meanTrust0 = agents.reduce((s, a) => s + a.fiat_trust, 0) / agents.length;
      const meanAdapt0 = this.regions.reduce((s, r) => s + 0.5 * (r.assay + r.hub), 0) / this.regions.length;
      const payCap = Math.max(crypto.clearing * meanTrust0, 0.30 + 0.62 * meanAdapt0);
      const supplyFactor = Math.max(0.68, Math.min(1.0, 0.62 + 0.42 * payCap));

      for (const a of agents) {
        const inv = a.inv;
        if (a.role === "producer") {
          inv[a.specialty] += 3.8 * supplyFactor;
          inv[(a.id + 1) % NG] += 0.55 * supplyFactor;
        } else if (a.role === "merchant") {
          inv[a.specialty] += 1.9 * supplyFactor;
          for (let g = 0; g < NG; g++) inv[g] += 0.25 * supplyFactor;
        } else if (a.role === "bullion_dealer") {
          inv[a.specialty] += 1.4 * supplyFactor;
        } else {
          inv[a.specialty] += 1.65 * supplyFactor;
        }
        for (let g = 0; g < NG; g++) inv[g] = Math.max(0, Math.min(40, inv[g] - 0.32));
      }

      if (this.cfg.weekly_mining_rate > 0) {
        const ng = this.initialGold * this.cfg.weekly_mining_rate;
        const ns = this.initialSilver * this.cfg.weekly_mining_rate;
        for (const r of this.regions) {
          if (r.miningShare <= 0) continue;
          const target = this.miners[r.idx];
          for (const a of target) {
            a.gold_g += (ng * r.miningShare) / target.length;
            a.silver_g += (ns * r.miningShare) / target.length;
          }
          if (target.length) {
            this.minedGold += ng * r.miningShare;
            this.minedSilver += ns * r.miningShare;
          }
        }
      }

      // 2. Monetary & banking
      if (crypto.covertDrain > 0) {
        for (const a of agents) a.digital_fiat *= (1 - 0.012 * crypto.covertDrain);
      }
      if (crypto.clearing < 0.90) {
        const maxW = Math.max(0.02, 0.28 * (1 - 0.85 * this.cfg.bank_freeze_severity));
        for (const a of agents) {
          if (a.fiat_trust < 0.85 && a.digital_fiat > 1) {
            const act = Math.min(a.digital_fiat * Math.min(0.35, (0.90 - a.fiat_trust) * 0.5), a.digital_fiat * maxW);
            a.digital_fiat -= act;
            a.cash_fiat += act;
          }
        }
      }
      const crisisP = Math.max(0, 1 - crypto.clearing) * 0.65 + Math.max(0, 0.75 - meanTrust0) * 0.55;
      if (crisisP > 0.08 && this.cfg.cb_money_printing > 0) {
        const exp = Math.min(0.14, 0.075 * this.cfg.cb_money_printing * crisisP);
        for (const a of agents) {
          const st = (a.digital_fiat + a.cash_fiat) * exp * 0.55 + (this.fiatPriceIndex * 1.4 * exp);
          a.cash_fiat += st * 0.65;
          a.digital_fiat += st * 0.35;
        }
      }

      // 3. Bullion dealers exchange
      const dealers = this.dealers;
      if (dealers.length) {
        for (const a of agents) {
          if (a.role === "bullion_dealer") continue;
          const stress = (1 - a.fiat_trust) * 0.7 + (1 - crypto.pki) * 0.3;
          if (stress < 0.12) continue;
          const locD = this.dealersByRegion[a.regionIdx];
          const d = locD.length ? rng.choice(locD) : rng.choice(dealers);
          if (d.fiat_trust > 0.22 && a.cash_fiat > this.fiatPriceIndex * 2.0) {
            const prem = 1.15 + 2.2 * (1 - d.fiat_trust);
            const spend = Math.min(a.cash_fiat * 0.22, this.fiatPriceIndex * 3.0);
            const sg = (spend / (this.fiatPriceIndex * prem)) / this.silverBasketPrice;
            if (d.silver_g > sg * 2.5 && sg > 0.5) {
              a.cash_fiat -= spend; d.cash_fiat += spend;
              d.silver_g -= sg; a.silver_g += sg;
              continue;
            }
          }
          if (a.silver_g < 10.0 && rng.random() < 0.30) {
            const inv = a.inv;
            let bestG = 0;
            for (let g = 0; g < NG; g++) if (inv[g] > inv[bestG]) bestG = g;
            if (inv[bestG] > 4.2) {
              const qty = Math.min(1.5, inv[bestG] - 3.0);
              const rv = qty * GOOD_VALUE[bestG] * 0.85;
              const sg = rv / this.silverBasketPrice;
              if (d.silver_g > Math.max(120, sg * 3.0)) {
                inv[bestG] -= qty; d.inv[bestG] += qty;
                d.silver_g -= sg; a.silver_g += sg;
              } else {
                const gg = rv / this.goldBasketPrice;
                if (d.gold_g > Math.max(15, gg * 3.5)) {
                  inv[bestG] -= qty; d.inv[bestG] += qty;
                  d.gold_g -= gg; a.gold_g += gg;
                }
              }
            }
          }
        }
      }

      // 4. Trade matching
      const railVol = this._railVol;
      railVol.fill(0);
      const regRailVol = this._regRailVol;
      for (const v of regRailVol) v.fill(0);
      const weekPay = this._weekPay;
      weekPay.fill(0);
      let completed = 0, attempted = 0;
      for (const a of agents) { a.failedFiat = 0; a.totalFiat = 0; }
      const order = rng.shuffle([...agents]);
      const tradesEach = this.cfg.trades_per_agent_per_week;

      for (const buyer of order) {
        const bReg = this.regions[buyer.regionIdx];
        const binv = buyer.inv;
        for (let t = 0; t < tradesEach; t++) {
          attempted++;
          let needed = 0, minScore = 1e9;
          for (let g = 0; g < NG; g++) {
            const sc = binv[g] + rng.uniform(0, 0.8);
            if (sc < minScore) { minScore = sc; needed = g; }
          }
          const isWholesale = (buyer.role !== "household" && rng.random() < 0.42) || rng.random() < 0.14;
          const qty = isWholesale ? rng.uniform(3.2, 7.5) : rng.uniform(0.6, 2.2);
          const pool = (isWholesale && rng.random() < 0.55) ? agents : this.byRegion[buyer.regionIdx];
          let seller = null;
          for (let tries = 0; tries < 4; tries++) {
            const cand = rng.choice(pool);
            if (cand.id !== buyer.id && cand.inv[needed] >= qty) { seller = cand; break; }
          }
          if (!seller) continue;

          const rv = qty * GOOD_VALUE[needed];
          const sReg = this.regions[seller.regionIdx];
          const localAssay = 0.5 * (bReg.assay + sReg.assay);
          const localHub = 0.5 * (bReg.hub + sReg.hub);
          const rail = this._pickRail(buyer, seller, needed, rv, isWholesale, crypto, localAssay, localHub);
          if (rail < 0) continue;

          if (this._execTrade(rail, buyer, seller, needed, qty, rv, crypto, localAssay, localHub)) {
            completed++;
            railVol[rail] += rv;
            regRailVol[buyer.regionIdx][rail] += rv;
            weekPay[buyer.id * 6 + rail + 1] += rv;
          }
        }
      }

      // How each person paid for most of what they bought this week (0 = bought nothing).
      const payNow = new Uint8Array(agents.length);
      for (let i = 0; i < agents.length; i++) {
        let best = 0, bestV = 0;
        for (let c = 1; c <= 5; c++) {
          const v = weekPay[i * 6 + c];
          if (v > bestV) { bestV = v; best = c; }
        }
        payNow[i] = best;
      }
      this.pay.push(payNow);

      // 5. Prices
      const totFiat = agents.reduce((s, a) => s + a.digital_fiat + a.cash_fiat, 0);
      const meanTrust = agents.reduce((s, a) => s + a.fiat_trust, 0) / agents.length;
      const targetFiatP = 10.0 * (totFiat / Math.max(1e-6, this.initialFiat)) * Math.pow(0.92 / Math.max(0.06, meanTrust), 1.35);
      const prevP = this.fiatPriceIndex;
      const adapt = 0.10 + 0.18 * (1 - meanTrust);
      this.fiatPriceIndex = prevP * (1 - adapt) + targetFiatP * adapt;
      this.weeklyInflation = (this.fiatPriceIndex - prevP) / Math.max(1e-6, prevP);

      const realTot = railVol[R_DIGITAL] + railVol[R_CASH] + railVol[R_BARTER] + railVol[R_SILVER] + railVol[R_GOLD];
      const totVol = Math.max(1e-6, realTot);
      const agSh = railVol[R_SILVER] / totVol;
      const auSh = railVol[R_GOLD] / totVol;
      const flight = Math.max(0, 0.92 - meanTrust);
      const tAu = 8.0 * (1 + 1.55 * flight + 2.2 * auSh + 0.55 * this.cfg.gold_hoarding_intensity * flight) / Math.pow(this.cfg.gold_supply_multiplier, 0.4);
      const tAg = 0.10 * (1 + 2.1 * flight + 7.5 * agSh) / Math.pow(this.cfg.silver_supply_multiplier, 0.4);
      this.goldBasketPrice = this.goldBasketPrice * 0.88 + tAu * 0.12;
      this.silverBasketPrice = this.silverBasketPrice * 0.88 + tAg * 0.12;

      // 6. Regional institutions
      const metalSh = agSh + auSh;
      const bartSh = railVol[R_BARTER] / totVol;
      for (const r of this.regions) {
        const loc = this.byRegion[r.idx];
        const lTrust = loc.reduce((s, a) => s + a.fiat_trust, 0) / Math.max(1, loc.length);
        const need = Math.max(0, 0.78 - lTrust);
        if (need > 0.02) {
          r.assay = Math.min(0.94, r.assay + 0.45 * this.cfg.assay_guild_speed * need * (0.35 + 1.1 * metalSh) * (0.94 - r.assay));
          r.hub = Math.min(0.88, r.hub + 0.45 * this.cfg.barter_network_adaptability * need * (0.40 + 1.1 * bartSh) * (0.88 - r.hub));
        }
      }

      // 7. Trust update
      const oldT = agents.map((a) => a.fiat_trust);
      const pubShock = crypto.isPublic ? (1 - crypto.pki) : 0;
      for (const a of agents) {
        const t = oldT[a.id];
        const failS = a.totalFiat > 0 ? 0.075 * (a.failedFiat / a.totalFiat) : 0;
        const crypS = 0.024 * Math.pow(pubShock, 1.25);
        const covS = 0.009 * crypto.covertDrain;
        const infS = Math.max(0, Math.min(0.08, (this.weeklyInflation - 0.004) * 0.95));
        let cont = 0;
        const nb = a.neighbors;
        if (nb.length) {
          let gaveUp = 0;
          for (let k = 0; k < nb.length; k++) if (oldT[nb[k]] < 0.45) gaveUp++;
          const ab = gaveUp / nb.length;
          if (ab > a.threshold) cont = this.cfg.trust_contagion_strength * (0.025 + 0.14 * (ab - a.threshold));
        }
        const rec = (crypto.pki > 0.82 && this.weeklyInflation < 0.01) ? this.cfg.trust_recovery_rate * (0.92 - t) : 0;
        a.fiat_trust = Math.max(0.02, Math.min(0.99, t - failS - crypS - covS - infS - cont + rec));
      }

      // 8. Snapshot
      if (week < Math.max(4, this.cfg.pnp_breakthrough_week)) {
        this.preShockVolumes.push(realTot);
        this.baselineVol = this.preShockVolumes.reduce((a, b) => a + b, 0) / this.preShockVolumes.length;
      }
      const baseV = this.baselineVol || Math.max(1, realTot);
      const shareOf = (rail) => (realTot > 1e-9 ? railVol[rail] / realTot : 0);
      const shDigital = shareOf(R_DIGITAL), shCash = shareOf(R_CASH), shBarter = shareOf(R_BARTER);
      const shSilver = shareOf(R_SILVER), shGold = shareOf(R_GOLD);
      const mTrust = agents.reduce((s, a) => s + a.fiat_trust, 0) / agents.length;
      const trusting = agents.filter((a) => a.fiat_trust >= 0.5).length / agents.length;

      const fiatSh = shDigital + shCash;
      const metSh = shSilver + shGold;
      let phase = "METALLIC_REMONETIZATION";
      if (!crypto.discovered) phase = "NORMAL_FIAT_DIGITAL";
      else if (!crypto.isPublic) phase = "COVERT_EXPLOIT_PHASE";
      else if (crypto.pki > 0.55 && mTrust > 0.65) phase = "PNP_DISCOVERY_SHOCK";
      else if (fiatSh > 0.45) phase = "RSA_COLLAPSE_AND_FIAT_PANIC";
      else if ((metSh + shBarter) >= 0.55 && metSh >= 0.30 && shBarter >= 0.15) phase = "HYBRID_BARTER_METALS_EQUILIBRIUM";
      else if (shBarter > metSh) phase = "BARTER_SCRAMBLE_TRANSITION";

      const mHolders = agents.filter((a) => (a.silver_g * this.silverBasketPrice + a.gold_g * this.goldBasketPrice) >= 1.5).length / agents.length;
      const regMetrics = {};
      for (const r of this.regions) {
        const loc = this.byRegion[r.idx];
        const rv = regRailVol[r.idx];
        const rt = Math.max(1e-9, rv[R_DIGITAL] + rv[R_CASH] + rv[R_BARTER] + rv[R_SILVER] + rv[R_GOLD]);
        regMetrics[r.id] = {
          fiat_trust: loc.reduce((s, a) => s + a.fiat_trust, 0) / Math.max(1, loc.length),
          share_trusting: loc.filter((a) => a.fiat_trust >= 0.5).length / Math.max(1, loc.length),
          assay: r.assay, hub: r.hub,
          share_fiat: (rv[R_DIGITAL] + rv[R_CASH]) / rt,
          share_barter: rv[R_BARTER] / rt,
          share_metals: (rv[R_SILVER] + rv[R_GOLD]) / rt,
        };
      }

      const snap = {
        week, phase,
        attack_bits: crypto.attackBits,
        rsa_2048_integrity: crypto.rsa2048,
        ecdsa_integrity: crypto.ecdsa,
        pqc_integrity: crypto.pqc,
        pki_integrity: crypto.pki,
        clearing_uptime: crypto.clearing,
        mean_fiat_trust: mTrust,
        share_trusting: trusting,
        fiat_price_index: this.fiatPriceIndex,
        weekly_inflation_pct: this.weeklyInflation * 100,
        gold_basket_price: this.goldBasketPrice,
        silver_basket_price: this.silverBasketPrice,
        gold_silver_ratio: this.goldBasketPrice / Math.max(1e-6, this.silverBasketPrice),
        share_digital_fiat: shDigital,
        share_cash_fiat: shCash,
        share_barter: shBarter,
        share_silver: shSilver,
        share_gold: shGold,
        real_gdp_index: (realTot / Math.max(1e-9, baseV)) * 100,
        trade_success_rate: completed / Math.max(1, attempted),
        mean_assay_trust: this.regions.reduce((s, r) => s + r.assay, 0) / this.regions.length,
        mean_barter_hub: this.regions.reduce((s, r) => s + r.hub, 0) / this.regions.length,
        metal_holder_share: mHolders,
        total_gold_g: agents.reduce((s, a) => s + a.gold_g, 0),
        total_silver_g: agents.reduce((s, a) => s + a.silver_g, 0),
        region_metrics: regMetrics,
      };
      this.snapshots.push(snap);

      // Milestone events. The page turns these keys into plain-language sentences.
      if (crypto.discovered && !crypto.isPublic) this.emitOnce("secret_use", week);
      if (crypto.isPublic) this.emitOnce("published", week);
      if (crypto.isPublic && crypto.rsa2048 < 0.50) this.emitOnce("locks_broken", week);
      if (crypto.isPublic && crypto.ecdsa < 0.50) this.emitOnce("wallets_broken", week);
      if (crypto.isPublic && crypto.clearing < 0.55) {
        this.emitOnce("banks_limit", week, { paymentsWorking: crypto.clearing });
      }
      if (snap.mean_fiat_trust < 0.50) {
        this.emitOnce("trust_lost", week, { weeklyInflationPct: snap.weekly_inflation_pct });
      }
      if (metSh + shBarter > 0.50) {
        this.emitOnce("money_minority", week, { barter: shBarter, silver: shSilver, gold: shGold });
      }
      if (snap.mean_assay_trust > 0.60) this.emitOnce("coin_shops", week);
      if (phase === "HYBRID_BARTER_METALS_EQUILIBRIUM" && (snap.mean_assay_trust > 0.55 || snap.mean_barter_hub > 0.55)) {
        this.emitOnce("new_normal", week, { gdp: snap.real_gdp_index });
      }

      return snap;
    }

    /** Which way of paying do this buyer and seller settle on? Returns a RAILS index, or -1. */
    _pickRail(buyer, seller, needed, rv, isWholesale, crypto, localAssay, localHub) {
      const rng = this.rng;
      const fiatCost = rv * this.fiatPriceIndex;
      const inflPen = Math.min(0.85, Math.max(0, this.weeklyInflation * 6.5));
      const minTrust = Math.min(buyer.fiat_trust, seller.fiat_trust);
      // NaN means "this way of paying is not on the table for this purchase".
      let sDigital = NaN, sCash = NaN, sSilver = NaN, sGold = NaN, sBarter = NaN;

      if (buyer.digital_fiat >= fiatCost && seller.fiat_trust > 0.16) {
        const rel = crypto.isPublic ? crypto.clearing : 0.99;
        const s = 1.18 * seller.fiat_trust * (0.28 + 0.72 * rel) - inflPen * 0.70 + (isWholesale ? 0.14 : 0.10);
        if (s > 0.14) sDigital = s;
      }
      if (buyer.cash_fiat >= fiatCost && seller.fiat_trust > 0.14) {
        const s = 0.98 * seller.fiat_trust - inflPen * 0.85 - (isWholesale ? 0.20 : 0.02);
        if (s > 0.12) sCash = s;
      }
      const agNeed = rv / this.silverBasketPrice;
      if (buyer.silver_g >= agNeed) {
        const fit = rv <= 4.5 ? 0.30 : (rv <= 8.0 ? 0.02 : -0.35);
        const scar = buyer.silver_g < agNeed * 3.0 ? 0.20 : 0;
        const s = 0.10 + 0.88 * (1 - minTrust) + fit - 0.50 * (1 - localAssay) - scar + 0.10 * buyer.metal_affinity;
        if (s > 0.14) sSilver = s;
      }
      const auNeed = rv / this.goldBasketPrice;
      if (buyer.gold_g >= auNeed) {
        const fit = rv < 3.0 ? -0.65 : (rv < 5.5 ? -0.15 : 0.40);
        const panicW = Math.max(0, 1 - Math.abs(minTrust - 0.38) * 2.2);
        const hoard = 0.40 * this.cfg.gold_hoarding_intensity * (0.35 + 0.65 * panicW) * (isWholesale ? 0.45 : 1.0);
        const scar = buyer.gold_g < auNeed * 3.0 ? 0.22 : 0;
        const s = 0.08 + 0.86 * (1 - minTrust) + fit - 0.54 * (1 - localAssay) - hoard - scar + 0.12 * buyer.metal_affinity;
        if (s > 0.14) sGold = s;
      }
      // A swap needs the buyer to have something spare that the seller wants.
      const binv = buyer.inv, sinv = seller.inv;
      let offer = -1, bestSellerInv = 1e9;
      for (let g = 0; g < NG; g++) {
        if (g === needed) continue;
        const q = rv / GOOD_VALUE[g];
        if (binv[g] >= q + 0.4 && (sinv[g] < 5.5 || rng.random() < (0.18 + 0.65 * localHub))) {
          if (sinv[g] < bestSellerInv) { bestSellerInv = sinv[g]; offer = g; }
        }
      }
      if (offer >= 0) {
        const s = 0.06 + 0.80 * (1 - minTrust) + 0.33 * localHub +
          (sinv[offer] < 4.5 ? 0.16 : 0) + (binv[offer] > 8.5 ? 0.06 : 0) +
          (isWholesale ? -0.10 : 0.08) - (buyer.regionIdx !== seller.regionIdx ? 0.28 : 0) - 0.08;
        if (s > 0.12) sBarter = s;
      }

      // Every option on the table gets a little noise, in this fixed order; the best wins.
      let best = -1, bestVal = -1e9, nv;
      if (sDigital === sDigital) { nv = sDigital + rng.uniform(-0.12, 0.12); if (nv > bestVal) { bestVal = nv; best = R_DIGITAL; } }
      if (sCash === sCash) { nv = sCash + rng.uniform(-0.12, 0.12); if (nv > bestVal) { bestVal = nv; best = R_CASH; } }
      if (sSilver === sSilver) { nv = sSilver + rng.uniform(-0.12, 0.12); if (nv > bestVal) { bestVal = nv; best = R_SILVER; } }
      if (sGold === sGold) { nv = sGold + rng.uniform(-0.12, 0.12); if (nv > bestVal) { bestVal = nv; best = R_GOLD; } }
      if (sBarter === sBarter) { nv = sBarter + rng.uniform(-0.12, 0.12); if (nv > bestVal) { bestVal = nv; best = R_BARTER; } }
      return best;
    }

    _execTrade(rail, buyer, seller, needed, qty, rv, crypto, localAssay, localHub) {
      const rng = this.rng;
      const cross = buyer.regionIdx !== seller.regionIdx;
      if (rail === R_DIGITAL) {
        buyer.totalFiat++; seller.totalFiat++;
        if (rng.random() > crypto.clearing) { buyer.failedFiat++; seller.failedFiat++; return false; }
        const cost = rv * this.fiatPriceIndex;
        if (buyer.digital_fiat < cost) return false;
        buyer.digital_fiat -= cost; seller.digital_fiat += cost;
      } else if (rail === R_CASH) {
        buyer.totalFiat++;
        if (rng.random() < (cross ? 0.14 : 0.03)) return false;
        const cost = rv * this.fiatPriceIndex;
        if (buyer.cash_fiat < cost) return false;
        buyer.cash_fiat -= cost; seller.cash_fiat += cost;
      } else if (rail === R_SILVER) {
        if (rng.random() < 0.12 + 0.38 * (1 - localAssay) + (cross ? 0.12 : 0)) return false;
        const g = rv / this.silverBasketPrice;
        if (buyer.silver_g < g) return false;
        buyer.silver_g -= g; seller.silver_g += g;
      } else if (rail === R_GOLD) {
        if (rng.random() < 0.10 + 0.42 * (1 - localAssay) + (cross ? 0.08 : 0)) return false;
        const g = rv / this.goldBasketPrice;
        if (buyer.gold_g < g) return false;
        buyer.gold_g -= g; seller.gold_g += g;
      } else if (rail === R_BARTER) {
        if (rng.random() < 0.18 + 0.44 * (1 - localHub) + (cross ? 0.20 : 0)) return false;
        const binv = buyer.inv;
        let offer = -1, bestSurp = -1;
        for (let g = 0; g < NG; g++) {
          if (g === needed) continue;
          const surp = binv[g] - rv / GOOD_VALUE[g];
          if (surp >= 0.35 && surp > bestSurp) { bestSurp = surp; offer = g; }
        }
        if (offer < 0) return false;
        const q = rv / GOOD_VALUE[offer];
        binv[offer] -= q; seller.inv[offer] += q;
      }
      seller.inv[needed] -= qty;
      buyer.inv[needed] += qty;
      return true;
    }
  }

  function trailingMean(snaps, fn, i, n) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - n + 1); j <= i; j++) { s += fn(snaps[j]); c++; }
    return c ? s / c : 0;
  }

  const fiatShare = (s) => s.share_digital_fiat + s.share_cash_fiat;
  const nonFiatShare = (s) => s.share_barter + s.share_silver + s.share_gold;

  /** Headline numbers and the week each chapter of the story starts. */
  function summarize(cfg, snaps) {
    const n = snaps.length;
    const tail = snaps.slice(-Math.min(20, n));
    const avg = (fn) => tail.reduce((s, x) => s + fn(x), 0) / tail.length;
    const first = (pred) => { for (const s of snaps) if (pred(s)) return s.week; return null; };

    const weekDiscovered = cfg.pnp_breakthrough_week < n ? cfg.pnp_breakthrough_week : null;
    const pub = cfg.pnp_breakthrough_week + cfg.covert_delay_weeks;
    const weekPublic = pub < n ? pub : null;
    const weekLocksBroken = first((s) => s.rsa_2048_integrity < 0.5);
    const weekTrustLost = first((s) => s.share_trusting < 0.5);
    const weekMoneyMinority = first((s) => nonFiatShare(s) > 0.5);

    const finalGdp = avg((s) => s.real_gdp_index);

    // Story chapters. Each starts strictly after the one before; null = never reached.
    const sLocks = (weekPublic != null && weekLocksBroken != null) ? Math.max(weekPublic, weekLocksBroken) : null;
    const sPanic = sLocks == null ? null
      : first((s) => s.week > sLocks && (nonFiatShare(s) > 0.5 || s.share_trusting < 0.5));
    let sSettled = null;
    if (sPanic != null) {
      for (let i = sPanic + 8; i < n; i++) {
        if (trailingMean(snaps, (s) => s.real_gdp_index, i, 8) >= 0.95 * finalGdp &&
            trailingMean(snaps, fiatShare, i, 8) < 0.05) { sSettled = i; break; }
      }
    }

    // Lowest point of the economy: 4-week average, so one noisy week does not decide it.
    let trough = { value: Infinity, week: 0 };
    for (let i = weekDiscovered || 0; i < n; i++) {
      const v = trailingMean(snaps, (s) => s.real_gdp_index, i, 4);
      if (v < trough.value) trough = { value: v, week: i };
    }

    return {
      scenario: cfg.name, seed: cfg.seed, weeks: n,
      week_discovered: weekDiscovered,
      week_public: weekPublic,
      week_locks_broken: weekLocksBroken,
      week_trust_lost: weekTrustLost,
      week_money_minority: weekMoneyMinority,
      stages: [
        { id: "normal", start: 0 },
        { id: "breakthrough", start: weekDiscovered },
        { id: "locks", start: sLocks },
        { id: "panic", start: sPanic },
        { id: "newnormal", start: sSettled },
      ],
      trough_gdp: trough.value,
      trough_week: trough.week,
      final_gdp: finalGdp,
      final_share_fiat: avg(fiatShare),
      final_share_barter: avg((s) => s.share_barter),
      final_share_silver: avg((s) => s.share_silver),
      final_share_gold: avg((s) => s.share_gold),
      final_gold_silver_ratio: avg((s) => s.gold_silver_ratio),
      final_metal_holder_share: avg((s) => s.metal_holder_share),
      final_share_trusting: avg((s) => s.share_trusting),
      // Prices in ordinary money one year after the breakthrough, as a multiple of the start.
      price_multiple_1y: snaps[Math.min(n - 1, (weekDiscovered || 0) + 52)].fiat_price_index / 10,
    };
  }

  /** Weeks from the day the method is public until the main lock is more likely broken than safe. */
  function weeksUntilLocksBreak(cfg) {
    const pub = cfg.pnp_breakthrough_week + cfg.covert_delay_weeks;
    for (let w = pub; w < pub + 520; w++) {
      if (WorldSimEngine.prototype.evalCrypto.call({ cfg }, w).rsa2048 < 0.5) return w - pub;
    }
    return null;
  }

  /** Run the whole simulation and return everything the page needs. */
  function runSimulation(cfg) {
    const sim = new WorldSimEngine(cfg);
    while (sim.currentWeek < sim.cfg.weeks) sim.step();
    const regions = sim.regions.map((r) => ({ id: r.id, name: r.name, count: sim.byRegion[r.idx].length }));
    // People in display order: grouped by region, then by id.
    const people = [];
    for (const r of sim.regions) for (const a of sim.byRegion[r.idx]) people.push({ id: a.id, region: r.id, role: a.role });
    return {
      cfg: sim.cfg,
      snapshots: sim.snapshots,
      events: sim.events,
      pay: sim.pay,
      people,
      regions,
      summary: summarize(sim.cfg, sim.snapshots),
      audit: {
        gold_error_g: Math.abs(sim.agents.reduce((s, a) => s + a.gold_g, 0) - sim.initialGold - sim.minedGold),
        silver_error_g: Math.abs(sim.agents.reduce((s, a) => s + a.silver_g, 0) - sim.initialSilver - sim.minedSilver),
        initial_gold_g: sim.initialGold,
        initial_silver_g: sim.initialSilver,
      },
    };
  }

  return { GOODS, RAILS, RAIL_CODE, DEFAULTS, PRESETS, WorldSimEngine, runSimulation, summarize, weeksUntilLocksBreak };
});
