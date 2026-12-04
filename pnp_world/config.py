"""Configuration schema and scenario loader for pnp-world-sim."""

from __future__ import annotations

from dataclasses import dataclass, asdict, fields
import json
from pathlib import Path
from typing import Any


SCENARIOS_DIR = Path(__file__).resolve().parent.parent / "scenarios"


@dataclass
class SimConfig:
    """Complete parameter specification for a world simulation run."""

    name: str = "baseline_collapse"
    description: str = (
        "Sudden public constructive P=NP breakthrough breaks RSA & ECDSA before "
        "PQC migration, collapsing digital fiat clearing and transitioning the "
        "world to a hybrid barter + gold & silver economy."
    )

    # Core run controls
    seed: int = 42
    weeks: int = 260  # 5 years of weekly steps
    num_agents: int = 300
    trades_per_agent_per_week: int = 3

    # Phase 1 & 2: P=NP & Cryptographic Collapse
    pnp_breakthrough_week: int = 16
    covert_delay_weeks: int = 0  # Weeks solver is exploited covertly before public release
    solver_optimization_rate: float = 0.28  # Logistic growth rate of practical attack bits
    solver_midpoint_delay: float = 10.0  # Weeks after breakthrough to hit half max attack power
    max_attack_bits: float = 384.0  # Effective symmetric-equivalent bits broken at maturity
    pqc_readiness: float = 0.15  # Fraction of banking PKI already migrated to non-RSA schemes [0..1]
    pqc_resistance_factor: float = 1.0  # Multiplier on PQC threshold against P=NP solver

    # Phase 3: Central Bank & Fiat Trust Dynamics
    cb_money_printing: float = 0.65  # Emergency liquidity/cash printing intensity [0..1]
    bank_freeze_severity: float = 0.80  # Withdrawal & wire freeze intensity under PKI failure [0..1]
    trust_contagion_strength: float = 0.38  # Peer-network trust cascade strength [0..1]
    trust_recovery_rate: float = 0.015  # Natural slow trust mean-reversion when systems are healthy

    # Phase 4: Hybrid Barter + Gold & Silver Adaptation
    initial_metal_adoption: float = 0.28  # Share of agents starting with meaningful gold/silver reserves [0..1]
    gold_supply_multiplier: float = 1.0  # Scales starting physical gold stock
    silver_supply_multiplier: float = 1.0  # Scales starting physical silver stock
    weekly_mining_rate: float = 0.0003  # New physical bullion inflow per week (~1.5%/yr)
    assay_guild_speed: float = 0.10  # Speed at which local assay guilds reduce metal verification friction
    barter_network_adaptability: float = 0.12  # Speed at which local barter hubs / tally networks form
    gold_hoarding_intensity: float = 0.65  # Tendency to hoard gold during peak fiat panic [0..1]

    def validate(self) -> None:
        if self.weeks < 10:
            raise ValueError("weeks must be >= 10")
        if self.num_agents < 25:
            raise ValueError("num_agents must be >= 25")
        if self.trades_per_agent_per_week < 1:
            raise ValueError("trades_per_agent_per_week must be >= 1")
        if self.pnp_breakthrough_week < 0:
            raise ValueError("pnp_breakthrough_week must be >= 0")
        if self.covert_delay_weeks < 0:
            raise ValueError("covert_delay_weeks must be >= 0")
        if not (0.0 <= self.pqc_readiness <= 1.0):
            raise ValueError("pqc_readiness must be in [0, 1]")
        if not (0.0 <= self.cb_money_printing <= 1.0):
            raise ValueError("cb_money_printing must be in [0, 1]")
        if not (0.0 <= self.bank_freeze_severity <= 1.0):
            raise ValueError("bank_freeze_severity must be in [0, 1]")
        if not (0.0 <= self.initial_metal_adoption <= 1.0):
            raise ValueError("initial_metal_adoption must be in [0, 1]")
        if self.gold_supply_multiplier <= 0 or self.silver_supply_multiplier <= 0:
            raise ValueError("metal supply multipliers must be > 0")
        if self.weekly_mining_rate < 0:
            raise ValueError("weekly_mining_rate must be >= 0")

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "SimConfig":
        valid_keys = {f.name for f in fields(cls)}
        unknown = set(data.keys()) - valid_keys
        if unknown:
            raise ValueError(f"Unknown SimConfig parameter(s): {sorted(unknown)}")
        cfg = cls(**data)
        cfg.validate()
        return cfg

    def with_overrides(self, **overrides: Any) -> "SimConfig":
        data = self.to_dict()
        for key, value in overrides.items():
            if value is not None:
                data[key] = value
        return self.from_dict(data)


def list_scenarios(scenarios_dir: Path | None = None) -> list[str]:
    """Return sorted names of built-in scenario JSON files."""
    directory = scenarios_dir or SCENARIOS_DIR
    if not directory.exists():
        return []
    return sorted(p.stem for p in directory.glob("*.json"))


def load_scenario(name_or_path: str, scenarios_dir: Path | None = None) -> SimConfig:
    """Load a SimConfig from a scenario name (in scenarios/) or explicit JSON file path."""
    candidate = Path(name_or_path)
    if candidate.is_file():
        path = candidate
    else:
        directory = scenarios_dir or SCENARIOS_DIR
        path = directory / (name_or_path if name_or_path.endswith(".json") else f"{name_or_path}.json")
    if not path.is_file():
        available = ", ".join(list_scenarios(scenarios_dir))
        raise FileNotFoundError(
            f"Scenario '{name_or_path}' not found. Available presets: {available}"
        )
    with path.open("r", encoding="utf-8") as f:
        raw = json.load(f)
    return SimConfig.from_dict(raw)
