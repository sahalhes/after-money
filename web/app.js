/* P = NP World Simulator — Client-Side Deterministic Agent-Based Engine + Interactive Dashboard
 * Zero dependencies; mirrors the Python `pnp_world` engine so anyone can simulate in-browser
 * or run headless Monte Carlo sweeps via CLI.
 */

(() => {
  "use strict";

  const GOODS = ["food", "energy", "craft", "medicine"];
  const GOOD_BASE_VALUE = { food: 1.0, energy: 1.25, craft: 1.5, medicine: 2.2 };
  const RAILS = ["digital_fiat", "cash_fiat", "barter", "silver", "gold"];

  const PRESETS = {
    baseline_collapse: {
      name: "baseline_collapse",
      label: "Baseline Collapse (Sudden P=NP)",
      seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
      pnp_breakthrough_week: 16, covert_delay_weeks: 0,
      solver_optimization_rate: 0.28, solver_midpoint_delay: 10.0, max_attack_bits: 384.0,
      pqc_readiness: 0.15, pqc_resistance_factor: 1.0,
      cb_money_printing: 0.65, bank_freeze_severity: 0.80,
      trust_contagion_strength: 0.38, trust_recovery_rate: 0.015,
      initial_metal_adoption: 0.28, gold_supply_multiplier: 1.0, silver_supply_multiplier: 1.0,
      weekly_mining_rate: 0.0003, assay_guild_speed: 0.10,
      barter_network_adaptability: 0.12, gold_hoarding_intensity: 0.65,
    },
    quiet_state_exploit: {
      name: "quiet_state_exploit",
      label: "Quiet State Exploit (18wk Covert)",
      seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
      pnp_breakthrough_week: 12, covert_delay_weeks: 18,
      solver_optimization_rate: 0.32, solver_midpoint_delay: 7.0, max_attack_bits: 384.0,
      pqc_readiness: 0.12, pqc_resistance_factor: 1.0,
      cb_money_printing: 0.60, bank_freeze_severity: 0.85,
      trust_contagion_strength: 0.42, trust_recovery_rate: 0.012,
      initial_metal_adoption: 0.26, gold_supply_multiplier: 1.0, silver_supply_multiplier: 1.0,
      weekly_mining_rate: 0.0003, assay_guild_speed: 0.10,
      barter_network_adaptability: 0.11, gold_hoarding_intensity: 0.72,
    },
    hyperinflation_bailout: {
      name: "hyperinflation_bailout",
      label: "Hyperinflation Bailout (Max Printing)",
      seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
      pnp_breakthrough_week: 16, covert_delay_weeks: 0,
      solver_optimization_rate: 0.28, solver_midpoint_delay: 10.0, max_attack_bits: 384.0,
      pqc_readiness: 0.10, pqc_resistance_factor: 0.95,
      cb_money_printing: 0.95, bank_freeze_severity: 0.75,
      trust_contagion_strength: 0.48, trust_recovery_rate: 0.010,
      initial_metal_adoption: 0.28, gold_supply_multiplier: 1.0, silver_supply_multiplier: 1.0,
      weekly_mining_rate: 0.0003, assay_guild_speed: 0.12,
      barter_network_adaptability: 0.13, gold_hoarding_intensity: 0.78,
    },
    fast_assay_recovery: {
      name: "fast_assay_recovery",
      label: "Fast Assay Guild Recovery",
      seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
      pnp_breakthrough_week: 16, covert_delay_weeks: 0,
      solver_optimization_rate: 0.28, solver_midpoint_delay: 10.0, max_attack_bits: 384.0,
      pqc_readiness: 0.15, pqc_resistance_factor: 1.0,
      cb_money_printing: 0.55, bank_freeze_severity: 0.75,
      trust_contagion_strength: 0.36, trust_recovery_rate: 0.015,
      initial_metal_adoption: 0.48, gold_supply_multiplier: 1.35, silver_supply_multiplier: 1.45,
      weekly_mining_rate: 0.0004, assay_guild_speed: 0.24,
      barter_network_adaptability: 0.14, gold_hoarding_intensity: 0.45,
    },
    high_barter_resilience: {
      name: "high_barter_resilience",
      label: "Metal-Scarce / High Barter Resilience",
      seed: 42, weeks: 260, num_agents: 240, trades_per_agent_per_week: 3,
      pnp_breakthrough_week: 16, covert_delay_weeks: 0,
      solver_optimization_rate: 0.28, solver_midpoint_delay: 10.0, max_attack_bits: 384.0,
      pqc_readiness: 0.15, pqc_resistance_factor: 1.0,
      cb_money_printing: 0.70, bank_freeze_severity: 0.80,
      trust_contagion_strength: 0.40, trust_recovery_rate: 0.015,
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

  function defaultRegions() {
    return [
      { id: "metro", name: "Metro Finance", specialty: "medicine", miningShare: 0.0, metalBias: 0.65, fiatBias: 1.75, assay: 0.22, hub: 0.18, x: 130, y: 80 },
      { id: "agri", name: "Agri Heartland", specialty: "food", miningShare: 0.05, metalBias: 1.05, fiatBias: 0.75, assay: 0.22, hub: 0.18, x: 300, y: 55 },
      { id: "industrial", name: "Industrial Core", specialty: "craft", miningShare: 0.10, metalBias: 0.90, fiatBias: 1.05, assay: 0.22, hub: 0.18, x: 250, y: 185 },
      { id: "coastal", name: "Coastal Trade", specialty: "food", miningShare: 0.10, metalBias: 1.20, fiatBias: 1.10, assay: 0.22, hub: 0.18, x: 465, y: 95 },
      { id: "mining", name: "Mining Frontier", specialty: "energy", miningShare: 0.75, metalBias: 1.60, fiatBias: 0.65, assay: 0.22, hub: 0.18, x: 455, y: 200 },
    ];
  }

  class WorldSimEngine {
    constructor(cfg) {
      this.cfg = { ...cfg };
      this.rng = new RNG(cfg.seed);
      this.regions = defaultRegions();
      this.regionMap = Object.fromEntries(this.regions.map((r) => [r.id, r]));
      this.agents = [];
      this.agentsByRegion = Object.fromEntries(this.regions.map((r) => [r.id, []]));
      this._initAgents();

      this.initialGold = this.agents.reduce((s, a) => s + a.gold_g, 0);
      this.initialSilver = this.agents.reduce((s, a) => s + a.silver_g, 0);
      this.initialFiat = this.agents.reduce((s, a) => s + a.digital_fiat + a.cash_fiat, 0);

      this.fiatPriceIndex = 10.0;
      this.goldBasketPrice = 8.0;
      this.silverBasketPrice = 0.10;
      this.weeklyInflation = 0.0005;

      this.preShockVolumes = [];
      this.baselineVol = null;
      this.snapshots = [];
      this.events = [];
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
        const specialty = (role === "producer" && this.rng.random() < 0.72) ? reg.specialty : this.rng.choice(GOODS);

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

        const inv = {};
        for (const g of GOODS) inv[g] = this.rng.uniform(1.5, 4.5);
        inv[specialty] += this.rng.uniform(4.0, 10.0);

        const ag = {
          id: i, role, regionId: reg.id, specialty,
          digital_fiat: baseFiat * (1 - cashShare),
          cash_fiat: baseFiat * cashShare,
          gold_g, silver_g, inv,
          fiat_trust: Math.min(0.99, Math.max(0.75, this.rng.gauss(0.92, 0.04))),
          threshold: Math.min(0.72, Math.max(0.22, this.rng.gauss(0.46, 0.11))),
          metal_affinity: Math.min(0.95, Math.max(0.15, this.rng.gauss(hasMetal ? 0.55 : 0.42, 0.15))),
          neighbors: [], failedFiat: 0, totalFiat: 0,
        };
        this.agents.push(ag);
        this.agentsByRegion[reg.id].push(ag);
      }

      for (const a of this.agents) {
        const local = this.agentsByRegion[a.regionId].filter((o) => o.id !== a.id);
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

    emitOnce(key, week, category, title, detail) {
      if (!this.triggered.has(key)) {
        this.triggered.add(key);
        this.events.push({ week, category, title, detail });
      }
    }

    step() {
      if (this.currentWeek >= this.cfg.weeks) return null;
      const week = this.currentWeek++;
      const crypto = this.evalCrypto(week);

      // 1. Production & mining
      const meanTrust0 = this.agents.reduce((s, a) => s + a.fiat_trust, 0) / this.agents.length;
      const meanAdapt0 = this.regions.reduce((s, r) => s + 0.5 * (r.assay + r.hub), 0) / this.regions.length;
      const payCap = Math.max(crypto.clearing * meanTrust0, 0.30 + 0.62 * meanAdapt0);
      const supplyFactor = Math.max(0.68, Math.min(1.0, 0.62 + 0.42 * payCap));

      for (const a of this.agents) {
        if (a.role === "producer") {
          a.inv[a.specialty] += 3.8 * supplyFactor;
          a.inv[GOODS[(a.id + 1) % GOODS.length]] += 0.55 * supplyFactor;
        } else if (a.role === "merchant") {
          a.inv[a.specialty] += 1.9 * supplyFactor;
          for (const g of GOODS) a.inv[g] += 0.25 * supplyFactor;
        } else if (a.role === "bullion_dealer") {
          a.inv[a.specialty] += 1.4 * supplyFactor;
        } else {
          a.inv[a.specialty] += 1.65 * supplyFactor;
        }
        for (const g of GOODS) a.inv[g] = Math.max(0, Math.min(40, a.inv[g] - 0.32));
      }

      if (this.cfg.weekly_mining_rate > 0) {
        const ng = this.initialGold * this.cfg.weekly_mining_rate;
        const ns = this.initialSilver * this.cfg.weekly_mining_rate;
        for (const r of this.regions) {
          if (r.miningShare <= 0) continue;
          const loc = this.agentsByRegion[r.id];
          const recs = loc.filter((a) => a.role === "bullion_dealer" || a.role === "producer");
          const target = recs.length ? recs : loc;
          for (const a of target) {
            a.gold_g += (ng * r.miningShare) / target.length;
            a.silver_g += (ns * r.miningShare) / target.length;
          }
        }
      }

      // 2. Monetary & banking
      if (crypto.covertDrain > 0) {
        for (const a of this.agents) a.digital_fiat *= (1 - 0.012 * crypto.covertDrain);
      }
      if (crypto.clearing < 0.90) {
        const maxW = Math.max(0.02, 0.28 * (1 - 0.85 * this.cfg.bank_freeze_severity));
        for (const a of this.agents) {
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
        for (const a of this.agents) {
          const st = (a.digital_fiat + a.cash_fiat) * exp * 0.55 + (this.fiatPriceIndex * 1.4 * exp);
          a.cash_fiat += st * 0.65;
          a.digital_fiat += st * 0.35;
        }
      }

      // 3. Bullion dealers exchange
      const dealers = this.agents.filter((a) => a.role === "bullion_dealer");
      if (dealers.length) {
        for (const a of this.agents) {
          if (a.role === "bullion_dealer") continue;
          const stress = (1 - a.fiat_trust) * 0.7 + (1 - crypto.pki) * 0.3;
          if (stress < 0.12) continue;
          const locD = dealers.filter((d) => d.regionId === a.regionId);
          const d = locD.length ? this.rng.choice(locD) : this.rng.choice(dealers);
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
          if (a.silver_g < 10.0 && this.rng.random() < 0.30) {
            let bestG = GOODS[0];
            for (const g of GOODS) if (a.inv[g] > a.inv[bestG]) bestG = g;
            if (a.inv[bestG] > 4.2) {
              const qty = Math.min(1.5, a.inv[bestG] - 3.0);
              const rv = qty * GOOD_BASE_VALUE[bestG] * 0.85;
              const sg = rv / this.silverBasketPrice;
              if (d.silver_g > Math.max(120, sg * 3.0)) {
                a.inv[bestG] -= qty; d.inv[bestG] += qty;
                d.silver_g -= sg; a.silver_g += sg;
              } else {
                const gg = rv / this.goldBasketPrice;
                if (d.gold_g > Math.max(15, gg * 3.5)) {
                  a.inv[bestG] -= qty; d.inv[bestG] += qty;
                  d.gold_g -= gg; a.gold_g += gg;
                }
              }
            }
          }
        }
      }

      // 4. Trade matching
      const railVol = { digital_fiat: 0, cash_fiat: 0, barter: 0, silver: 0, gold: 0 };
      const regRailVol = Object.fromEntries(this.regions.map((r) => [r.id, { digital_fiat: 0, cash_fiat: 0, barter: 0, silver: 0, gold: 0 }]));
      let completed = 0, attempted = 0;
      for (const a of this.agents) { a.failedFiat = 0; a.totalFiat = 0; }
      const order = this.rng.shuffle([...this.agents]);

      for (const buyer of order) {
        const bReg = this.regionMap[buyer.regionId];
        for (let t = 0; t < this.cfg.trades_per_agent_per_week; t++) {
          attempted++;
          let needed = GOODS[0], minScore = 1e9;
          for (const g of GOODS) {
            const sc = buyer.inv[g] + this.rng.uniform(0, 0.8);
            if (sc < minScore) { minScore = sc; needed = g; }
          }
          const isWholesale = (buyer.role !== "household" && this.rng.random() < 0.42) || this.rng.random() < 0.14;
          const qty = isWholesale ? this.rng.uniform(3.2, 7.5) : this.rng.uniform(0.6, 2.2);
          const pool = (isWholesale && this.rng.random() < 0.55) ? this.agents : this.agentsByRegion[buyer.regionId];
          let seller = null;
          for (let tries = 0; tries < 4; tries++) {
            const cand = this.rng.choice(pool);
            if (cand.id !== buyer.id && cand.inv[needed] >= qty) { seller = cand; break; }
          }
          if (!seller) continue;

          const rv = qty * GOOD_BASE_VALUE[needed];
          const sReg = this.regionMap[seller.regionId];
          const localAssay = 0.5 * (bReg.assay + sReg.assay);
          const localHub = 0.5 * (bReg.hub + sReg.hub);
          const rail = this._pickRail(buyer, seller, needed, rv, isWholesale, crypto, localAssay, localHub);
          if (!rail) continue;

          if (this._execTrade(rail, buyer, seller, needed, qty, rv, crypto, localAssay, localHub)) {
            completed++;
            railVol[rail] += rv;
            regRailVol[buyer.regionId][rail] += rv;
          }
        }
      }

      // 5. Prices
      const totFiat = this.agents.reduce((s, a) => s + a.digital_fiat + a.cash_fiat, 0);
      const meanTrust = this.agents.reduce((s, a) => s + a.fiat_trust, 0) / this.agents.length;
      const targetFiatP = 10.0 * (totFiat / Math.max(1e-6, this.initialFiat)) * Math.pow(0.92 / Math.max(0.06, meanTrust), 1.35);
      const prevP = this.fiatPriceIndex;
      const adapt = 0.10 + 0.18 * (1 - meanTrust);
      this.fiatPriceIndex = prevP * (1 - adapt) + targetFiatP * adapt;
      this.weeklyInflation = (this.fiatPriceIndex - prevP) / Math.max(1e-6, prevP);

      const totVol = Math.max(1e-6, RAILS.reduce((s, r) => s + railVol[r], 0));
      const agSh = railVol.silver / totVol;
      const auSh = railVol.gold / totVol;
      const flight = Math.max(0, 0.92 - meanTrust);
      const tAu = 8.0 * (1 + 1.55 * flight + 2.2 * auSh + 0.55 * this.cfg.gold_hoarding_intensity * flight) / Math.pow(this.cfg.gold_supply_multiplier, 0.4);
      const tAg = 0.10 * (1 + 2.1 * flight + 7.5 * agSh) / Math.pow(this.cfg.silver_supply_multiplier, 0.4);
      this.goldBasketPrice = this.goldBasketPrice * 0.88 + tAu * 0.12;
      this.silverBasketPrice = this.silverBasketPrice * 0.88 + tAg * 0.12;

      // 6. Regional institutions
      const metalSh = agSh + auSh;
      const bartSh = railVol.barter / totVol;
      for (const r of this.regions) {
        const loc = this.agentsByRegion[r.id];
        const lTrust = loc.reduce((s, a) => s + a.fiat_trust, 0) / Math.max(1, loc.length);
        const need = Math.max(0, 0.78 - lTrust);
        if (need > 0.02) {
          r.assay = Math.min(0.94, r.assay + 0.45 * this.cfg.assay_guild_speed * need * (0.35 + 1.1 * metalSh) * (0.94 - r.assay));
          r.hub = Math.min(0.88, r.hub + 0.45 * this.cfg.barter_network_adaptability * need * (0.40 + 1.1 * bartSh) * (0.88 - r.hub));
        }
      }

      // 7. Trust update
      const oldT = this.agents.map((a) => a.fiat_trust);
      const pubShock = crypto.isPublic ? (1 - crypto.pki) : 0;
      for (const a of this.agents) {
        const t = oldT[a.id];
        const failS = a.totalFiat > 0 ? 0.075 * (a.failedFiat / a.totalFiat) : 0;
        const crypS = 0.024 * Math.pow(pubShock, 1.25);
        const covS = 0.009 * crypto.covertDrain;
        const infS = Math.max(0, Math.min(0.08, (this.weeklyInflation - 0.004) * 0.95));
        let cont = 0;
        if (a.neighbors.length) {
          const ab = a.neighbors.filter((nid) => oldT[nid] < 0.45).length / a.neighbors.length;
          if (ab > a.threshold) cont = this.cfg.trust_contagion_strength * (0.025 + 0.14 * (ab - a.threshold));
        }
        const rec = (crypto.pki > 0.82 && this.weeklyInflation < 0.01) ? this.cfg.trust_recovery_rate * (0.92 - t) : 0;
        a.fiat_trust = Math.max(0.02, Math.min(0.99, t - failS - crypS - covS - infS - cont + rec));
      }

      // 8. Snapshot
      const realTot = RAILS.reduce((s, r) => s + railVol[r], 0);
      if (week < Math.max(4, this.cfg.pnp_breakthrough_week)) {
        this.preShockVolumes.push(realTot);
        this.baselineVol = this.preShockVolumes.reduce((a, b) => a + b, 0) / this.preShockVolumes.length;
      }
      const baseV = this.baselineVol || Math.max(1, realTot);
      const shares = Object.fromEntries(RAILS.map((r) => [r, realTot > 1e-9 ? railVol[r] / realTot : 0]));
      const mTrust = this.agents.reduce((s, a) => s + a.fiat_trust, 0) / this.agents.length;

      const fiatSh = shares.digital_fiat + shares.cash_fiat;
      const metSh = shares.silver + shares.gold;
      let phase = "METALLIC_REMONETIZATION";
      if (!crypto.discovered) phase = "NORMAL_FIAT_DIGITAL";
      else if (!crypto.isPublic) phase = "COVERT_EXPLOIT_PHASE";
      else if (crypto.pki > 0.55 && mTrust > 0.65) phase = "PNP_DISCOVERY_SHOCK";
      else if (fiatSh > 0.45) phase = "RSA_COLLAPSE_AND_FIAT_PANIC";
      else if ((metSh + shares.barter) >= 0.55 && metSh >= 0.30 && shares.barter >= 0.15) phase = "HYBRID_BARTER_METALS_EQUILIBRIUM";
      else if (shares.barter > metSh) phase = "BARTER_SCRAMBLE_TRANSITION";

      const mHolders = this.agents.filter((a) => (a.silver_g * this.silverBasketPrice + a.gold_g * this.goldBasketPrice) >= 1.5).length / this.agents.length;
      const regMetrics = {};
      for (const r of this.regions) {
        const loc = this.agentsByRegion[r.id];
        const rt = Math.max(1e-9, RAILS.reduce((s, k) => s + regRailVol[r.id][k], 0));
        regMetrics[r.id] = {
          fiat_trust: loc.reduce((s, a) => s + a.fiat_trust, 0) / Math.max(1, loc.length),
          assay: r.assay, hub: r.hub,
          share_fiat: (regRailVol[r.id].digital_fiat + regRailVol[r.id].cash_fiat) / rt,
          share_barter: regRailVol[r.id].barter / rt,
          share_metals: (regRailVol[r.id].silver + regRailVol[r.id].gold) / rt,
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
        fiat_price_index: this.fiatPriceIndex,
        weekly_inflation_pct: this.weeklyInflation * 100,
        gold_basket_price: this.goldBasketPrice,
        silver_basket_price: this.silverBasketPrice,
        gold_silver_ratio: this.goldBasketPrice / Math.max(1e-6, this.silverBasketPrice),
        share_digital_fiat: shares.digital_fiat,
        share_cash_fiat: shares.cash_fiat,
        share_barter: shares.barter,
        share_silver: shares.silver,
        share_gold: shares.gold,
        real_gdp_index: (realTot / Math.max(1e-9, baseV)) * 100,
        trade_success_rate: completed / Math.max(1, attempted),
        mean_assay_trust: this.regions.reduce((s, r) => s + r.assay, 0) / this.regions.length,
        mean_barter_hub: this.regions.reduce((s, r) => s + r.hub, 0) / this.regions.length,
        metal_holder_share: mHolders,
        region_metrics: regMetrics,
      };
      this.snapshots.push(snap);

      // Events
      if (crypto.discovered && !crypto.isPublic) {
        this.emitOnce("cov", week, "crypto", "Unexplained Bank Reconciliation Anomalies", "Covert constructive P=NP solver silently cracks asymmetric keys.");
      }
      if (crypto.isPublic) {
        this.emitOnce("pub", week, "crypto", "Constructive P = NP Proof Published", "Open-source poly-time SAT solver sparks global cryptographic scramble.");
      }
      if (crypto.isPublic && crypto.rsa2048 < 0.50) {
        this.emitOnce("rsa", week, "crypto", "RSA-2048 Publicly Broken", `Solver reaches ${snap.attack_bits.toFixed(0)} attack bits; TLS root CAs revoked.`);
      }
      if (crypto.isPublic && crypto.ecdsa < 0.50) {
        this.emitOnce("ecdsa", week, "crypto", "ECDSA & Crypto Wallets Compromised", "Digital crypto safe havens collapse alongside RSA.");
      }
      if (crypto.isPublic && crypto.clearing < 0.55) {
        this.emitOnce("clr", week, "monetary", "Digital Clearinghouses Throttle Operations", `Clearing uptime drops to ${(snap.clearing_uptime * 100).toFixed(0)}%; withdrawal caps enforced.`);
      }
      if (snap.mean_fiat_trust < 0.50) {
        this.emitOnce("trust", week, "society", "Fiat Trust Crosses 50% Tipping Point", `Weekly inflation ${snap.weekly_inflation_pct.toFixed(1)}%; social cascade accelerates flight from fiat.`);
      }
      if (metSh + shares.barter > 0.50) {
        this.emitOnce("pf", week, "economy", "Non-Fiat Trade Surpasses 50%", `Barter ${(shares.barter * 100).toFixed(0)}%, Silver ${(shares.silver * 100).toFixed(0)}%, Gold ${(shares.gold * 100).toFixed(0)}%.`);
      }
      if (snap.mean_assay_trust > 0.60) {
        this.emitOnce("assay", week, "economy", "Regional Assay Guilds Standardize Bullion", `Verification trust ${(snap.mean_assay_trust * 100).toFixed(0)}%; Au/Ag ratio ${snap.gold_silver_ratio.toFixed(1)}:1.`);
      }
      if (phase === "HYBRID_BARTER_METALS_EQUILIBRIUM" && (snap.mean_assay_trust > 0.55 || snap.mean_barter_hub > 0.55)) {
        this.emitOnce("eq", week, "economy", "Hybrid Barter + Gold & Silver Equilibrium", `Real GDP stabilizes near ${snap.real_gdp_index.toFixed(1)} (pre-shock=100).`);
      }

      return snap;
    }

    _pickRail(buyer, seller, needed, rv, isWholesale, crypto, localAssay, localHub) {
      const scores = {};
      const fiatCost = rv * this.fiatPriceIndex;
      const inflPen = Math.min(0.85, Math.max(0, this.weeklyInflation * 6.5));
      const minTrust = Math.min(buyer.fiat_trust, seller.fiat_trust);

      if (buyer.digital_fiat >= fiatCost && seller.fiat_trust > 0.16) {
        const rel = crypto.isPublic ? crypto.clearing : 0.99;
        const s = 1.18 * seller.fiat_trust * (0.28 + 0.72 * rel) - inflPen * 0.70 + (isWholesale ? 0.14 : 0.10);
        if (s > 0.14) scores.digital_fiat = s;
      }
      if (buyer.cash_fiat >= fiatCost && seller.fiat_trust > 0.14) {
        const s = 0.98 * seller.fiat_trust - inflPen * 0.85 - (isWholesale ? 0.20 : 0.02);
        if (s > 0.12) scores.cash_fiat = s;
      }
      const agNeed = rv / this.silverBasketPrice;
      if (buyer.silver_g >= agNeed) {
        const fit = rv <= 4.5 ? 0.30 : (rv <= 8.0 ? 0.02 : -0.35);
        const scar = buyer.silver_g < agNeed * 3.0 ? 0.20 : 0;
        const s = 0.10 + 0.88 * (1 - minTrust) + fit - 0.50 * (1 - localAssay) - scar + 0.10 * buyer.metal_affinity;
        if (s > 0.14) scores.silver = s;
      }
      const auNeed = rv / this.goldBasketPrice;
      if (buyer.gold_g >= auNeed) {
        const fit = rv < 3.0 ? -0.65 : (rv < 5.5 ? -0.15 : 0.40);
        const panicW = Math.max(0, 1 - Math.abs(minTrust - 0.38) * 2.2);
        const hoard = 0.40 * this.cfg.gold_hoarding_intensity * (0.35 + 0.65 * panicW) * (isWholesale ? 0.45 : 1.0);
        const scar = buyer.gold_g < auNeed * 3.0 ? 0.22 : 0;
        const s = 0.08 + 0.86 * (1 - minTrust) + fit - 0.54 * (1 - localAssay) - hoard - scar + 0.12 * buyer.metal_affinity;
        if (s > 0.14) scores.gold = s;
      }
      // Barter offer check
      let offer = null, bestSellerInv = 1e9;
      for (const g of GOODS) {
        if (g === needed) continue;
        const q = rv / GOOD_BASE_VALUE[g];
        if (buyer.inv[g] >= q + 0.4 && (seller.inv[g] < 5.5 || this.rng.random() < (0.18 + 0.65 * localHub))) {
          if (seller.inv[g] < bestSellerInv) { bestSellerInv = seller.inv[g]; offer = g; }
        }
      }
      if (offer) {
        const s = 0.06 + 0.80 * (1 - minTrust) + 0.33 * localHub +
          (seller.inv[offer] < 4.5 ? 0.16 : 0) + (buyer.inv[offer] > 8.5 ? 0.06 : 0) +
          (isWholesale ? -0.10 : 0.08) - (buyer.regionId !== seller.regionId ? 0.28 : 0) - 0.08;
        if (s > 0.12) scores.barter = s;
      }
      let bestRail = null, bestVal = -1e9;
      for (const [k, v] of Object.entries(scores)) {
        const nv = v + this.rng.uniform(-0.12, 0.12);
        if (nv > bestVal) { bestVal = nv; bestRail = k; }
      }
      return bestRail;
    }

    _execTrade(rail, buyer, seller, needed, qty, rv, crypto, localAssay, localHub) {
      const cross = buyer.regionId !== seller.regionId;
      if (rail === "digital_fiat") {
        buyer.totalFiat++; seller.totalFiat++;
        if (this.rng.random() > crypto.clearing) { buyer.failedFiat++; seller.failedFiat++; return false; }
        const cost = rv * this.fiatPriceIndex;
        if (buyer.digital_fiat < cost) return false;
        buyer.digital_fiat -= cost; seller.digital_fiat += cost;
      } else if (rail === "cash_fiat") {
        buyer.totalFiat++;
        if (this.rng.random() < (cross ? 0.14 : 0.03)) return false;
        const cost = rv * this.fiatPriceIndex;
        if (buyer.cash_fiat < cost) return false;
        buyer.cash_fiat -= cost; seller.cash_fiat += cost;
      } else if (rail === "silver") {
        if (this.rng.random() < 0.12 + 0.38 * (1 - localAssay) + (cross ? 0.12 : 0)) return false;
        const g = rv / this.silverBasketPrice;
        if (buyer.silver_g < g) return false;
        buyer.silver_g -= g; seller.silver_g += g;
      } else if (rail === "gold") {
        if (this.rng.random() < 0.10 + 0.42 * (1 - localAssay) + (cross ? 0.08 : 0)) return false;
        const g = rv / this.goldBasketPrice;
        if (buyer.gold_g < g) return false;
        buyer.gold_g -= g; seller.gold_g += g;
      } else if (rail === "barter") {
        if (this.rng.random() < 0.18 + 0.44 * (1 - localHub) + (cross ? 0.20 : 0)) return false;
        let offer = null, bestSurp = -1;
        for (const g of GOODS) {
          if (g === needed) continue;
          const q = rv / GOOD_BASE_VALUE[g];
          const surp = buyer.inv[g] - q;
          if (surp >= 0.35 && surp > bestSurp) { bestSurp = surp; offer = g; }
        }
        if (!offer) return false;
        const q = rv / GOOD_BASE_VALUE[offer];
        buyer.inv[offer] -= q; seller.inv[offer] += q;
      }
      seller.inv[needed] -= qty;
      buyer.inv[needed] += qty;
      return true;
    }
  }

  // ==================== UI & Rendering ====================
  const CONTROL_KEYS = [
    "pnp_breakthrough_week", "covert_delay_weeks", "solver_optimization_rate", "pqc_readiness",
    "cb_money_printing", "bank_freeze_severity", "trust_contagion_strength",
    "initial_metal_adoption", "assay_guild_speed", "barter_network_adaptability",
    "gold_hoarding_intensity", "seed",
  ];

  let activeCfg = { ...PRESETS.baseline_collapse };
  let sim = null;
  let playing = false;
  let timer = null;
  let viewWeek = 0;

  const $ = (id) => document.getElementById(id);

  function initUI() {
    const sel = $("preset-select");
    for (const [k, p] of Object.entries(PRESETS)) {
      const opt = document.createElement("option");
      opt.value = k; opt.textContent = p.label;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      activeCfg = { ...PRESETS[sel.value] };
      syncControlsFromCfg();
      resetSim(true);
    });

    for (const key of CONTROL_KEYS) {
      const el = $(`ctrl-${key}`);
      el.addEventListener("input", () => {
        activeCfg[key] = parseFloat(el.value);
        $(`val-${key}`).textContent = el.value;
      });
      el.addEventListener("change", () => resetSim(true));
    }

    $("btn-play").addEventListener("click", togglePlay);
    $("btn-step").addEventListener("click", () => { pause(); stepOnce(); });
    $("btn-instant").addEventListener("click", () => { pause(); runAll(); });
    $("btn-reset").addEventListener("click", () => resetSim(false));
    $("btn-export-json").addEventListener("click", exportJSON);
    $("btn-export-csv").addEventListener("click", exportCSV);

    $("week-scrubber").addEventListener("input", (e) => {
      pause();
      const idx = Math.min(parseInt(e.target.value, 10), Math.max(0, sim.snapshots.length - 1));
      viewWeek = idx;
      renderAll();
    });

    window.addEventListener("resize", renderAll);
    syncControlsFromCfg();
    resetSim(true);
  }

  function syncControlsFromCfg() {
    for (const key of CONTROL_KEYS) {
      const el = $(`ctrl-${key}`);
      el.value = activeCfg[key];
      $(`val-${key}`).textContent = activeCfg[key];
    }
  }

  function resetSim(runImmediately) {
    pause();
    sim = new WorldSimEngine(activeCfg);
    viewWeek = 0;
    if (runImmediately) {
      runAll();
    } else {
      sim.step();
      renderAll();
    }
  }

  function runAll() {
    while (sim.currentWeek < sim.cfg.weeks) sim.step();
    viewWeek = sim.snapshots.length - 1;
    renderAll();
  }

  function stepOnce() {
    if (sim.currentWeek < sim.cfg.weeks) {
      sim.step();
      viewWeek = sim.snapshots.length - 1;
      renderAll();
    }
  }

  function togglePlay() {
    if (playing) { pause(); return; }
    if (sim.currentWeek >= sim.cfg.weeks) {
      sim = new WorldSimEngine(activeCfg);
      viewWeek = 0;
    }
    playing = true;
    $("btn-play").textContent = "Pause";
    timer = setInterval(() => {
      for (let k = 0; k < 2; k++) {
        if (sim.currentWeek < sim.cfg.weeks) sim.step();
      }
      viewWeek = sim.snapshots.length - 1;
      renderAll();
      if (sim.currentWeek >= sim.cfg.weeks) pause();
    }, 45);
  }

  function pause() {
    playing = false;
    $("btn-play").textContent = "Play";
    if (timer) { clearInterval(timer); timer = null; }
  }

  function setupCanvas(id) {
    const c = $(id);
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = 220;
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawAxes(ctx, w, h, pad, yLabels, maxWeek, cursorWeek) {
    ctx.strokeStyle = "rgba(143,163,191,0.16)";
    ctx.fillStyle = "#8fa3bf";
    ctx.font = "11px ui-monospace, monospace";
    const plotW = w - pad.l - pad.r;
    const plotH = h - pad.t - pad.b;

    yLabels.forEach((lbl, i) => {
      const frac = i / (yLabels.length - 1);
      const y = pad.t + plotH * (1 - frac);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(lbl, 4, y + 3);
    });

    for (let yr = 0; yr <= 5; yr++) {
      const wk = yr * 52;
      if (wk > maxWeek) break;
      const x = pad.l + (wk / Math.max(1, maxWeek)) * plotW;
      ctx.fillText(`Y${yr}`, x - 6, h - 5);
    }

    // Current viewWeek cursor
    const cx = pad.l + (cursorWeek / Math.max(1, maxWeek)) * plotW;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(cx, pad.t); ctx.lineTo(cx, h - pad.b); ctx.stroke();
    ctx.setLineDash([]);
  }

  function renderAll() {
    if (!sim || !sim.snapshots.length) return;
    const snaps = sim.snapshots;
    const snap = snaps[Math.min(viewWeek, snaps.length - 1)];

    $("week-display").textContent = `Week ${snap.week} / ${sim.cfg.weeks}`;
    $("week-scrubber").max = Math.max(0, sim.cfg.weeks - 1);
    $("week-scrubber").value = snap.week;

    const badge = $("phase-badge");
    badge.textContent = snap.phase;
    badge.className = "phase-badge" + (
      snap.phase.includes("PANIC") || snap.phase.includes("SHOCK") ? " crisis" :
      snap.phase.includes("HYBRID") || snap.phase.includes("METALLIC") ? " hybrid" : ""
    );

    $("kpi-rsa").textContent = `${(snap.rsa_2048_integrity * 100).toFixed(0)}%`;
    $("kpi-rsa").style.color = snap.rsa_2048_integrity < 0.5 ? "var(--danger)" : "var(--text)";
    $("kpi-bits").textContent = `${snap.attack_bits.toFixed(0)} attack bits`;

    $("kpi-trust").textContent = `${(snap.mean_fiat_trust * 100).toFixed(1)}%`;
    $("kpi-trust").style.color = snap.mean_fiat_trust < 0.4 ? "var(--danger)" : "var(--fiat)";
    $("kpi-infl").textContent = `${snap.weekly_inflation_pct.toFixed(1)}% wkly infl`;

    $("kpi-gdp").textContent = snap.real_gdp_index.toFixed(1);
    $("kpi-success").textContent = `Trade fill: ${(snap.trade_success_rate * 100).toFixed(0)}%`;

    $("kpi-barter").textContent = `${(snap.share_barter * 100).toFixed(1)}%`;
    $("kpi-hub").textContent = `Hub maturity: ${(snap.mean_barter_hub * 100).toFixed(0)}%`;

    $("kpi-metals").textContent = `${(snap.share_silver * 100).toFixed(0)}% / ${(snap.share_gold * 100).toFixed(0)}%`;
    $("kpi-assay").textContent = `Assay trust: ${(snap.mean_assay_trust * 100).toFixed(0)}%`;

    $("kpi-ratio").textContent = `${snap.gold_silver_ratio.toFixed(1)}:1`;
    $("kpi-holders").textContent = `Metal holders: ${(snap.metal_holder_share * 100).toFixed(0)}%`;

    drawRailsChart(snaps, snap.week);
    drawCryptoChart(snaps, snap.week);
    drawGdpChart(snaps, snap.week);
    drawMetalsChart(snaps, snap.week);
    drawMap(snap);
    renderEvents(snap.week);
  }

  function drawRailsChart(snaps, cursorWk) {
    const { ctx, w, h } = setupCanvas("chart-rails");
    const pad = { l: 38, r: 10, t: 10, b: 22 };
    const plotW = w - pad.l - pad.r;
    const plotH = h - pad.t - pad.b;
    const maxWk = sim.cfg.weeks - 1;
    const layers = [
      { key: "share_digital_fiat", color: "#4ea1ff" },
      { key: "share_cash_fiat", color: "#7cc4fa" },
      { key: "share_barter", color: "#34d399" },
      { key: "share_silver", color: "#cbd5e1" },
      { key: "share_gold", color: "#f5b942" },
    ];
    const cumPrev = new Array(snaps.length).fill(0);
    for (const layer of layers) {
      ctx.fillStyle = layer.color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      for (let i = 0; i < snaps.length; i++) {
        const x = pad.l + (snaps[i].week / maxWk) * plotW;
        const y = pad.t + plotH * (1 - Math.min(1, cumPrev[i] + snaps[i][layer.key]));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = snaps.length - 1; i >= 0; i--) {
        const x = pad.l + (snaps[i].week / maxWk) * plotW;
        const y = pad.t + plotH * (1 - Math.min(1, cumPrev[i]));
        ctx.lineTo(x, y);
        cumPrev[i] += snaps[i][layer.key];
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;
    drawAxes(ctx, w, h, pad, ["0%", "50%", "100%"], maxWk, cursorWk);
  }

  function drawLineSeries(ctx, snaps, maxWk, pad, plotW, plotH, series) {
    for (const s of series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 2;
      ctx.beginPath();
      snaps.forEach((pt, i) => {
        const x = pad.l + (pt.week / maxWk) * plotW;
        const val = Math.max(0, Math.min(1, s.fn(pt)));
        const y = pad.t + plotH * (1 - val);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }

  function drawCryptoChart(snaps, cursorWk) {
    const { ctx, w, h } = setupCanvas("chart-crypto");
    const pad = { l: 38, r: 10, t: 10, b: 22 };
    const maxWk = sim.cfg.weeks - 1;
    drawAxes(ctx, w, h, pad, ["0%", "50%", "100%"], maxWk, cursorWk);
    drawLineSeries(ctx, snaps, maxWk, pad, w - pad.l - pad.r, h - pad.t - pad.b, [
      { color: "#f87171", fn: (p) => p.rsa_2048_integrity, width: 2.3 },
      { color: "#a78bfa", fn: (p) => p.clearing_uptime, width: 2 },
      { color: "#4ea1ff", fn: (p) => p.mean_fiat_trust, width: 2.5 },
      { color: "#34d399", fn: (p) => p.pqc_integrity, width: 1.5 },
    ]);
  }

  function drawGdpChart(snaps, cursorWk) {
    const { ctx, w, h } = setupCanvas("chart-gdp");
    const pad = { l: 38, r: 10, t: 10, b: 22 };
    const maxWk = sim.cfg.weeks - 1;
    drawAxes(ctx, w, h, pad, ["0", "60", "120"], maxWk, cursorWk);
    drawLineSeries(ctx, snaps, maxWk, pad, w - pad.l - pad.r, h - pad.t - pad.b, [
      { color: "#38bdf8", fn: (p) => p.real_gdp_index / 120.0, width: 2.5 },
      { color: "#f5b942", fn: (p) => (p.mean_assay_trust * 100) / 120.0, width: 2 },
      { color: "#34d399", fn: (p) => (p.mean_barter_hub * 100) / 120.0, width: 2 },
    ]);
  }

  function drawMetalsChart(snaps, cursorWk) {
    const { ctx, w, h } = setupCanvas("chart-metals");
    const pad = { l: 38, r: 10, t: 10, b: 22 };
    const maxWk = sim.cfg.weeks - 1;
    drawAxes(ctx, w, h, pad, ["0", "50", "100"], maxWk, cursorWk);
    drawLineSeries(ctx, snaps, maxWk, pad, w - pad.l - pad.r, h - pad.t - pad.b, [
      { color: "#f5b942", fn: (p) => p.gold_silver_ratio / 100.0, width: 2.4 },
      { color: "#cbd5e1", fn: (p) => (p.silver_basket_price / 0.10) * 12 / 100.0, width: 2 },
      { color: "#f87171", fn: (p) => (Math.log10(Math.max(10, p.fiat_price_index)) - 1) * 18 / 100.0, width: 1.8 },
    ]);
  }

  function drawMap(snap) {
    const svg = $("world-map");
    const regs = sim.regions;
    const edges = [
      [0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 4], [1, 2],
    ];
    let html = "";
    for (const [i, j] of edges) {
      const a = regs[i], b = regs[j];
      html += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="rgba(143,163,191,0.28)" stroke-width="2" />`;
    }
    for (const r of regs) {
      const m = snap.region_metrics[r.id];
      let fill = "#4ea1ff";
      if (m.share_fiat < 0.45) {
        fill = m.share_metals >= m.share_barter ? "#f5b942" : "#34d399";
      } else if (m.fiat_trust < 0.75) {
        fill = "#f87171";
      }
      html += `
        <g transform="translate(${r.x},${r.y})">
          <circle r="28" fill="${fill}" fill-opacity="0.18" stroke="${fill}" stroke-width="2.2" />
          <text y="-6" text-anchor="middle" fill="#e6edf7" font-size="11" font-weight="700">${r.name}</text>
          <text y="8" text-anchor="middle" fill="#cbd5e1" font-size="9.5">B ${(m.share_barter * 100).toFixed(0)}% · M ${(m.share_metals * 100).toFixed(0)}%</text>
          <text y="20" text-anchor="middle" fill="#8fa3bf" font-size="9">Trust ${(m.fiat_trust * 100).toFixed(0)}%</text>
        </g>
      `;
    }
    svg.innerHTML = html;
  }

  function renderEvents(currentWk) {
    const feed = $("event-feed");
    const visible = sim.events.filter((e) => e.week <= currentWk);
    feed.innerHTML = visible.map((e) => `
      <div class="event-item ${e.category}" data-week="${e.week}">
        <div class="ev-head"><span>${e.title}</span><span class="ev-wk">Week ${e.week}</span></div>
        <div class="ev-detail">${e.detail}</div>
      </div>
    `).join("") || `<div class="ev-detail" style="padding:8px">No major shock events yet (pre-breakthrough baseline).</div>`;

    feed.querySelectorAll(".event-item").forEach((el) => {
      el.addEventListener("click", () => {
        pause();
        viewWeek = Math.min(parseInt(el.dataset.week, 10), sim.snapshots.length - 1);
        renderAll();
      });
    });
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  function exportJSON() {
    downloadFile(`pnp-world-${activeCfg.name}-seed${activeCfg.seed}.json`,
      JSON.stringify({ config: activeCfg, events: sim.events, snapshots: sim.snapshots }, null, 2),
      "application/json");
  }

  function exportCSV() {
    const cols = [
      "week", "phase", "attack_bits", "rsa_2048_integrity", "pki_integrity", "clearing_uptime",
      "mean_fiat_trust", "fiat_price_index", "weekly_inflation_pct", "gold_silver_ratio",
      "share_digital_fiat", "share_cash_fiat", "share_barter", "share_silver", "share_gold",
      "real_gdp_index", "mean_assay_trust", "mean_barter_hub", "metal_holder_share",
    ];
    const lines = [cols.join(",")];
    for (const s of sim.snapshots) {
      lines.push(cols.map((c) => typeof s[c] === "number" ? s[c].toFixed(4) : s[c]).join(","));
    }
    downloadFile(`pnp-world-${activeCfg.name}-seed${activeCfg.seed}.csv`, lines.join("\n"), "text/csv");
  }

  document.addEventListener("DOMContentLoaded", initUI);
})();
