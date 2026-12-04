"""Agent, region, and real-goods definitions for the world simulation."""

from __future__ import annotations

from dataclasses import dataclass, field
import random


GOODS: tuple[str, ...] = ("food", "energy", "craft", "medicine")

# Real baseline value of 1 unit of each good (in standardized basket units)
GOOD_BASE_VALUE: dict[str, float] = {
    "food": 1.0,
    "energy": 1.25,
    "craft": 1.5,
    "medicine": 2.2,
}


@dataclass
class Region:
    id: str
    name: str
    specialty_good: str
    mining_share: float         # Share of weekly new gold/silver mining output
    initial_metal_bias: float   # Multiplier on local initial gold/silver holdings
    initial_fiat_bias: float    # Multiplier on local initial digital fiat holdings
    assay_trust: float = 0.22   # [0..1] Starts low; rises as local assay guilds emerge
    barter_hub_maturity: float = 0.18  # [0..1] Starts low; rises as barter exchanges organize


def build_default_regions() -> list[Region]:
    return [
        Region(
            id="metro",
            name="Metro Finance",
            specialty_good="medicine",
            mining_share=0.0,
            initial_metal_bias=0.65,
            initial_fiat_bias=1.75,
        ),
        Region(
            id="agri",
            name="Agri Heartland",
            specialty_good="food",
            mining_share=0.05,
            initial_metal_bias=1.05,
            initial_fiat_bias=0.75,
        ),
        Region(
            id="industrial",
            name="Industrial Core",
            specialty_good="craft",
            mining_share=0.10,
            initial_metal_bias=0.90,
            initial_fiat_bias=1.05,
        ),
        Region(
            id="coastal",
            name="Coastal Trade",
            specialty_good="food",
            mining_share=0.10,
            initial_metal_bias=1.20,
            initial_fiat_bias=1.10,
        ),
        Region(
            id="mining",
            name="Mining Frontier",
            specialty_good="energy",
            mining_share=0.75,
            initial_metal_bias=1.60,
            initial_fiat_bias=0.65,
        ),
    ]


@dataclass
class Agent:
    id: int
    role: str                    # "household" | "merchant" | "producer" | "bullion_dealer"
    region_id: str
    specialty_good: str
    digital_fiat: float
    cash_fiat: float
    gold_g: float                # Physical gold in grams
    silver_g: float              # Physical silver in grams
    inventory: dict[str, float] = field(default_factory=dict)
    fiat_trust: float = 0.92     # [0..1]
    trust_threshold: float = 0.45  # Granovetter peer-abandonment threshold
    metal_affinity: float = 0.5  # Preference for physical bullion vs barter
    neighbors: list[int] = field(default_factory=list)
    failed_fiat_tx_last_week: int = 0
    total_fiat_attempts_last_week: int = 0

    def real_goods_value(self) -> float:
        return sum(qty * GOOD_BASE_VALUE[g] for g, qty in self.inventory.items())

    def real_wealth(self, fiat_price_index: float, gold_basket_price: float, silver_basket_price: float) -> float:
        fiat_real = (self.digital_fiat + self.cash_fiat) / max(1e-6, fiat_price_index)
        return (
            fiat_real
            + self.gold_g * gold_basket_price
            + self.silver_g * silver_basket_price
            + self.real_goods_value()
        )


def create_agents(
    num_agents: int,
    regions: list[Region],
    initial_metal_adoption: float,
    gold_supply_multiplier: float,
    silver_supply_multiplier: float,
    rng: random.Random,
) -> list[Agent]:
    """Generate heterogeneous agents distributed across regions with a local + cross-region network."""
    agents: list[Agent] = []
    region_weights = [0.26, 0.22, 0.22, 0.18, 0.12]
    roles = ["household", "merchant", "producer", "bullion_dealer"]
    role_weights = [0.56, 0.20, 0.19, 0.05]

    for i in range(num_agents):
        region = rng.choices(regions, weights=region_weights, k=1)[0]
        role = rng.choices(roles, weights=role_weights, k=1)[0]

        # Specialty good: producers favor regional specialty; others diversify
        if role == "producer" and rng.random() < 0.72:
            specialty = region.specialty_good
        else:
            specialty = rng.choice(GOODS)

        # Fiat holdings (modern baseline: ~90% digital deposits, ~10% physical cash)
        base_fiat = rng.lognormvariate(5.4, 0.55) * region.initial_fiat_bias
        if role == "merchant":
            base_fiat *= 1.35
        elif role == "bullion_dealer":
            base_fiat *= 1.60
        cash_share = rng.uniform(0.06, 0.16)
        digital_fiat = base_fiat * (1.0 - cash_share)
        cash_fiat = base_fiat * cash_share

        # Physical gold & silver holdings: realistic scarcity (dealers + early adopters hold most initially)
        has_metal = role == "bullion_dealer" or rng.random() < initial_metal_adoption
        if role == "bullion_dealer":
            gold_g = rng.uniform(55.0, 120.0) * region.initial_metal_bias * gold_supply_multiplier
            silver_g = rng.uniform(1800.0, 4200.0) * region.initial_metal_bias * silver_supply_multiplier
        elif has_metal:
            gold_g = rng.lognormvariate(1.1, 0.7) * region.initial_metal_bias * gold_supply_multiplier
            silver_g = rng.lognormvariate(4.0, 0.75) * region.initial_metal_bias * silver_supply_multiplier
        else:
            # Small heirloom/jewelry holdings for non-adopters (zero or trace)
            gold_g = (rng.uniform(0.0, 0.6) if rng.random() < 0.20 else 0.0) * gold_supply_multiplier
            silver_g = (rng.uniform(0.0, 14.0) if rng.random() < 0.25 else 0.0) * silver_supply_multiplier

        inventory = {g: rng.uniform(1.5, 4.5) for g in GOODS}
        inventory[specialty] += rng.uniform(4.0, 10.0)

        agent = Agent(
            id=i,
            role=role,
            region_id=region.id,
            specialty_good=specialty,
            digital_fiat=digital_fiat,
            cash_fiat=cash_fiat,
            gold_g=gold_g,
            silver_g=silver_g,
            inventory=inventory,
            fiat_trust=min(0.99, max(0.75, rng.gauss(0.92, 0.04))),
            trust_threshold=min(0.72, max(0.22, rng.gauss(0.46, 0.11))),
            metal_affinity=min(0.95, max(0.15, rng.gauss(0.55 if has_metal else 0.42, 0.15))),
        )
        agents.append(agent)

    # Wire social/trade network: mostly regional neighbors + a few cross-region links
    by_region: dict[str, list[int]] = {}
    for a in agents:
        by_region.setdefault(a.region_id, []).append(a.id)

    for a in agents:
        local_pool = [aid for aid in by_region[a.region_id] if aid != a.id]
        k_local = min(6, len(local_pool))
        nbrs = rng.sample(local_pool, k=k_local) if k_local > 0 else []
        other_pool = [other.id for other in agents if other.region_id != a.region_id]
        if other_pool:
            nbrs.extend(rng.sample(other_pool, k=min(2, len(other_pool))))
        a.neighbors = nbrs

    return agents
