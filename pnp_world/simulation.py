"""Core agent-based world simulation engine.

Models the full causal chain:
  Constructive P = NP -> RSA / ECDSA / PKI breakdown -> Digital clearing freeze &
  fiat trust cascade -> Emergent Hybrid Barter + Gold & Silver economy.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
import math
import random
from typing import Any

from .agents import (
    Agent,
    GOODS,
    GOOD_BASE_VALUE,
    Region,
    build_default_regions,
    create_agents,
)
from .config import SimConfig
from .crypto_model import CryptoCollapseModel, CryptoState


RAILS: tuple[str, ...] = ("digital_fiat", "cash_fiat", "barter", "silver", "gold")


@dataclass
class WorldEvent:
    week: int
    category: str   # "crypto" | "monetary" | "society" | "economy"
    title: str
    detail: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class WeekSnapshot:
    week: int
    phase: str

    # Cryptographic health
    attack_bits: float
    rsa_2048_integrity: float
    ecdsa_integrity: float
    pqc_integrity: float
    pki_integrity: float
    clearing_uptime: float

    # Monetary & trust metrics
    mean_fiat_trust: float
    fiat_price_index: float
    weekly_inflation_pct: float
    gold_basket_price: float
    silver_basket_price: float
    gold_silver_ratio: float
    gold_fiat_price: float
    silver_fiat_price: float

    # Settlement shares (fraction of real trade volume)
    share_digital_fiat: float
    share_cash_fiat: float
    share_barter: float
    share_silver: float
    share_gold: float

    # Macro & adaptation metrics
    real_gdp_index: float         # Relative to pre-shock baseline (= 100.0)
    trade_success_rate: float     # Completed trades / attempted trades
    mean_assay_trust: float       # [0..1]
    mean_barter_hub: float        # [0..1]
    metal_holder_share: float     # Fraction of agents holding usable gold or silver
    wealth_gini: float            # Real wealth Gini coefficient [0..1]

    # Conservation audit
    total_gold_g: float
    total_silver_g: float

    # Regional breakdown
    region_metrics: dict[str, dict[str, float]]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SimulationResult:
    config: SimConfig
    snapshots: list[WeekSnapshot]
    events: list[WorldEvent]
    summary: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "config": self.config.to_dict(),
            "summary": self.summary,
            "events": [e.to_dict() for e in self.events],
            "snapshots": [s.to_dict() for s in self.snapshots],
        }


def _gini(values: list[float]) -> float:
    n = len(values)
    if n == 0:
        return 0.0
    xs = sorted(max(0.0, v) for v in values)
    total = sum(xs)
    if total <= 1e-12:
        return 0.0
    weighted = sum((i + 1) * x for i, x in enumerate(xs))
    return (2.0 * weighted) / (n * total) - (n + 1.0) / n


class WorldSimulation:
    """Deterministic, reproducible agent-based world simulation."""

    def __init__(self, config: SimConfig) -> None:
        config.validate()
        self.cfg = config
        self.rng = random.Random(config.seed)
        self.crypto_model = CryptoCollapseModel(config)

        self.regions: list[Region] = build_default_regions()
        self.region_map: dict[str, Region] = {r.id: r for r in self.regions}
        self.agents: list[Agent] = create_agents(
            num_agents=config.num_agents,
            regions=self.regions,
            initial_metal_adoption=config.initial_metal_adoption,
            gold_supply_multiplier=config.gold_supply_multiplier,
            silver_supply_multiplier=config.silver_supply_multiplier,
            rng=self.rng,
        )
        self.agents_by_region: dict[str, list[Agent]] = {r.id: [] for r in self.regions}
        for a in self.agents:
            self.agents_by_region[a.region_id].append(a)

        # Conservation baselines
        self.initial_gold_g: float = sum(a.gold_g for a in self.agents)
        self.initial_silver_g: float = sum(a.silver_g for a in self.agents)
        self.cumulative_mined_gold_g: float = 0.0
        self.cumulative_mined_silver_g: float = 0.0
        self.initial_fiat_supply: float = sum(a.digital_fiat + a.cash_fiat for a in self.agents)

        # Monetary state
        self.fiat_price_index: float = 10.0  # Fiat per 1 real basket unit
        self.gold_basket_price: float = 8.0  # 1g gold = 8 real baskets initially
        self.silver_basket_price: float = 0.10  # 1g silver = 0.10 real baskets (80:1 ratio)
        self.weekly_inflation: float = 0.0005  # ~2.6% annual baseline

        # Baseline GDP tracking (averaged over pre-shock weeks)
        self.baseline_trade_volume: float | None = None
        self._pre_shock_volumes: list[float] = []

        # Event deduplication
        self._triggered_events: set[str] = set()
        self.events: list[WorldEvent] = []
        self.snapshots: list[WeekSnapshot] = []

    def _emit_once(self, key: str, week: int, category: str, title: str, detail: str) -> None:
        if key not in self._triggered_events:
            self._triggered_events.add(key)
            self.events.append(WorldEvent(week=week, category=category, title=title, detail=detail))

    def run(self) -> SimulationResult:
        for week in range(self.cfg.weeks):
            snap = self._step_week(week)
            self.snapshots.append(snap)
        summary = self._build_summary()
        return SimulationResult(
            config=self.cfg,
            snapshots=self.snapshots,
            events=self.events,
            summary=summary,
        )

    def _step_week(self, week: int) -> WeekSnapshot:
        crypto = self.crypto_model.evaluate(week)

        # 1. Production & mining inflow
        self._produce_goods_and_mine(crypto)

        # 2. Banking freeze, cash withdrawals, covert drain, & central bank liquidity printing
        self._monetary_and_banking_step(crypto)

        # 3. Bullion dealers & physical metal circulation market
        self._bullion_exchange_step(crypto)

        # 4. Real goods trade & multi-rail settlement matching
        rail_vol, completed, attempted, region_rail_vol = self._trade_matching_step(crypto)

        # 5. Endogenous price discovery (fiat inflation + gold/silver real purchasing power)
        self._update_prices(crypto, rail_vol)

        # 6. Regional institutional adaptation (Assay Guilds & Barter Hubs)
        self._update_regional_institutions(rail_vol)

        # 7. Agent-level fiat trust update (personal friction + inflation + crypto shock + peer contagion)
        self._update_agent_trust(crypto)

        # 8. Metrics, phase classification, & emergent world events
        snap = self._record_snapshot(week, crypto, rail_vol, completed, attempted, region_rail_vol)
        self._check_events(week, crypto, snap)
        return snap

    def _produce_goods_and_mine(self, crypto: CryptoState) -> None:
        mean_trust = sum(a.fiat_trust for a in self.agents) / len(self.agents)
        mean_adapt = sum(0.5 * (r.assay_trust + r.barter_hub_maturity) for r in self.regions) / len(self.regions)

        # Supply-chain efficiency drops during acute clearing paralysis, then recovers via physical networks
        payment_capacity = max(crypto.clearing_uptime * mean_trust, 0.30 + 0.62 * mean_adapt)
        supply_factor = max(0.68, min(1.0, 0.62 + 0.42 * payment_capacity))

        for a in self.agents:
            if a.role == "producer":
                a.inventory[a.specialty_good] += 3.8 * supply_factor
                other = GOODS[(a.id + 1) % len(GOODS)]
                a.inventory[other] += 0.55 * supply_factor
            elif a.role == "merchant":
                a.inventory[a.specialty_good] += 1.9 * supply_factor
                for g in GOODS:
                    a.inventory[g] += 0.25 * supply_factor
            elif a.role == "bullion_dealer":
                a.inventory[a.specialty_good] += 1.4 * supply_factor
            else:
                # Households produce labor/local craft/home-garden output
                a.inventory[a.specialty_good] += 1.65 * supply_factor

            # Gentle weekly consumption & inventory cap so real economy stays dynamic
            for g in GOODS:
                a.inventory[g] = max(0.0, min(40.0, a.inventory[g] - 0.32))

        # Tiny physical mining inflow (strictly tracked for conservation audit)
        if self.cfg.weekly_mining_rate > 0.0:
            new_gold = self.initial_gold_g * self.cfg.weekly_mining_rate
            new_silver = self.initial_silver_g * self.cfg.weekly_mining_rate
            for r in self.regions:
                if r.mining_share <= 0.0:
                    continue
                local_agents = self.agents_by_region[r.id]
                if not local_agents:
                    continue
                recipients = [a for a in local_agents if a.role in ("bullion_dealer", "producer")] or local_agents
                g_each = (new_gold * r.mining_share) / len(recipients)
                s_each = (new_silver * r.mining_share) / len(recipients)
                for a in recipients:
                    a.gold_g += g_each
                    a.silver_g += s_each
            self.cumulative_mined_gold_g += new_gold
            self.cumulative_mined_silver_g += new_silver

    def _monetary_and_banking_step(self, crypto: CryptoState) -> None:
        # Covert exploits before public disclosure quietly drain digital bank balances
        if crypto.covert_drain_intensity > 0.0:
            drain_rate = 0.012 * crypto.covert_drain_intensity
            for a in self.agents:
                a.digital_fiat *= (1.0 - drain_rate)

        # Bank runs: when clearing degrades or trust falls, agents attempt digital -> cash withdrawals
        if crypto.clearing_uptime < 0.90:
            # Withdrawal cap tightens as bank_freeze_severity rises
            max_withdraw_frac = max(0.02, 0.28 * (1.0 - 0.85 * self.cfg.bank_freeze_severity))
            for a in self.agents:
                if a.fiat_trust < 0.85 and a.digital_fiat > 1.0:
                    desired = a.digital_fiat * min(0.35, (0.90 - a.fiat_trust) * 0.5)
                    actual = min(desired, a.digital_fiat * max_withdraw_frac)
                    a.digital_fiat -= actual
                    a.cash_fiat += actual

        # Central bank emergency bailout & physical banknote printing during crisis
        mean_trust = sum(a.fiat_trust for a in self.agents) / len(self.agents)
        crisis_pressure = max(0.0, 1.0 - crypto.clearing_uptime) * 0.65 + max(0.0, 0.75 - mean_trust) * 0.55
        if crisis_pressure > 0.08 and self.cfg.cb_money_printing > 0.0:
            # Weekly fiat expansion rate scales with printing intensity and crisis depth
            expansion = min(0.14, 0.075 * self.cfg.cb_money_printing * crisis_pressure)
            for a in self.agents:
                # Emergency relief injected mostly as physical cash + some digital credit
                stipend = (a.digital_fiat + a.cash_fiat) * expansion * 0.55 + (self.fiat_price_index * 1.4 * expansion)
                a.cash_fiat += stipend * 0.65
                a.digital_fiat += stipend * 0.35

    def _bullion_exchange_step(self, crypto: CryptoState) -> None:
        """Organic redistribution of conserved gold & silver via dealers and goods-for-metal swaps."""
        dealers = [a for a in self.agents if a.role == "bullion_dealer"]
        if not dealers:
            return

        for a in self.agents:
            if a.role == "bullion_dealer":
                continue
            # Only agents noticing stress actively seek physical metals
            stress = (1.0 - a.fiat_trust) * 0.7 + (1.0 - crypto.pki_integrity) * 0.3
            if stress < 0.12:
                continue

            # Pick a dealer (prefer local region)
            local_dealers = [d for d in dealers if d.region_id == a.region_id]
            dealer = self.rng.choice(local_dealers) if local_dealers else self.rng.choice(dealers)

            # 1) Early phase: convert fiat into silver while dealer still accepts fiat at premium
            if dealer.fiat_trust > 0.22 and (a.cash_fiat > self.fiat_price_index * 2.0):
                fiat_premium = 1.15 + 2.2 * (1.0 - dealer.fiat_trust)
                spend_fiat = min(a.cash_fiat * 0.22, self.fiat_price_index * 3.0)
                real_val = spend_fiat / (self.fiat_price_index * fiat_premium)
                silver_grams = real_val / self.silver_basket_price
                if dealer.silver_g > silver_grams * 2.5 and silver_grams > 0.5:
                    a.cash_fiat -= spend_fiat
                    dealer.cash_fiat += spend_fiat
                    dealer.silver_g -= silver_grams
                    a.silver_g += silver_grams
                    continue

            # 2) Post-fiat phase: some households/producers sell surplus goods for silver/gold (dealer keeps reserve)
            if a.silver_g < 10.0 and self.rng.random() < 0.30:
                best_good = max(GOODS, key=lambda g: a.inventory[g])
                if a.inventory[best_good] > 4.2:
                    qty = min(1.5, a.inventory[best_good] - 3.0)
                    real_val = qty * GOOD_BASE_VALUE[best_good] * 0.85  # dealer spread
                    silver_grams = real_val / self.silver_basket_price
                    if dealer.silver_g > max(120.0, silver_grams * 3.0):
                        a.inventory[best_good] -= qty
                        dealer.inventory[best_good] += qty
                        dealer.silver_g -= silver_grams
                        a.silver_g += silver_grams
                    else:
                        gold_grams = real_val / self.gold_basket_price
                        if dealer.gold_g > max(15.0, gold_grams * 3.5):
                            a.inventory[best_good] -= qty
                            dealer.inventory[best_good] += qty
                            dealer.gold_g -= gold_grams
                            a.gold_g += gold_grams

    def _trade_matching_step(
        self, crypto: CryptoState
    ) -> tuple[dict[str, float], int, int, dict[str, dict[str, float]]]:
        rail_vol: dict[str, float] = {r: 0.0 for r in RAILS}
        region_rail_vol: dict[str, dict[str, float]] = {
            r.id: {rail: 0.0 for rail in RAILS} for r in self.regions
        }
        completed = 0
        attempted = 0

        for a in self.agents:
            a.failed_fiat_tx_last_week = 0
            a.total_fiat_attempts_last_week = 0

        order = list(self.agents)
        self.rng.shuffle(order)

        for buyer in order:
            buyer_region = self.region_map[buyer.region_id]
            for _ in range(self.cfg.trades_per_agent_per_week):
                attempted += 1
                # Determine good needed (prefer lowest inventory)
                needed_good = min(GOODS, key=lambda g: buyer.inventory[g] + self.rng.uniform(0.0, 0.8))

                # Trade size: ~72% small/medium retail, ~28% larger wholesale / inter-regional
                is_wholesale = (buyer.role in ("merchant", "producer", "bullion_dealer") and self.rng.random() < 0.42) or (
                    self.rng.random() < 0.14
                )
                if is_wholesale:
                    qty = self.rng.uniform(3.2, 7.5)
                    # Wholesale trades often cross regions
                    if self.rng.random() < 0.55:
                        seller_pool = self.agents
                    else:
                        seller_pool = self.agents_by_region[buyer.region_id]
                else:
                    qty = self.rng.uniform(0.6, 2.2)
                    seller_pool = self.agents_by_region[buyer.region_id]

                # Pick a candidate seller with sufficient stock
                seller = None
                for _try in range(4):
                    cand = self.rng.choice(seller_pool)
                    if cand.id != buyer.id and cand.inventory[needed_good] >= qty:
                        seller = cand
                        break
                if seller is None:
                    continue

                real_value = qty * GOOD_BASE_VALUE[needed_good]
                seller_region = self.region_map[seller.region_id]
                local_assay = 0.5 * (buyer_region.assay_trust + seller_region.assay_trust)
                local_barter_hub = 0.5 * (buyer_region.barter_hub_maturity + seller_region.barter_hub_maturity)

                rail = self._select_settlement_rail(
                    buyer=buyer,
                    seller=seller,
                    needed_good=needed_good,
                    real_value=real_value,
                    is_wholesale=is_wholesale,
                    crypto=crypto,
                    local_assay=local_assay,
                    local_barter_hub=local_barter_hub,
                )
                if rail is None:
                    continue

                executed = self._execute_trade(
                    rail=rail,
                    buyer=buyer,
                    seller=seller,
                    needed_good=needed_good,
                    qty=qty,
                    real_value=real_value,
                    crypto=crypto,
                    local_assay=local_assay,
                    local_barter_hub=local_barter_hub,
                )
                if executed:
                    completed += 1
                    rail_vol[rail] += real_value
                    region_rail_vol[buyer.region_id][rail] += real_value

        return rail_vol, completed, attempted, region_rail_vol

    def _select_settlement_rail(
        self,
        buyer: Agent,
        seller: Agent,
        needed_good: str,
        real_value: float,
        is_wholesale: bool,
        crypto: CryptoState,
        local_assay: float,
        local_barter_hub: float,
    ) -> str | None:
        scores: dict[str, float] = {}
        fiat_cost = real_value * self.fiat_price_index
        inflation_penalty = min(0.85, max(0.0, self.weekly_inflation * 6.5))
        min_trust = min(buyer.fiat_trust, seller.fiat_trust)

        # 1. Digital Fiat: fast & effortless when PKI & fiat trust are intact
        if buyer.digital_fiat >= fiat_cost and seller.fiat_trust > 0.16:
            perceived_reliability = crypto.clearing_uptime if crypto.pnp_public else 0.99
            score = (
                1.18 * seller.fiat_trust
                * (0.28 + 0.72 * perceived_reliability)
                - inflation_penalty * 0.70
                + (0.14 if is_wholesale else 0.10)
            )
            if score > 0.14:
                scores["digital_fiat"] = score

        # 2. Physical Cash Fiat: offline refuge during early RSA shock; erodes under hyperinflation
        if buyer.cash_fiat >= fiat_cost and seller.fiat_trust > 0.14:
            bulk_penalty = 0.20 if is_wholesale else 0.02
            score = 0.98 * seller.fiat_trust - inflation_penalty * 0.85 - bulk_penalty
            if score > 0.12:
                scores["cash_fiat"] = score

        # 3. Physical Silver: divisible retail medium of exchange; dominates barter once assayed & held
        silver_needed = real_value / self.silver_basket_price
        if buyer.silver_g >= silver_needed:
            assay_friction = 0.50 * (1.0 - local_assay)
            size_fit = 0.30 if real_value <= 4.5 else (0.02 if real_value <= 8.0 else -0.35)
            # Agents prefer keeping a precautionary coin buffer instead of spending their very last silver
            scarcity_caution = 0.20 if buyer.silver_g < silver_needed * 3.0 else 0.0
            desire_to_use_metal = 0.10 + 0.88 * (1.0 - min_trust)
            score = desire_to_use_metal + size_fit - assay_friction - scarcity_caution + 0.10 * buyer.metal_affinity
            if score > 0.14:
                scores["silver"] = score

        # 4. Physical Gold: high-value wholesale & inter-regional settlement; poor small divisibility
        gold_needed = real_value / self.gold_basket_price
        if buyer.gold_g >= gold_needed:
            assay_friction = 0.54 * (1.0 - local_assay)
            if real_value < 3.0:
                size_fit = -0.65
            elif real_value < 5.5:
                size_fit = -0.15
            else:
                size_fit = 0.40
            panic_window = max(0.0, 1.0 - abs(min_trust - 0.38) * 2.2)
            hoard_penalty = 0.40 * self.cfg.gold_hoarding_intensity * (0.35 + 0.65 * panic_window) * (1.0 if not is_wholesale else 0.45)
            scarcity_caution = 0.22 if buyer.gold_g < gold_needed * 3.0 else 0.0
            desire_to_use_metal = 0.08 + 0.86 * (1.0 - min_trust)
            score = desire_to_use_metal + size_fit - assay_friction - hoard_penalty - scarcity_caution + 0.12 * buyer.metal_affinity
            if score > 0.14:
                scores["gold"] = score

        # 5. Hybrid Barter (direct swap or local barter-hub multi-party clearing)
        offer_good = self._find_barter_offer(buyer, seller, needed_good, real_value, local_barter_hub)
        if offer_good is not None:
            hub_bonus = 0.33 * local_barter_hub
            double_coincidence_bonus = 0.16 if seller.inventory[offer_good] < 4.5 else 0.0
            surplus_bonus = 0.06 if buyer.inventory[offer_good] > 8.5 else 0.0
            cross_region_penalty = 0.28 if buyer.region_id != seller.region_id else 0.0
            local_retail_bonus = 0.08 if not is_wholesale else -0.10
            desire = 0.06 + 0.80 * (1.0 - min_trust)
            score = desire + hub_bonus + double_coincidence_bonus + surplus_bonus + local_retail_bonus - cross_region_penalty - 0.08
            if score > 0.12:
                scores["barter"] = score

        if not scores:
            return None

        best_rail = max(scores.items(), key=lambda kv: kv[1] + self.rng.uniform(-0.12, 0.12))[0]
        return best_rail

    def _find_barter_offer(
        self,
        buyer: Agent,
        seller: Agent,
        needed_good: str,
        real_value: float,
        local_barter_hub: float,
    ) -> str | None:
        candidates = []
        for g in GOODS:
            if g == needed_good:
                continue
            qty_needed = real_value / GOOD_BASE_VALUE[g]
            if buyer.inventory[g] >= qty_needed + 0.4:
                seller_wants = seller.inventory[g] < 5.5
                if seller_wants or self.rng.random() < (0.18 + 0.65 * local_barter_hub):
                    candidates.append((seller.inventory[g], g))
        if not candidates:
            return None
        candidates.sort(key=lambda x: x[0])
        return candidates[0][1]

    def _execute_trade(
        self,
        rail: str,
        buyer: Agent,
        seller: Agent,
        needed_good: str,
        qty: float,
        real_value: float,
        crypto: CryptoState,
        local_assay: float,
        local_barter_hub: float,
    ) -> bool:
        cross_region = buyer.region_id != seller.region_id

        if rail == "digital_fiat":
            buyer.total_fiat_attempts_last_week += 1
            seller.total_fiat_attempts_last_week += 1
            if self.rng.random() > crypto.clearing_uptime:
                buyer.failed_fiat_tx_last_week += 1
                seller.failed_fiat_tx_last_week += 1
                return False
            cost = real_value * self.fiat_price_index
            if buyer.digital_fiat < cost:
                return False
            buyer.digital_fiat -= cost
            seller.digital_fiat += cost
            seller.inventory[needed_good] -= qty
            buyer.inventory[needed_good] += qty
            return True

        if rail == "cash_fiat":
            buyer.total_fiat_attempts_last_week += 1
            # Small physical banknote handling / transport friction
            if self.rng.random() < (0.14 if cross_region else 0.03):
                return False
            cost = real_value * self.fiat_price_index
            if buyer.cash_fiat < cost:
                return False
            buyer.cash_fiat -= cost
            seller.cash_fiat += cost
            seller.inventory[needed_good] -= qty
            buyer.inventory[needed_good] += qty
            return True

        if rail == "silver":
            # Physical assay & transport friction: high early, drops sharply as Assay Guilds mature
            fail_prob = 0.12 + 0.38 * (1.0 - local_assay) + (0.12 if cross_region else 0.0)
            if self.rng.random() < fail_prob:
                return False
            grams = real_value / self.silver_basket_price
            if buyer.silver_g < grams:
                return False
            buyer.silver_g -= grams
            seller.silver_g += grams
            seller.inventory[needed_good] -= qty
            buyer.inventory[needed_good] += qty
            return True

        if rail == "gold":
            # Physical assay, security & transport friction
            fail_prob = 0.10 + 0.42 * (1.0 - local_assay) + (0.08 if cross_region else 0.0)
            if self.rng.random() < fail_prob:
                return False
            grams = real_value / self.gold_basket_price
            if buyer.gold_g < grams:
                return False
            buyer.gold_g -= grams
            seller.gold_g += grams
            seller.inventory[needed_good] -= qty
            buyer.inventory[needed_good] += qty
            return True

        if rail == "barter":
            # Double-coincidence / negotiation & logistics friction, eased by regional Barter Hubs
            fail_prob = 0.18 + 0.44 * (1.0 - local_barter_hub) + (0.20 if cross_region else 0.0)
            if self.rng.random() < fail_prob:
                return False
            offer_good = None
            best_surplus = -1.0
            for g in GOODS:
                if g == needed_good:
                    continue
                qty_offer = real_value / GOOD_BASE_VALUE[g]
                surplus = buyer.inventory[g] - qty_offer
                if surplus >= 0.35 and surplus > best_surplus:
                    best_surplus = surplus
                    offer_good = g
            if offer_good is None:
                return False
            qty_offer = real_value / GOOD_BASE_VALUE[offer_good]
            buyer.inventory[offer_good] -= qty_offer
            seller.inventory[offer_good] += qty_offer
            seller.inventory[needed_good] -= qty
            buyer.inventory[needed_good] += qty
            return True

        return False

    def _update_prices(self, crypto: CryptoState, rail_vol: dict[str, float]) -> None:
        total_fiat = sum(a.digital_fiat + a.cash_fiat for a in self.agents)
        supply_ratio = total_fiat / max(1e-6, self.initial_fiat_supply)
        mean_trust = sum(a.fiat_trust for a in self.agents) / len(self.agents)

        # Target fiat price index rises with money supply AND collapsing real money demand
        trust_floor = max(0.06, mean_trust)
        target_fiat_price = 10.0 * supply_ratio * ((0.92 / trust_floor) ** 1.35)
        prev_price = self.fiat_price_index
        # Gradual price-discovery lag (merchants reprice over weeks, accelerating as trust breaks)
        adapt = 0.10 + 0.18 * (1.0 - mean_trust)
        self.fiat_price_index = prev_price * (1.0 - adapt) + target_fiat_price * adapt
        self.weekly_inflation = (self.fiat_price_index - prev_price) / max(1e-6, prev_price)

        # Endogenous Gold & Silver real purchasing power (baskets per gram)
        total_vol = max(1e-6, sum(rail_vol.values()))
        silver_share = rail_vol["silver"] / total_vol
        gold_share = rail_vol["gold"] / total_vol
        flight_to_safety = max(0.0, 0.92 - mean_trust)

        target_gold_val = 8.0 * (1.0 + 1.55 * flight_to_safety + 2.2 * gold_share + 0.55 * self.cfg.gold_hoarding_intensity * flight_to_safety) / (self.cfg.gold_supply_multiplier ** 0.4)
        target_silver_val = 0.10 * (1.0 + 2.1 * flight_to_safety + 7.5 * silver_share) / (self.cfg.silver_supply_multiplier ** 0.4)

        self.gold_basket_price = self.gold_basket_price * 0.88 + target_gold_val * 0.12
        self.silver_basket_price = self.silver_basket_price * 0.88 + target_silver_val * 0.12

    def _update_regional_institutions(self, rail_vol: dict[str, float]) -> None:
        total_vol = max(1e-6, sum(rail_vol.values()))
        metal_share = (rail_vol["silver"] + rail_vol["gold"]) / total_vol
        barter_share = rail_vol["barter"] / total_vol

        for r in self.regions:
            local = self.agents_by_region[r.id]
            if not local:
                continue
            local_trust = sum(a.fiat_trust for a in local) / len(local)
            need = max(0.0, 0.78 - local_trust)
            if need > 0.02:
                assay_gain = 0.45 * self.cfg.assay_guild_speed * need * (0.35 + 1.1 * metal_share) * (0.94 - r.assay_trust)
                r.assay_trust = min(0.94, r.assay_trust + max(0.0, assay_gain))

                barter_gain = 0.45 * self.cfg.barter_network_adaptability * need * (0.40 + 1.1 * barter_share) * (0.88 - r.barter_hub_maturity)
                r.barter_hub_maturity = min(0.88, r.barter_hub_maturity + max(0.0, barter_gain))

    def _update_agent_trust(self, crypto: CryptoState) -> None:
        old_trust = {a.id: a.fiat_trust for a in self.agents}
        public_crypto_shock = (1.0 - crypto.pki_integrity) if crypto.pnp_public else 0.0

        for a in self.agents:
            t = old_trust[a.id]

            # 1. Personal failed digital fiat transactions
            fail_shock = 0.0
            if a.total_fiat_attempts_last_week > 0:
                fail_rate = a.failed_fiat_tx_last_week / a.total_fiat_attempts_last_week
                fail_shock = 0.075 * fail_rate

            # 2. Public RSA/PKI collapse & banking headline panic
            crypto_shock = 0.024 * (public_crypto_shock ** 1.25)

            # 3. Covert drain causes subtle institutional unease before disclosure
            covert_shock = 0.009 * crypto.covert_drain_intensity

            # 4. Observed inflation erodes faith in fiat purchasing power
            infl_shock = max(0.0, min(0.08, (self.weekly_inflation - 0.004) * 0.95))

            # 5. Granovetter peer-network cascade
            contagion = 0.0
            if a.neighbors:
                abandoned_frac = sum(1 for nid in a.neighbors if old_trust[nid] < 0.45) / len(a.neighbors)
                if abandoned_frac > a.trust_threshold:
                    excess = abandoned_frac - a.trust_threshold
                    contagion = self.cfg.trust_contagion_strength * (0.025 + 0.14 * excess)

            # 6. Natural recovery ONLY when crypto/PKI is healthy & inflation is low
            recovery = 0.0
            if crypto.pki_integrity > 0.82 and self.weekly_inflation < 0.01:
                recovery = self.cfg.trust_recovery_rate * (0.92 - t)

            new_t = t - fail_shock - crypto_shock - covert_shock - infl_shock - contagion + recovery
            a.fiat_trust = max(0.02, min(0.99, new_t))

    def _classify_phase(self, crypto: CryptoState, mean_trust: float, rail_shares: dict[str, float]) -> str:
        fiat_share = rail_shares["digital_fiat"] + rail_shares["cash_fiat"]
        metal_share = rail_shares["silver"] + rail_shares["gold"]
        barter_share = rail_shares["barter"]

        if not crypto.pnp_discovered:
            return "NORMAL_FIAT_DIGITAL"
        if crypto.pnp_discovered and not crypto.pnp_public:
            return "COVERT_EXPLOIT_PHASE"
        if crypto.pki_integrity > 0.55 and mean_trust > 0.65:
            return "PNP_DISCOVERY_SHOCK"
        if fiat_share > 0.45:
            return "RSA_COLLAPSE_AND_FIAT_PANIC"
        if (metal_share + barter_share) >= 0.55 and metal_share >= 0.30 and barter_share >= 0.15:
            return "HYBRID_BARTER_METALS_EQUILIBRIUM"
        if barter_share > metal_share:
            return "BARTER_SCRAMBLE_TRANSITION"
        return "METALLIC_REMONETIZATION"

    def _record_snapshot(
        self,
        week: int,
        crypto: CryptoState,
        rail_vol: dict[str, float],
        completed: int,
        attempted: int,
        region_rail_vol: dict[str, dict[str, float]],
    ) -> WeekSnapshot:
        total_vol = sum(rail_vol.values())
        if week < max(4, self.cfg.pnp_breakthrough_week):
            self._pre_shock_volumes.append(total_vol)
            self.baseline_trade_volume = sum(self._pre_shock_volumes) / len(self._pre_shock_volumes)
        base_vol = self.baseline_trade_volume or max(1.0, total_vol)

        shares = {
            r: (rail_vol[r] / total_vol if total_vol > 1e-9 else 0.0)
            for r in RAILS
        }
        mean_trust = sum(a.fiat_trust for a in self.agents) / len(self.agents)
        phase = self._classify_phase(crypto, mean_trust, shares)

        wealths = [
            a.real_wealth(self.fiat_price_index, self.gold_basket_price, self.silver_basket_price)
            for a in self.agents
        ]
        metal_holders = sum(
            1 for a in self.agents
            if (a.silver_g * self.silver_basket_price + a.gold_g * self.gold_basket_price) >= 1.5
        )

        reg_metrics: dict[str, dict[str, float]] = {}
        for r in self.regions:
            local = self.agents_by_region[r.id]
            r_tot = sum(region_rail_vol[r.id].values())
            reg_metrics[r.id] = {
                "fiat_trust": round(sum(a.fiat_trust for a in local) / max(1, len(local)), 4),
                "assay_trust": round(r.assay_trust, 4),
                "barter_hub": round(r.barter_hub_maturity, 4),
                "share_fiat": round((region_rail_vol[r.id]["digital_fiat"] + region_rail_vol[r.id]["cash_fiat"]) / max(1e-9, r_tot), 4),
                "share_barter": round(region_rail_vol[r.id]["barter"] / max(1e-9, r_tot), 4),
                "share_metals": round((region_rail_vol[r.id]["silver"] + region_rail_vol[r.id]["gold"]) / max(1e-9, r_tot), 4),
            }

        return WeekSnapshot(
            week=week,
            phase=phase,
            attack_bits=round(crypto.attack_bits, 2),
            rsa_2048_integrity=round(crypto.rsa_2048_integrity, 4),
            ecdsa_integrity=round(crypto.ecdsa_integrity, 4),
            pqc_integrity=round(crypto.pqc_integrity, 4),
            pki_integrity=round(crypto.pki_integrity, 4),
            clearing_uptime=round(crypto.clearing_uptime, 4),
            mean_fiat_trust=round(mean_trust, 4),
            fiat_price_index=round(self.fiat_price_index, 3),
            weekly_inflation_pct=round(self.weekly_inflation * 100.0, 2),
            gold_basket_price=round(self.gold_basket_price, 3),
            silver_basket_price=round(self.silver_basket_price, 4),
            gold_silver_ratio=round(self.gold_basket_price / max(1e-6, self.silver_basket_price), 2),
            gold_fiat_price=round(self.gold_basket_price * self.fiat_price_index, 2),
            silver_fiat_price=round(self.silver_basket_price * self.fiat_price_index, 2),
            share_digital_fiat=round(shares["digital_fiat"], 4),
            share_cash_fiat=round(shares["cash_fiat"], 4),
            share_barter=round(shares["barter"], 4),
            share_silver=round(shares["silver"], 4),
            share_gold=round(shares["gold"], 4),
            real_gdp_index=round((total_vol / max(1e-9, base_vol)) * 100.0, 2),
            trade_success_rate=round(completed / max(1, attempted), 4),
            mean_assay_trust=round(sum(r.assay_trust for r in self.regions) / len(self.regions), 4),
            mean_barter_hub=round(sum(r.barter_hub_maturity for r in self.regions) / len(self.regions), 4),
            metal_holder_share=round(metal_holders / len(self.agents), 4),
            wealth_gini=round(_gini(wealths), 4),
            total_gold_g=round(sum(a.gold_g for a in self.agents), 4),
            total_silver_g=round(sum(a.silver_g for a in self.agents), 4),
            region_metrics=reg_metrics,
        )

    def _check_events(self, week: int, crypto: CryptoState, snap: WeekSnapshot) -> None:
        if crypto.pnp_discovered and not crypto.pnp_public:
            self._emit_once(
                "covert_pnp",
                week,
                "crypto",
                "Unexplained Interbank Reconciliation Anomalies",
                "Covert constructive P=NP solver is quietly cracking asymmetric keys before public disclosure.",
            )
        if crypto.pnp_public:
            self._emit_once(
                "public_pnp",
                week,
                "crypto",
                "Constructive P = NP Proof Published",
                "Open-source polynomial-time SAT solver released; cryptographic community scrambles to benchmark factoring & discrete log reductions.",
            )
        if crypto.pnp_public and crypto.rsa_2048_integrity < 0.50:
            self._emit_once(
                "rsa_broken",
                week,
                "crypto",
                "RSA-2048 Publicly Broken",
                f"Solver reaches {snap.attack_bits:.0f} effective bits; RSA-2048 keys factored in practical time. Major TLS CAs revoke root certificates.",
            )
        if crypto.pnp_public and crypto.ecdsa_integrity < 0.50:
            self._emit_once(
                "ecdsa_broken",
                week,
                "crypto",
                "ECDSA & Cryptocurrency Wallets Compromised",
                "Elliptic-curve private keys recovered from public keys; crypto networks halt as digital safe havens vanish.",
            )
        if crypto.pnp_public and crypto.clearing_uptime < 0.55:
            self._emit_once(
                "clearing_halt",
                week,
                "monetary",
                "Digital Banking & Clearinghouses Throttle Operations",
                f"Clearing uptime falls to {snap.clearing_uptime*100:.0f}%; banks impose withdrawal limits and emergency manual settlement.",
            )
        if snap.mean_fiat_trust < 0.50:
            self._emit_once(
                "trust_tipping",
                week,
                "society",
                "Fiat Trust Crosses 50% Tipping Point",
                f"Inflation hits {snap.weekly_inflation_pct:.1f}%/week; peer contagion accelerates flight out of fiat into physical goods & bullion.",
            )
        if (snap.share_barter + snap.share_silver + snap.share_gold) > 0.50:
            self._emit_once(
                "post_fiat_majority",
                week,
                "economy",
                "Non-Fiat Settlement Surpasses 50% of World Trade",
                f"Trade split: {snap.share_barter*100:.0f}% Barter, {snap.share_silver*100:.0f}% Silver, {snap.share_gold*100:.0f}% Gold.",
            )
        if snap.mean_assay_trust > 0.60:
            self._emit_once(
                "assay_guilds",
                week,
                "economy",
                "Regional Assay Guilds Standardize Bullion Clearing",
                f"Physical gold/silver verification trust reaches {snap.mean_assay_trust*100:.0f}%; Gold/Silver ratio compresses to {snap.gold_silver_ratio:.1f}:1.",
            )
        if snap.phase == "HYBRID_BARTER_METALS_EQUILIBRIUM" and (snap.mean_assay_trust > 0.55 or snap.mean_barter_hub > 0.55):
            self._emit_once(
                "hybrid_equilibrium",
                week,
                "economy",
                "Hybrid Barter + Gold & Silver Economy Stabilizes",
                f"Real GDP stabilizes at {snap.real_gdp_index:.1f} (pre-shock=100) with silver handling retail, gold clearing wholesale, and barter bridging local liquidity.",
            )

    def _build_summary(self) -> dict[str, Any]:
        snaps = self.snapshots
        final = snaps[-1]
        min_gdp_snap = min(snaps, key=lambda s: s.real_gdp_index)

        def first_week(pred) -> int | None:
            for s in snaps:
                if pred(s):
                    return s.week
            return None

        # Average over final 20 weeks for steady-state shares
        tail = snaps[-min(20, len(snaps)):]
        avg = lambda attr: round(sum(getattr(s, attr) for s in tail) / len(tail), 4)

        expected_gold = self.initial_gold_g + self.cumulative_mined_gold_g
        expected_silver = self.initial_silver_g + self.cumulative_mined_silver_g
        actual_gold = sum(a.gold_g for a in self.agents)
        actual_silver = sum(a.silver_g for a in self.agents)

        return {
            "scenario": self.cfg.name,
            "seed": self.cfg.seed,
            "weeks": self.cfg.weeks,
            "final_phase": final.phase,
            "week_rsa_2048_broken": first_week(lambda s: s.rsa_2048_integrity < 0.50),
            "week_fiat_trust_below_50pct": first_week(lambda s: s.mean_fiat_trust < 0.50),
            "week_post_fiat_majority": first_week(
                lambda s: (s.share_barter + s.share_silver + s.share_gold) > 0.50
            ),
            "trough_gdp_index": min_gdp_snap.real_gdp_index,
            "trough_gdp_week": min_gdp_snap.week,
            "final_gdp_index": round(sum(s.real_gdp_index for s in tail) / len(tail), 2),
            "final_fiat_trust": avg("mean_fiat_trust"),
            "final_share_digital_fiat": avg("share_digital_fiat"),
            "final_share_cash_fiat": avg("share_cash_fiat"),
            "final_share_barter": avg("share_barter"),
            "final_share_silver": avg("share_silver"),
            "final_share_gold": avg("share_gold"),
            "final_gold_silver_ratio": round(sum(s.gold_silver_ratio for s in tail) / len(tail), 2),
            "final_metal_holder_share": avg("metal_holder_share"),
            "final_wealth_gini": avg("wealth_gini"),
            "conservation_gold_error_g": round(abs(actual_gold - expected_gold), 9),
            "conservation_silver_error_g": round(abs(actual_silver - expected_silver), 9),
        }
