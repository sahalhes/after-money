"""Command-line interface for pnp-world-sim."""

from __future__ import annotations

import argparse
import csv
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from typing import Any

from .config import SimConfig, list_scenarios, load_scenario
from .simulation import SimulationResult, WorldSimulation
from .sweep import run_monte_carlo, run_parameter_sweep


WEB_DIR = Path(__file__).resolve().parent.parent / "web"


def _export_csv(result: SimulationResult, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "week",
        "phase",
        "attack_bits",
        "rsa_2048_integrity",
        "ecdsa_integrity",
        "pqc_integrity",
        "pki_integrity",
        "clearing_uptime",
        "mean_fiat_trust",
        "fiat_price_index",
        "weekly_inflation_pct",
        "gold_basket_price",
        "silver_basket_price",
        "gold_silver_ratio",
        "gold_fiat_price",
        "silver_fiat_price",
        "share_digital_fiat",
        "share_cash_fiat",
        "share_barter",
        "share_silver",
        "share_gold",
        "real_gdp_index",
        "trade_success_rate",
        "mean_assay_trust",
        "mean_barter_hub",
        "metal_holder_share",
        "wealth_gini",
        "total_gold_g",
        "total_silver_g",
    ]
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for snap in result.snapshots:
            row = {k: getattr(snap, k) for k in fieldnames}
            writer.writerow(row)


def _print_run_report(result: SimulationResult) -> None:
    s = result.summary
    print(f"\n=== P=NP World Simulation :: {s['scenario']} (seed={s['seed']}, {s['weeks']} weeks) ===")
    print(f"Final Phase            : {s['final_phase']}")
    print(f"RSA-2048 Broken        : Week {s['week_rsa_2048_broken']}")
    print(f"Fiat Trust < 50%       : Week {s['week_fiat_trust_below_50pct']}")
    print(f"Post-Fiat Majority     : Week {s['week_post_fiat_majority']}")
    print(f"Real GDP Trough -> End : {s['trough_gdp_index']} (wk {s['trough_gdp_week']}) -> {s['final_gdp_index']} (pre-shock=100)")
    print(f"Final Fiat Trust       : {s['final_fiat_trust']*100:.1f}%")
    print(
        "Final Settlement Mix   : "
        f"Digital Fiat {s['final_share_digital_fiat']*100:.1f}% | "
        f"Cash {s['final_share_cash_fiat']*100:.1f}% | "
        f"Barter {s['final_share_barter']*100:.1f}% | "
        f"Silver {s['final_share_silver']*100:.1f}% | "
        f"Gold {s['final_share_gold']*100:.1f}%"
    )
    print(
        f"Metals & Distribution  : Gold/Silver {s['final_gold_silver_ratio']}:1 | "
        f"Metal Holders {s['final_metal_holder_share']*100:.1f}% | Gini {s['final_wealth_gini']:.3f}"
    )
    print(
        f"Conservation Check     : Gold err={s['conservation_gold_error_g']:.6f}g, "
        f"Silver err={s['conservation_silver_error_g']:.6f}g"
    )
    print("\n--- Timeline of Emergent World Events ---")
    for ev in result.events:
        print(f"  [Wk {ev.week:3d} | {ev.category:8s}] {ev.title} — {ev.detail}")
    print()


def _cmd_run(args: argparse.Namespace) -> int:
    cfg = load_scenario(args.scenario) if args.scenario else SimConfig()
    overrides: dict[str, Any] = {
        "seed": args.seed,
        "weeks": args.weeks,
        "num_agents": args.agents,
        "pnp_breakthrough_week": args.breakthrough_week,
        "cb_money_printing": args.cb_printing,
        "pqc_readiness": args.pqc_readiness,
        "initial_metal_adoption": args.metal_adoption,
        "assay_guild_speed": args.assay_speed,
        "barter_network_adaptability": args.barter_speed,
    }
    cfg = cfg.with_overrides(**overrides)
    result = WorldSimulation(cfg).run()
    _print_run_report(result)

    if args.out_json:
        out_path = Path(args.out_json)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(result.to_dict(), indent=2), encoding="utf-8")
        print(f"Saved JSON to {out_path}")
    if args.out_csv:
        _export_csv(result, Path(args.out_csv))
        print(f"Saved CSV  to {args.out_csv}")
    return 0


def _cmd_compare(args: argparse.Namespace) -> int:
    names = args.scenarios if args.scenarios else list_scenarios()
    print(
        f"\n{'Scenario':26s} {'Final Phase':34s} {'RSA Wk':>6s} {'PF Wk':>6s} "
        f"{'GDP':>6s} {'Fiat%':>6s} {'Bart%':>6s} {'Ag%':>6s} {'Au%':>6s} {'Au/Ag':>6s}"
    )
    print("-" * 116)
    rows = []
    for name in names:
        cfg = load_scenario(name).with_overrides(seed=args.seed, weeks=args.weeks, num_agents=args.agents)
        res = WorldSimulation(cfg).run()
        s = res.summary
        rows.append(s)
        fiat_pct = (s["final_share_digital_fiat"] + s["final_share_cash_fiat"]) * 100
        print(
            f"{s['scenario']:26s} {s['final_phase']:34s} "
            f"{str(s['week_rsa_2048_broken'] or '-'):>6s} "
            f"{str(s['week_post_fiat_majority'] or '-'):>6s} "
            f"{s['final_gdp_index']:6.1f} "
            f"{fiat_pct:6.1f} "
            f"{s['final_share_barter']*100:6.1f} "
            f"{s['final_share_silver']*100:6.1f} "
            f"{s['final_share_gold']*100:6.1f} "
            f"{s['final_gold_silver_ratio']:6.1f}"
        )
    print()
    if args.out_json:
        out = Path(args.out_json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(rows, indent=2), encoding="utf-8")
        print(f"Saved comparison JSON to {out}")
    return 0


