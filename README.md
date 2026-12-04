# pnp-world-sim

**What if the locks on digital money broke?**

A what-if simulation you can watch in your browser. A maths breakthrough (P = NP) makes the
encryption behind online banking easy to crack. Payments fail, people stop trusting money, and
trade moves to swapping goods, silver and gold. You watch 240 simulated people live through it,
week by week, for five years.

It is written for people who are not mathematicians or economists. It is a thinking tool, not a
forecast: P = NP is an unsolved question and most experts expect the answer to be no.

```text
A fast way to solve hard puzzles (P = NP)
        -> the locks on online money break (RSA and similar)
        -> payments fail, banks freeze, prices jump, trust in money collapses
        -> trade carries on with swapping, silver and gold
```

## See it

```bash
python3 -m pnp_world serve        # then open http://127.0.0.1:8080  (add --port 8787 to change the port)
```

Needs Python 3.10 or newer and nothing else. No install, no build step. You can also open
`web/index.html` straight from disk: the whole simulation runs in the browser and sends nothing
anywhere.

The page has five parts:

| Part | What it is for |
|---|---|
| **Story** | Five chapters, from normal life to the new normal. Press play, or drag through time. Every square is one person, coloured by how they paid that week. |
| **Scenarios** | Five ready-made versions of the story, and a table comparing them. |
| **Assumptions** | Sliders, each asked as a plain question. Moving one re-runs the five years. |
| **Charts** | The same run, one measure at a time, plus CSV and JSON downloads. |
| **How it works** | What the model does, what it assumes, and a glossary. |

## How far to trust it

- **The starting point is unlikely.** P = NP is open and most experts expect "no". Even a "yes"
  might not come with a method fast enough to use.
- **Every number is a guess.** How fast the cracking tools improve, how people react, how quickly
  coin-testing shops appear: none of it is measured from the real world.
- **The ending is built in.** In this model the locks are never repaired and trust in money never
  comes back. Every run ends without ordinary money, at every slider setting we tried, including
  the extremes (a check in `tests/web_engine_check.js` keeps this statement honest). The settings
  change *when* it happens, *how deep* the slump is, and *what replaces* money.
- **One run is one roll of the dice.** Small differences between two runs are usually luck. See
  the spreads below.

## What the settings change, measured

Browser engine, 240 people, each setting moved from its lowest to its highest slider value with
everything else at the baseline, averaged over seeds 1 to 4. For scale, re-running the baseline
with different seeds moves the lowest point by about 2 points and each final share by 3 to 7.

| Setting | Lowest to highest | What moved |
|---|---|---|
| When the breakthrough happens | week 4 to 60 | The whole story shifts by the same amount |
| How long it is kept secret | 0 to 40 weeks | Everything happens later |
| How long until the tools are fast enough | 1 to 27 weeks | Locks break at week 17 to 43 |
| People who already hold silver or gold | 5 to 70 in 100 | Lowest point of trade: 44 to 52 |
| How quickly coin-testing shops appear | slow to fast | New normal reached at week 95 to 45 |
| How quickly swap markets organise | slow to fast | Final share paid by swapping: 24 to 33 |
| How much money central banks print | none to the most | Prices after a year: about 40 times to several thousand times. Nothing else moves |
| How strictly banks limit withdrawals | loose to strict | Lowest point of trade: 50 to 48 |
| How much people copy their neighbours | little to a lot | Nothing beyond noise |
| How many banks already use newer locks | 0 to 90 in 100 | Collapse starts about a month later |
| How tightly people hold on to gold | loose to tight | Nothing beyond noise |

The last five are folded away on the page under "Five settings that barely change the outcome".
That most of the monetary-policy knobs do nothing to the ending is a property of this model, not
a finding about the world.

## The five scenarios

Python engine, 300 people, 260 weeks, mean ± standard deviation over seeds 1 to 4. Trade is
measured against its level before the shock (100). "Lowest week" is the single worst week.

