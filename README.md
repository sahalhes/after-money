# P = NP World Simulator (`pnp-world-sim`)

An open-source, zero-dependency, reproducible **agent-based world simulation** exploring a hypothetical constructive **$P = NP$ breakthrough** (Impagliazzo's *Algorithmica* world):

```text
Constructive P = NP Solver
        │
        ▼
RSA-2048 / ECDSA / PKI Collapse  (TLS, interbank clearing & crypto wallets fail)
        │
        ▼
Digital Clearing Freeze + Emergency Fiat Printing + Peer Trust Cascade
        │
        ▼
Emergent Hybrid Economy: Direct Barter + Silver (Retail) + Gold (Wholesale) + Assay Guilds
```

Built so **anyone** can fork, tweak parameters, run deterministic CLI sweeps, or explore the entire 5-year transition live in their browser — **zero external dependencies, zero build step**.

> **Scientific Framing:** $P \stackrel{?}{=} NP$ remains an unsolved Millennium Prize Problem, and the strong consensus in complexity theory is that $P \neq NP$. This simulator treats a practical constructive $P = NP$ solver as a *counterfactual systems-resilience stress test* to model cryptographic dependency, monetary trust tipping points, and physical settlement emergence.

---

## Quick Start (Zero Dependencies)

### 1. Interactive Browser Simulator (1 Command or GitHub Pages)
```bash
python3 -m pnp_world serve
# Open http://127.0.0.1:8080
```
Or simply open `web/index.html` directly in any browser — or enable **GitHub Pages** pointing to `/web` so anyone on the internet can run your simulation live!

### 2. Run a Deterministic World Simulation (CLI)
```bash
# Baseline sudden P=NP collapse (5 years / 260 weeks)
python3 -m pnp_world run --scenario baseline_collapse

# Export full weekly time-series to JSON & CSV
python3 -m pnp_world run --scenario hyperinflation_bailout --seed 7 --out-json out/run.json --out-csv out/run.csv

# Compare all 5 built-in world scenarios side by side
python3 -m pnp_world compare
```

### 3. Run Monte Carlo & Parameter-Grid Sweeps
```bash
# Sweep initial precious-metal adoption across 5 seeds per point
python3 -m pnp_world sweep --param initial_metal_adoption --values 0.1,0.25,0.45,0.65 --seeds 5

# Sweep central bank emergency money printing
python3 -m pnp_world sweep --param cb_money_printing --values 0.0,0.3,0.65,0.95 --seeds 5
```

### 4. Run the Test Suite
```bash
python3 -m unittest discover -s tests -v
```

---

## How the Model Works

The world consists of **5 coupled economic regions** (`Metro Finance`, `Agri Heartland`, `Industrial Core`, `Coastal Trade`, `Mining Frontier`) populated by heterogeneous agents (`households`, `merchants`, `producers`, and `bullion_dealers`) trading 4 real good categories (`food`, `energy`, `craft`, `medicine`) every week over a 5-year (260-week) horizon.

### Layer 1 — Constructive $P = NP$ & Cryptographic Collapse (`pnp_world/crypto_model.py`)
- At `pnp_breakthrough_week`, a constructive polynomial-time SAT solver is discovered (optionally kept secret for `covert_delay_weeks` before public release).
- Community optimization lowers effective constants/exponents along a logistic curve of `attack_bits`.
- **RSA-2048** and **ECDSA-256** break first (compact arithmetic/algebraic circuit reductions), revoking TLS CAs, compromising digital banking signatures, and draining cryptocurrency wallets (eliminating crypto as a safe haven).
- Even lattice-based **PQC** degrades as `attack_bits` climbs, reflecting the theoretical consequence of $P = NP$: *no computational one-way functions exist*, leaving physical/information-theoretic verification.

### Layer 2 — Clearing Paralysis, Bailouts & Fiat Trust Cascade (`pnp_world/simulation.py`)
- As PKI fails, digital clearing uptime crashes, causing failed transactions and bank withdrawal freezes.
- Central banks inject emergency liquidity & physical cash (`cb_money_printing`), driving fiat inflation as real money demand collapses.
- Each agent updates its individual `fiat_trust` from 4 signals: personal failed digital payments, observed inflation, public crypto failure, and a **Granovetter peer-network threshold cascade** across neighbors.

### Layer 3 — Emergent Hybrid Barter + Gold & Silver Economy (`pnp_world/simulation.py`)
Every weekly trade dynamically chooses among 5 settlement rails (`digital_fiat`, `cash_fiat`, `barter`, `silver`, `gold`) based on bilateral trust, balances, transaction size, and physical verification friction:
- **Physical Gold & Silver Conservation:** Every trade transfers grams atomically between buyer and seller (audited to `< 1e-6g` error; `weekly_mining_rate=0` gives exact zero-drift conservation).
- **Natural Bimetallic Stratification:**
  - **Silver** takes over divisible small/medium **retail** trade, driving its real purchasing power up faster than gold and endogenously **compressing the Gold/Silver ratio** from `80:1` down toward `~50:1`.
  - **Gold** anchors **wholesale / inter-regional settlement** and safe-haven reserves (poor divisibility penalizes tiny retail purchases).
  - **Hybrid Barter & Community Barter Hubs** absorb the liquidity gap where physical metal supply is scarce, especially in local retail clusters.
- **Institutional Adaptation:** As fiat fails, regions organically develop **Assay Guilds** (reducing bullion verification friction) and **Barter Hubs / Tally Networks** (easing the double coincidence of wants), driving a realistic U-shaped real GDP trough (`~50`) and partial recovery (`~88–95` vs pre-shock digital baseline `100`).

---

## Built-In Scenarios (`scenarios/`)

| Scenario | Description | RSA Broken | Post-Fiat >50% | Final GDP | Barter | Silver | Gold | Au/Ag Ratio |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `baseline_collapse` | Sudden public $P=NP$ proof at week 16 | Wk 23 | Wk 27 | 89.0 | 36.0% | 30.9% | 33.1% | 52.7:1 |
| `quiet_state_exploit` | 18-week covert exploit draining banks before leak | Wk 23 | Wk 32 | 92.3 | 37.4% | 32.3% | 30.4% | 51.7:1 |
| `hyperinflation_bailout` | Aggressive CB money printing (`0.95`) during freeze | Wk 23 | Wk 27 | 91.4 | 34.9% | 30.4% | 34.7% | 55.1:1 |
| `fast_assay_recovery` | High initial bullion adoption + fast Assay Guilds | Wk 23 | Wk 27 | 89.5 | 29.4% | 29.0% | 41.5% | 57.6:1 |
| `high_barter_resilience` | Metal-scarce world + fast local Barter Hubs | Wk 23 | Wk 27 | 94.8 | 37.7% | 28.8% | 33.5% | 55.5:1 |

*(Measured with default `seed=42`, `num_agents=300`, `weeks=260`.)*

---

## Creating & Sharing Custom Scenarios

Copy any file in `scenarios/`, edit parameters, and run:
```bash
python3 -m pnp_world run --scenario my_world.json
```

Key parameters in `SimConfig`:
- `pnp_breakthrough_week`, `covert_delay_weeks`, `solver_optimization_rate`, `max_attack_bits`
- `pqc_readiness`, `pqc_resistance_factor`
- `cb_money_printing`, `bank_freeze_severity`, `trust_contagion_strength`
- `initial_metal_adoption`, `gold_supply_multiplier`, `silver_supply_multiplier`, `weekly_mining_rate`
- `assay_guild_speed`, `barter_network_adaptability`, `gold_hoarding_intensity`

---

## Repository Layout

```text
pnp-world-sim/
├── pnp_world/           # Zero-dependency Python simulation engine & CLI
│   ├── config.py        # SimConfig schema & JSON scenario loader
│   ├── crypto_model.py  # P=NP solver curve + RSA/ECDSA/PKI/PQC breakdown
│   ├── agents.py        # Regions, goods, heterogeneous agents & peer graph
│   ├── simulation.py    # Weekly ABM loop, conservation audit & event engine
│   ├── sweep.py         # Monte Carlo & parameter-grid sweep engine
│   └── cli.py           # CLI (`run`, `compare`, `sweep`, `serve`)
├── web/                 # Standalone interactive browser simulator (zero build step)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── scenarios/           # 5 reproducible JSON world presets
├── tests/               # Stdlib unittest suite (determinism, conservation, CLI)
└── examples/            # Python API usage example
```

## License

MIT — fork it, run your own world scenarios, host `web/` on GitHub Pages, and open PRs with new presets or institutional modules!
