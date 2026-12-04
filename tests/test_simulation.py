"""Automated unit & invariant tests for pnp-world-sim (stdlib unittest, zero deps)."""

from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from pnp_world.cli import main as cli_main
from pnp_world.config import SimConfig, list_scenarios, load_scenario
from pnp_world.crypto_model import CryptoCollapseModel
from pnp_world.simulation import WorldSimulation
from pnp_world.sweep import run_monte_carlo, run_parameter_sweep


class TestCryptoModel(unittest.TestCase):
    def test_pre_breakthrough_intact_and_monotonic_collapse(self) -> None:
        cfg = SimConfig(pnp_breakthrough_week=15, covert_delay_weeks=0)
        model = CryptoCollapseModel(cfg)

        prev_rsa = 1.0
        for wk in range(0, 80):
            st = model.evaluate(wk)
            if wk < 15:
                self.assertFalse(st.pnp_discovered)
                self.assertEqual(st.rsa_2048_integrity, 1.0)
                self.assertGreater(st.clearing_uptime, 0.99)
            else:
                self.assertTrue(st.pnp_public)
                self.assertLessEqual(st.rsa_2048_integrity, prev_rsa + 1e-9)
                prev_rsa = st.rsa_2048_integrity

        self.assertLess(model.evaluate(60).rsa_2048_integrity, 0.05)
        self.assertLess(model.evaluate(60).ecdsa_integrity, 0.05)

    def test_covert_delay_behavior(self) -> None:
        cfg = SimConfig(pnp_breakthrough_week=10, covert_delay_weeks=15)
        model = CryptoCollapseModel(cfg)
        st_covert = model.evaluate(18)
        self.assertTrue(st_covert.pnp_discovered)
        self.assertFalse(st_covert.pnp_public)
        self.assertGreater(st_covert.clearing_uptime, 0.70)

        st_public = model.evaluate(40)
        self.assertTrue(st_public.pnp_public)
        self.assertLess(st_public.rsa_2048_integrity, 0.15)


class TestSimulationInvariants(unittest.TestCase):
    def test_determinism_fixed_seed(self) -> None:
        cfg = SimConfig(seed=123, weeks=80, num_agents=100)
        r1 = WorldSimulation(cfg).run()
        r2 = WorldSimulation(cfg).run()
        self.assertEqual(r1.summary, r2.summary)
        self.assertEqual([s.to_dict() for s in r1.snapshots], [s.to_dict() for s in r2.snapshots])

    def test_strict_metal_conservation_zero_mining(self) -> None:
        cfg = SimConfig(seed=7, weeks=120, num_agents=120, weekly_mining_rate=0.0)
        sim = WorldSimulation(cfg)
        initial_gold = sim.initial_gold_g
        initial_silver = sim.initial_silver_g
        res = sim.run()

        self.assertLess(res.summary["conservation_gold_error_g"], 1e-6)
        self.assertLess(res.summary["conservation_silver_error_g"], 1e-6)
        self.assertAlmostEqual(res.snapshots[-1].total_gold_g, initial_gold, places=3)
        self.assertAlmostEqual(res.snapshots[-1].total_silver_g, initial_silver, places=3)

    def test_baseline_transitions_to_hybrid_barter_gold_silver(self) -> None:
        cfg = load_scenario("baseline_collapse").with_overrides(num_agents=180)
        res = WorldSimulation(cfg).run()
        s = res.summary

        # Pre-shock digital fiat dominates
        self.assertGreater(res.snapshots[4].share_digital_fiat, 0.65)
        # RSA breaks & fiat trust collapses
        self.assertIsNotNone(s["week_rsa_2048_broken"])
        self.assertIsNotNone(s["week_fiat_trust_below_50pct"])
        self.assertLess(s["final_fiat_trust"], 0.15)
        # Hybrid equilibrium emerges with meaningful barter, silver, and gold shares
        self.assertEqual(s["final_phase"], "HYBRID_BARTER_METALS_EQUILIBRIUM")
        self.assertGreater(s["final_share_barter"], 0.15)
        self.assertGreater(s["final_share_silver"], 0.15)
        self.assertGreater(s["final_share_gold"], 0.15)
        # Gold/Silver ratio compresses from 80:1 due to silver retail remonetization
        self.assertLess(s["final_gold_silver_ratio"], 70.0)
        # Conservation holds even with mining enabled
        self.assertLess(s["conservation_gold_error_g"], 1e-6)
        self.assertLess(s["conservation_silver_error_g"], 1e-6)

    def test_all_builtin_scenarios_load_and_validate(self) -> None:
        names = list_scenarios()
        self.assertGreaterEqual(len(names), 5)
        for name in names:
            cfg = load_scenario(name)
            cfg.validate()
            self.assertEqual(cfg.name, name)


class TestSweepAndCLI(unittest.TestCase):
    def test_monte_carlo_and_parameter_sweep(self) -> None:
        base = SimConfig(weeks=90, num_agents=80)
        mc = run_monte_carlo(base, seeds=[1, 2])
        self.assertEqual(mc["num_runs"], 2)
        self.assertIn("mean_final_gdp", mc)

        pts = run_parameter_sweep(base, "cb_money_printing", [0.2, 0.9], seeds=[1, 2])
        self.assertEqual(len(pts), 2)
        self.assertEqual(pts[0].param_value, 0.2)
        self.assertEqual(pts[1].param_value, 0.9)

    def test_cli_run_exports_json_and_csv(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            jpath = Path(tmp) / "out.json"
            cpath = Path(tmp) / "out.csv"
            rc = cli_main([
                "run",
                "--scenario", "baseline_collapse",
                "--weeks", "40",
                "--agents", "60",
                "--out-json", str(jpath),
                "--out-csv", str(cpath),
            ])
            self.assertEqual(rc, 0)
            self.assertTrue(jpath.is_file())
            self.assertTrue(cpath.is_file())
            data = json.loads(jpath.read_text(encoding="utf-8"))
            self.assertEqual(len(data["snapshots"]), 40)
            lines = cpath.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(len(lines), 41)  # header + 40 weeks


if __name__ == "__main__":
    unittest.main()