| Scenario | What changes | Most trade has left money by | Lowest week | Trade at the end | Swapping | Silver | Gold |
|---|---|---:|---:|---:|---:|---:|---:|
| `baseline_collapse` | Published for everyone at once | week 27 | 44 ± 2 | 92 ± 2 | 35 ± 2 | 30 ± 2 | 35 ± 2 |
| `quiet_state_exploit` | Used in secret for 18 weeks first | week 31 to 32 | 47 ± 3 | 92 ± 3 | 35 ± 2 | 30 ± 3 | 35 ± 5 |
| `hyperinflation_bailout` | Central banks print heavily | week 27 | 43 ± 3 | 92 ± 3 | 35 ± 1 | 30 ± 2 | 36 ± 2 |
| `fast_assay_recovery` | More coin owners, fast coin-testing shops | week 27 | 47 ± 2 | 92 ± 3 | 32 ± 3 | 30 ± 3 | 39 ± 5 |
| `high_barter_resilience` | Few coin owners, fast swap markets | week 27 | 42 ± 2 | 91 ± 2 | 37 ± 2 | 31 ± 1 | 33 ± 4 |

Read this table as: the scenarios differ in timing and in a few points of depth, and end up in
nearly the same place. The differences in the final mix are within about one or two standard
deviations.

## From the terminal

```bash
python3 -m pnp_world run --scenario baseline_collapse
python3 -m pnp_world run --scenario hyperinflation_bailout --seed 7 --out-json out/run.json --out-csv out/run.csv
python3 -m pnp_world compare
python3 -m pnp_world sweep --param initial_metal_adoption --values 0.1,0.25,0.45,0.65 --seeds 5
python3 -m pnp_world list-scenarios
```

To make your own scenario, copy a file in `scenarios/`, edit it, and pass its path to `--scenario`.

The page and the terminal run the same model with different random number generators and a
different number of people (240 and 300), so their numbers are close but not identical.

## How the model works

**People and goods.** Five regions (a big city, farmland, factory towns, port towns, mining
country). People are households, producers, shopkeepers or coin dealers. Each week everyone makes
goods (food, fuel, tools, medicine) and tries three times to buy what they are short of.

**The locks** (`pnp_world/crypto_model.py`). At the breakthrough week a practical method for
solving NP problems appears, optionally used in secret first. Its power grows along an S-curve.
RSA-2048, ECDSA and then the newer post-quantum schemes fail as it passes fixed thresholds, and
the share of online payments that go through falls with them. All thresholds and speeds are
assumptions.

**Money and trust** (`pnp_world/simulation.py`). Failed payments, bank withdrawal limits and
central-bank printing push prices up. A person's trust in money falls with their own failed
payments, with inflation, with the public news, and when enough neighbours have given up.

**Paying.** For every purchase the buyer and seller settle on one of five ways to pay: card or
bank, cash, swapping goods, silver, gold. The choice depends on what the buyer holds, how much
both trust money, the size of the purchase (silver suits small ones, gold big ones), whether the
seller wants what the buyer can offer, and how easy it is to check that a coin is real. Coin-testing
shops and swap markets grow as money fails, which is what lets trade recover.

**Bookkeeping.** Silver and gold only move from hand to hand. Trade never creates or destroys
them, and the tests check that the totals balance to within a millionth of a gram. A given seed
always produces exactly the same run.

## Tests

```bash
python3 -m unittest discover -s tests -v    # the Python model and the CLI
node tests/web_engine_check.js              # the browser engine
```

## Putting it online

`.github/workflows/pages.yml` runs both test suites and then publishes the `web/` folder to GitHub
Pages. After pushing the repository to GitHub, set **Settings > Pages > Source** to
**GitHub Actions** once. The workflow has not been run yet, because this repository has not been
pushed anywhere.

## Layout

```text
pnp_world/        Python model and command line
  crypto_model.py   how the locks fail
  agents.py         regions, goods, people
  simulation.py     the weekly loop
  sweep.py          many seeds, many settings
  cli.py            run, compare, sweep, serve
web/              the page (no build step, no dependencies)
  index.html
  style.css
  engine.js         the model, in JavaScript
  app.js            the story, pictures and controls
scenarios/        five ready-made scenarios (JSON)
tests/            unittest suite and the browser-engine check
examples/         using the Python API
```

## License

MIT
