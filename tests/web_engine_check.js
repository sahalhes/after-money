#!/usr/bin/env node
/* Checks for the browser engine (web/engine.js). Run: node tests/web_engine_check.js
 * No dependencies. Exits non-zero on the first failed check.
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const E = require("../web/engine.js");

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check("browser presets match scenarios/*.json (except num_agents)", () => {
  const dir = path.join(__dirname, "..", "scenarios");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  assert.deepStrictEqual(files.map((f) => f.replace(".json", "")), Object.keys(E.PRESETS).sort());
  for (const f of files) {
    const json = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const preset = E.PRESETS[json.name];
    for (const [k, v] of Object.entries(json)) {
      if (k === "description" || k === "num_agents") continue;
      assert.strictEqual(preset[k], v, `${json.name}.${k}: browser ${preset[k]} vs json ${v}`);
    }
  }
});

let baseline;
check("same seed gives the same run", () => {
  baseline = E.runSimulation(E.PRESETS.baseline_collapse);
  const again = E.runSimulation(E.PRESETS.baseline_collapse);
  assert.deepStrictEqual(again.snapshots, baseline.snapshots);
  assert.deepStrictEqual(again.pay.map((p) => Array.from(p)), baseline.pay.map((p) => Array.from(p)));
});

check("the baseline story lands where the page says it does", () => {
  // Wide bounds on purpose: Math.exp/log/pow may differ in the last bit between JS
  // engines, and one flipped decision changes the rest of a run. These hold regardless.
  const s = baseline.summary;
  const between = (v, lo, hi, label) => assert.ok(v >= lo && v <= hi, `${label}: ${v} not in ${lo}..${hi}`);
  between(s.week_locks_broken, 20, 26, "week the main lock breaks");
  between(s.week_money_minority - s.week_locks_broken, 1, 10, "weeks from broken lock to most trade leaving money");
  between(s.trough_gdp, 35, 65, "lowest point of the economy");
  between(s.final_gdp, 80, 105, "economy at the end");
  between(s.final_share_barter, 0.15, 0.55, "final share paid by swapping");
  between(s.final_share_silver, 0.15, 0.55, "final share paid in silver");
  between(s.final_share_gold, 0.15, 0.55, "final share paid in gold");
  between(s.final_gold_silver_ratio, 35, 80, "final gold/silver ratio");
  between(baseline.snapshots[4].share_digital_fiat, 0.9, 1, "card and bank share before the shock");
});

check("payment shares add up and stay in range every week", () => {
  for (const s of baseline.snapshots) {
    const sum = s.share_digital_fiat + s.share_cash_fiat + s.share_barter + s.share_silver + s.share_gold;
    assert.ok(Math.abs(sum - 1) < 1e-9, `week ${s.week}: shares sum to ${sum}`);
    for (const k of ["share_trusting", "clearing_uptime", "metal_holder_share"]) {
      assert.ok(s[k] >= 0 && s[k] <= 1, `week ${s.week}: ${k} = ${s[k]}`);
    }
  }
});

check("one payment code per person per week", () => {
  assert.strictEqual(baseline.pay.length, 260);
  assert.strictEqual(baseline.people.length, 240);
  assert.strictEqual(baseline.regions.reduce((a, r) => a + r.count, 0), 240);
  for (const p of baseline.pay) {
    assert.strictEqual(p.length, 240);
    for (const c of p) assert.ok(c >= 0 && c <= 5);
  }
});

check("gold and silver are never created or destroyed by trade", () => {
  for (const key of Object.keys(E.PRESETS)) {
    const run = key === "baseline_collapse" ? baseline : E.runSimulation(E.PRESETS[key]);
    assert.ok(run.audit.gold_error_g < 1e-6, `${key}: gold drift ${run.audit.gold_error_g} g`);
    assert.ok(run.audit.silver_error_g < 1e-6, `${key}: silver drift ${run.audit.silver_error_g} g`);
  }
});

check("every preset reaches all five chapters, in order, and ends without ordinary money", () => {
  for (const key of Object.keys(E.PRESETS)) {
    const { summary } = E.runSimulation(E.PRESETS[key]);
    const starts = summary.stages.map((s) => s.start);
    for (let i = 0; i < starts.length; i++) {
      assert.notStrictEqual(starts[i], null, `${key}: chapter ${summary.stages[i].id} never starts`);
      if (i > 0) assert.ok(starts[i] > starts[i - 1], `${key}: chapters out of order ${starts}`);
    }
    assert.ok(summary.final_share_fiat < 0.02, `${key}: money still used for ${summary.final_share_fiat}`);
  }
});

check("the 'how long until the tools are fast enough' slider label matches what a run does", () => {
  for (const key of Object.keys(E.PRESETS)) {
    const cfg = E.PRESETS[key];
    const s = key === "baseline_collapse" ? baseline.summary : E.runSimulation(cfg).summary;
    assert.strictEqual(E.weeksUntilLocksBreak(cfg), Math.max(0, s.week_locks_broken - s.week_public), key);
  }
});

check("the ending holds at the extremes of every slider (it is built into the model)", () => {
  // The page tells readers that no slider setting saves ordinary money. Keep that true.
  const extremes = [
    { pqc_readiness: 0.9, cb_money_printing: 0, bank_freeze_severity: 0.1, trust_contagion_strength: 0.1 },
    { pqc_readiness: 0.9, cb_money_printing: 0, bank_freeze_severity: 0.1, trust_contagion_strength: 0.1,
      solver_optimization_rate: 0.10, pnp_breakthrough_week: 60, initial_metal_adoption: 0.05,
      assay_guild_speed: 0.03, barter_network_adaptability: 0.03 },
    { cb_money_printing: 1.0, bank_freeze_severity: 1.0, trust_contagion_strength: 0.8, gold_hoarding_intensity: 0.95 },
  ];
  for (const over of extremes) {
    const { summary } = E.runSimulation({ ...E.DEFAULTS, ...over });
    assert.ok(summary.final_share_fiat < 0.02, `money survives with ${JSON.stringify(over)}: ${summary.final_share_fiat}`);
    assert.ok(summary.final_share_trusting < 0.02, `trust survives with ${JSON.stringify(over)}`);
  }
});

let failed = 0;
for (const [name, fn] of checks) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${err.message}`);
  }
}
console.log(failed ? `\n${failed} of ${checks.length} checks failed` : `\nall ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
