# Held-out blind writing rule evaluation

Live judge on synthetic writing fixtures (`gpt-6.2-sol`, isolated read-only, shell disabled, 2026-11-29, `pnpm eval:blind -- --limit 5 --ablate`).

15 in-sample examples and 15 held-out examples.
5 comparisons, 0.0% coached win rate (0 wins, 5 losses, 0 ties, 0 position-conflict ties).

Each draft pair was judged in both orders. Every comparison counts in the win-rate denominator, including ties.

## Rule ablations

Each variant omits one rule and uses the same prompts and baseline drafts as the full profile. Lift is the difference in coached win rates; paired uncertainty uses an exact two-sided McNemar sign test on discordant pairs.

Note: full-profile win rate is at the 0.0% floor, so single-rule ablations cannot distinguish neutral rules from helpful rules masked by another harmful rule. Only `mandatory-analogy` shifted an outcome on the 5-example subset (`-20.0` pp, `0 / 1`, flagged for `review`); larger `N` without that rule is required to score the remaining rules individually.

| Omitted rule | With rule | Without rule | Lift (pp) | Helped / Hurt | Paired p | Recommendation |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| lead-with-point | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| name-the-actor | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| use-available-numbers | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| show-a-consequence | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| cut-filler | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| vary-rhythm | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| preserve-qualifiers | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| match-register | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| uniform-sentence-length | 0.0% | 0.0% | 0.0 | 0 / 0 | 1.00 | inconclusive |
| mandatory-analogy | 0.0% | 20.0% | -20.0 | 0 / 1 | 1.00 | review |