def _parse_value(raw: str) -> Any:
    try:
        if "." in raw:
            return float(raw)
        return int(raw)
    except ValueError:
        return raw


def _cmd_sweep(args: argparse.Namespace) -> int:
    cfg = load_scenario(args.scenario) if args.scenario else SimConfig()
    seeds = list(range(args.seed_start, args.seed_start + args.seeds))
    if args.param:
        values = [_parse_value(v.strip()) for v in args.values.split(",") if v.strip()]
        pts = run_parameter_sweep(cfg, args.param, values, seeds)
        print(
            f"\n=== Parameter Sweep: {args.param} ({len(seeds)} seeds/point, scenario={cfg.name}) ===\n"
            f"{'Value':>10s} {'Hybrid%':>8s} {'GDP':>7s} {'Trough':>7s} {'Trust':>7s} "
            f"{'Barter%':>8s} {'Silver%':>8s} {'Gold%':>7s} {'Au/Ag':>7s} {'PF Wk':>7s}"
        )
        print("-" * 88)
        for p in pts:
            print(
                f"{str(p.param_value):>10s} {p.hybrid_equilibrium_rate*100:8.1f} "
                f"{p.mean_final_gdp:7.1f} {p.mean_trough_gdp:7.1f} {p.mean_final_fiat_trust:7.3f} "
                f"{p.mean_share_barter*100:8.1f} {p.mean_share_silver*100:8.1f} {p.mean_share_gold*100:7.1f} "
                f"{p.mean_gold_silver_ratio:7.1f} {str(p.mean_week_post_fiat or '-'):>7s}"
            )
        print()
        if args.out_json:
            Path(args.out_json).write_text(json.dumps([p.to_dict() for p in pts], indent=2), encoding="utf-8")
            print(f"Saved sweep JSON to {args.out_json}")
    else:
        mc = run_monte_carlo(cfg, seeds)
        print(json.dumps({k: v for k, v in mc.items() if k != "runs"}, indent=2))
        if args.out_json:
            Path(args.out_json).write_text(json.dumps(mc, indent=2), encoding="utf-8")
            print(f"Saved Monte Carlo JSON to {args.out_json}")
    return 0


def _cmd_serve(args: argparse.Namespace) -> int:
    if not WEB_DIR.is_dir():
        print(f"Web directory not found at {WEB_DIR}", file=sys.stderr)
        return 1

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *h_args, **h_kwargs):
            super().__init__(*h_args, directory=str(WEB_DIR), **h_kwargs)

        def end_headers(self) -> None:
            # Serve the files as they are on disk, so an edit shows up on refresh.
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Serving interactive P=NP World Simulator at http://{args.host}:{args.port}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pnp-world",
        description="Open-source world simulation: P=NP -> RSA collapse -> Fiat collapse -> Hybrid Barter + Gold & Silver economy.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_run = sub.add_parser("run", help="Run a single deterministic world simulation.")
    p_run.add_argument("--scenario", "-s", default="baseline_collapse", help="Preset name or path to JSON config.")
    p_run.add_argument("--seed", type=int, default=None)
    p_run.add_argument("--weeks", type=int, default=None)
    p_run.add_argument("--agents", type=int, default=None)
    p_run.add_argument("--breakthrough-week", type=int, default=None)
    p_run.add_argument("--cb-printing", type=float, default=None)
    p_run.add_argument("--pqc-readiness", type=float, default=None)
    p_run.add_argument("--metal-adoption", type=float, default=None)
    p_run.add_argument("--assay-speed", type=float, default=None)
    p_run.add_argument("--barter-speed", type=float, default=None)
    p_run.add_argument("--out-json", type=str, default=None)
    p_run.add_argument("--out-csv", type=str, default=None)
    p_run.set_defaults(func=_cmd_run)

    p_cmp = sub.add_parser("compare", help="Compare built-in scenarios side by side.")
    p_cmp.add_argument("scenarios", nargs="*", help="Scenario names (defaults to all built-ins).")
    p_cmp.add_argument("--seed", type=int, default=42)
    p_cmp.add_argument("--weeks", type=int, default=None)
    p_cmp.add_argument("--agents", type=int, default=None)
    p_cmp.add_argument("--out-json", type=str, default=None)
    p_cmp.set_defaults(func=_cmd_compare)

    p_swp = sub.add_parser("sweep", help="Run Monte Carlo or parameter-grid sweep.")
    p_swp.add_argument("--scenario", "-s", default="baseline_collapse")
    p_swp.add_argument("--param", type=str, default=None, help="SimConfig parameter name to sweep.")
    p_swp.add_argument("--values", type=str, default="", help="Comma-separated values for --param.")
    p_swp.add_argument("--seeds", type=int, default=5, help="Number of seeds per point.")
    p_swp.add_argument("--seed-start", type=int, default=1)
    p_swp.add_argument("--out-json", type=str, default=None)
    p_swp.set_defaults(func=_cmd_sweep)

    p_list = sub.add_parser("list-scenarios", help="List available scenario presets.")
    p_list.set_defaults(func=lambda _a: (print("\n".join(list_scenarios())) or 0))

    p_srv = sub.add_parser("serve", help="Launch the interactive browser simulator locally.")
    p_srv.add_argument("--host", default="127.0.0.1")
    p_srv.add_argument("--port", type=int, default=8080)
    p_srv.set_defaults(func=_cmd_serve)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
