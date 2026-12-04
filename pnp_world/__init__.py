"""pnp-world-sim: World simulation of P=NP -> RSA collapse -> Fiat collapse -> Hybrid Barter + Gold & Silver."""

from .config import SimConfig, load_scenario, list_scenarios
from .simulation import WorldSimulation, SimulationResult, WeekSnapshot

__all__ = [
    "SimConfig",
    "load_scenario",
    "list_scenarios",
    "WorldSimulation",
    "SimulationResult",
    "WeekSnapshot",
]
__version__ = "0.1.0"
