#!/usr/bin/env python3
"""Example: compare scenarios & run a sensitivity sweep on Central Bank printing."""

from pathlib import Path
import json

from pnp_world import load_scenario, WorldSimulation
from pnp_world.sweep import run_parameter_sweep


def main() -> None:
    cfg = load_scenario("baseline_collapse")
    result = WorldSimulation(cfg).run()
    print(f"Baseline final phase: {result.summary['final_phase']}")
    print(
        f"Settlement mix: Barter={result.summary['final_share_barter']*100:.1f}%, "
        f"Silver={result.summary['final_share_silver']*100:.1f}%, "
        f"Gold={result.summary['final_share_gold']*100:.1f}%"
    )

    print("\nRunning sensitivity sweep on initial_metal_adoption (3 seeds each)...")
    sweep_cfg = cfg.with_overrides(num_agents=180)
    points = run_parameter_sweep(
        sweep_cfg,
        param_name="initial_metal_adoption",
        values=[0.10, 0.25, 0.45, 0.65],
        seeds=[1, 2, 3],
    )
    for pt in points:
        print(
            f"  adoption={pt.param_value:.2f} -> GDP={pt.mean_final_gdp:.1f}, "
            f"Barter={pt.mean_share_barter*100:.1f}%, Silver={pt.mean_share_silver*100:.1f}%, "
            f"Gold={pt.mean_share_gold*100:.1f}%, Au/Ag={pt.mean_gold_silver_ratio:.1f}:1"
        )

    out = Path("example_sweep_results.json")
    out.write_text(json.dumps([p.to_dict() for p in points], indent=2), encoding="utf-8")
    print(f"\nWrote {out}")


if __name__ == "__main__":
    main()
