"""Monte Carlo & parameter-sweep runner for reproducible sensitivity analysis."""

from __future__ import annotations

from dataclasses import dataclass, asdict
import statistics
from typing import Any

from .config import SimConfig
from .simulation import WorldSimulation


@dataclass
class SweepPointResult:
    param_name: str
    param_value: Any
    num_runs: int
    hybrid_equilibrium_rate: float
    mean_final_gdp: float
    stdev_final_gdp: float
    mean_trough_gdp: float
    mean_final_fiat_trust: float
    mean_share_barter: float
    mean_share_silver: float
    mean_share_gold: float
    mean_gold_silver_ratio: float
    mean_week_post_fiat: float | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def run_monte_carlo(base_config: SimConfig, seeds: list[int]) -> dict[str, Any]:
    """Run the same scenario across multiple random seeds and summarize distribution."""
    summaries = []
    for seed in seeds:
        cfg = base_config.with_overrides(seed=seed)
        res = WorldSimulation(cfg).run()
        summaries.append(res.summary)

    def _mean(key: str) -> float:
        return round(statistics.mean(s[key] for s in summaries), 4)

    def _stdev(key: str) -> float:
        vals = [s[key] for s in summaries]
        return round(statistics.stdev(vals), 4) if len(vals) > 1 else 0.0

    post_fiat_weeks = [s["week_post_fiat_majority"] for s in summaries if s["week_post_fiat_majority"] is not None]
    phases: dict[str, int] = {}
    for s in summaries:
        phases[s["final_phase"]] = phases.get(s["final_phase"], 0) + 1

    return {
        "scenario": base_config.name,
        "num_runs": len(seeds),
        "seeds": seeds,
        "phase_counts": phases,
        "mean_final_gdp": round(statistics.mean(s["final_gdp_index"] for s in summaries), 2),
        "stdev_final_gdp": round(statistics.stdev([s["final_gdp_index"] for s in summaries]), 2) if len(summaries) > 1 else 0.0,
        "mean_trough_gdp": round(statistics.mean(s["trough_gdp_index"] for s in summaries), 2),
        "mean_final_fiat_trust": _mean("final_fiat_trust"),
        "mean_share_barter": _mean("final_share_barter"),
        "mean_share_silver": _mean("final_share_silver"),
        "mean_share_gold": _mean("final_share_gold"),
        "mean_gold_silver_ratio": round(statistics.mean(s["final_gold_silver_ratio"] for s in summaries), 2),
        "mean_week_post_fiat": round(statistics.mean(post_fiat_weeks), 1) if post_fiat_weeks else None,
        "runs": summaries,
    }


def run_parameter_sweep(
    base_config: SimConfig,
    param_name: str,
    values: list[Any],
    seeds: list[int],
) -> list[SweepPointResult]:
    """Sweep one SimConfig parameter across values and multiple seeds."""
    results: list[SweepPointResult] = []
    for val in values:
        cfg = base_config.with_overrides(**{param_name: val})
        mc = run_monte_carlo(cfg, seeds)
        hybrid_count = mc["phase_counts"].get("HYBRID_BARTER_METALS_EQUILIBRIUM", 0)
        results.append(
            SweepPointResult(
                param_name=param_name,
                param_value=val,
                num_runs=len(seeds),
                hybrid_equilibrium_rate=round(hybrid_count / max(1, len(seeds)), 4),
                mean_final_gdp=mc["mean_final_gdp"],
                stdev_final_gdp=mc["stdev_final_gdp"],
                mean_trough_gdp=mc["mean_trough_gdp"],
                mean_final_fiat_trust=mc["mean_final_fiat_trust"],
                mean_share_barter=mc["mean_share_barter"],
                mean_share_silver=mc["mean_share_silver"],
                mean_share_gold=mc["mean_share_gold"],
                mean_gold_silver_ratio=mc["mean_gold_silver_ratio"],
                mean_week_post_fiat=mc["mean_week_post_fiat"],
            )
        )
    return results
