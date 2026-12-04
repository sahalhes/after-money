"""Cryptographic collapse model under a hypothetical constructive P = NP breakthrough.

Models Impagliazzo's 'Algorithmica' cascade:
1. A constructive polynomial-time SAT / NP solver is discovered at `pnp_breakthrough_week`.
2. Community & hardware optimization slashes effective exponent/constant factors over time,
   driving `attack_bits` (symmetric-equivalent security broken) upward along a logistic curve.
3. Integer factoring (RSA-2048/4096) and discrete log (ECDSA-256) collapse first due to compact
   arithmetic/algebraic circuit reductions.
4. PKI/TLS & interbank clearing rely on RSA/ECDSA signatures and lose integrity rapidly; even
   lattice-based PQC degrades if the solver reaches high attack_bits, because under P=NP no
   computational one-way function exists.
"""

from __future__ import annotations

from dataclasses import dataclass
import math

from .config import SimConfig


def _sigmoid(x: float) -> float:
    if x >= 35.0:
        return 1.0
    if x <= -35.0:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))


@dataclass
class CryptoState:
    week: int
    pnp_discovered: bool
    pnp_public: bool
    attack_bits: float          # Effective equivalent bits broken by practical solver
    rsa_2048_integrity: float   # [0..1]
    rsa_4096_integrity: float   # [0..1]
    ecdsa_integrity: float      # [0..1] (Bitcoin/Ethereum/WebAuthn/TLS ECDSA)
    pqc_integrity: float        # [0..1] (Lattice/Hash-based PQC under P=NP pressure)
    pki_integrity: float        # [0..1] (TLS CAs, SWIFT, banking auth)
    clearing_uptime: float      # [0..1] (Effective digital payment/clearing throughput)
    covert_drain_intensity: float  # [0..1] (Silent theft before public disclosure)


class CryptoCollapseModel:
    """Computes weekly cryptographic & digital clearing health."""

    # Approximate practical thresholds (in solver effective attack bits) where each primitive breaks
    RSA_2048_MIDPOINT = 112.0
    RSA_4096_MIDPOINT = 148.0
    ECDSA_256_MIDPOINT = 124.0
    PQC_BASE_MIDPOINT = 245.0

    def __init__(self, config: SimConfig) -> None:
        self.cfg = config

    def evaluate(self, week: int) -> CryptoState:
        t0 = self.cfg.pnp_breakthrough_week
        pub_week = t0 + self.cfg.covert_delay_weeks
        discovered = week >= t0
        public = week >= pub_week

        if not discovered:
            return CryptoState(
                week=week,
                pnp_discovered=False,
                pnp_public=False,
                attack_bits=0.0,
                rsa_2048_integrity=1.0,
                rsa_4096_integrity=1.0,
                ecdsa_integrity=1.0,
                pqc_integrity=1.0,
                pki_integrity=1.0,
                clearing_uptime=0.995,
                covert_drain_intensity=0.0,
            )

        # During covert phase, optimization progresses slower (small team vs global open-source)
        if not public:
            elapsed = week - t0
            rate = self.cfg.solver_optimization_rate * 0.55
            midpoint = self.cfg.solver_midpoint_delay * 1.4
            attack_bits = self.cfg.max_attack_bits * 0.55 * _sigmoid(rate * (elapsed - midpoint))
        else:
            # Once public, open-source optimization accelerates sharply from whatever was already achieved
            covert_headstart = self.cfg.covert_delay_weeks * 0.45
            elapsed_eff = (week - pub_week) + covert_headstart
            rate = self.cfg.solver_optimization_rate
            midpoint = self.cfg.solver_midpoint_delay
            attack_bits = self.cfg.max_attack_bits * _sigmoid(rate * (elapsed_eff - midpoint))

        rsa_2048 = _sigmoid((self.RSA_2048_MIDPOINT - attack_bits) / 11.0)
        rsa_4096 = _sigmoid((self.RSA_4096_MIDPOINT - attack_bits) / 13.0)
        ecdsa = _sigmoid((self.ECDSA_256_MIDPOINT - attack_bits) / 11.5)
        pqc_mid = self.PQC_BASE_MIDPOINT * self.cfg.pqc_resistance_factor
        pqc = _sigmoid((pqc_mid - attack_bits) / 20.0)

        # PKI depends mostly on RSA-2048 & ECDSA, partially cushioned by PQC readiness
        legacy_pki = 0.55 * rsa_2048 + 0.15 * rsa_4096 + 0.30 * ecdsa
        pki = (1.0 - self.cfg.pqc_readiness) * legacy_pki + self.cfg.pqc_readiness * pqc

        if not public:
            # Public doesn't know yet, so clearing stays up, but silent exploits drain institutions
            covert_drain = max(0.0, min(1.0, (1.0 - rsa_2048) * 0.85))
            clearing_uptime = max(0.75, 0.995 - covert_drain * 0.18)
        else:
            covert_drain = 0.0
            # Once RSA/PKI breaks publicly, forged payment orders & CA revocation force emergency halts.
            # Offline/manual clearing provides a low floor (~12-22% depending on freeze severity).
            manual_floor = 0.24 - 0.14 * self.cfg.bank_freeze_severity
            digital_component = (pki ** 1.35) * (1.0 - manual_floor)
            clearing_uptime = max(manual_floor, min(0.995, manual_floor + digital_component))

        return CryptoState(
            week=week,
            pnp_discovered=True,
            pnp_public=public,
            attack_bits=attack_bits,
            rsa_2048_integrity=rsa_2048,
            rsa_4096_integrity=rsa_4096,
            ecdsa_integrity=ecdsa,
            pqc_integrity=pqc,
            pki_integrity=pki,
            clearing_uptime=clearing_uptime,
            covert_drain_intensity=covert_drain,
        )
