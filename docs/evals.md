# Evals

This repo already defines a two-tier harness model in `docs/harness-engineering.md`.
This file is the operator-facing version of that policy.

## Risk Tiers

### Standard

Default tier for most frontend, MCP, config, and docs changes.

### Data-Layer

Treat these as high risk:

- `src-tauri/src/db/**`
- `src-tauri/src/commands/annotations.rs`
- `src-tauri/src/commands/corrections.rs`
- `src-tauri/src/commands/documents.rs`
- `src/lib/text-anchoring.ts`
- `src-tauri/capabilities/**`
- `.github/workflows/**`

## Verification Entry Point

Use `scripts/verify`.

Modes:

- `scripts/verify standard`
- `scripts/verify data-layer`
- `scripts/verify full`

Default is `full`.

## Required Checks

### Standard

- TypeScript typecheck
- Frontend tests
- Frontend build
- MCP tests
- MCP build
- Gap audit

### Data-Layer

- Everything in `standard`
- `cargo check`
- `cargo test`
- `cargo clippy -- -D warnings`

## Behavioral Evals

When relevant, also verify:

- Markdown formatting controls preserve selection, expose pressed state, and serialize to the expected Markdown
- reading and writing changes preserve cursor stability, save freshness, and supported Markdown round-trips
- saved feedback appears in SQLite before any export action
- disabling local learning prevents new correction rows without deleting prior learning data
- editing feedback updates the current unsynthesized signal without duplicating it
- feedback added after synthesis creates a new event
- text anchoring behavior after edits
- correction to rule to artifact chain integrity
- parity between Rust-backed and MCP-backed generated artifacts
- visible error handling instead of silent failure
- generated writing artifacts still reflect the database truth

## Generation Evals

`mcp/scripts/adversarial-test.ts` and `compliance-check.ts` are the loop's proof
instruments: the first measures coached (rules injected) vs uncoached output
quality per document type, the second scores a text file against the live
kill-word / slop / dimension rules.

```bash
cd mcp
pnpm eval:check -- <file>            # score one file
pnpm eval:check -- --type email <f>  # score against a type's rules
pnpm eval:adversarial -- --types email,blog        # coached only
pnpm eval:comparison -- --types email,blog         # coached vs uncoached, saves JSON
```

Generation runs through `evalGenerate()` in `mcp/scripts/shared.ts`, which
pipes the prompt to a command on stdin and reads the result on stdout. The
command is overridable:

- `MARGIN_EVAL_CMD` — any `stdin → stdout` generator. Default:
  `claude --print --model sonnet`. Known working: `poolside` (free local
  model shim). `codex exec`, `devin -p`, and `pi` also fit the contract when
  their auth/config is healthy.

A failed generation surfaces as an error for that sample — a zero-issue or
all-failed run is invalid evidence, not a pass. Comparison runs save to
`mcp/scripts/regression/comparison-<date>.json` (gitignored).

### Held-out blind evaluation

```bash
cd mcp
pnpm eval:blind --mock --ablate --limit 5  # Verify the harness without model calls
pnpm eval:blind --ablate                 # Score with the configured model commands
```

If the `tsx` launcher reports `listen EPERM` on its IPC socket, run `node --import tsx scripts/held-out-blind-eval.ts --mock --ablate --limit 5` from `mcp`.

The public benchmark deterministically holds out half of 30 synthetic briefs and reference passages across email, blog, PRD, outreach, and changelog. Use only the in-sample examples to develop a rule profile. The generator sees the held-out brief and any assigned rules. The judge sees the brief, the reference, and two unlabeled drafts. The harness calls the judge separately in each order and counts a disagreement between winning drafts as `tie_pos_bias`. The win rate includes all ties in its denominator.

`--ablate` leaves out one rule at a time and compares each variant against the same uncoached drafts. Each rule reports paired `helped / hurt` counts and an exact two-sided McNemar sign-test p-value: `inconclusive` when net discordant pairs are zero, `review` when directional with `p > 0.10`, and `keep` or `prune` only when `p <= 0.10`. At a `0%` floor or `100%` ceiling win rate, single-rule ablations cannot separate neutral rules from rules masked by another rule. Use the live scores to investigate individual rules. Mock scores only verify the harness.

`MARGIN_EVAL_CMD` generates drafts. `MARGIN_JUDGE_CMD` scores them and falls back to the generation command. Both read prompts on stdin and write to stdout. The judge must return one JSON verdict. Each example takes four model calls, plus up to three more for each rule you ablate.

`--corpus` and `--rules` accept public JSON fixture paths inside the worktree. Defaults live in `mcp/scripts/fixtures/`. Use `--out` and `--md-out` to choose report paths inside the worktree. By default, the script writes `mcp/scripts/regression/held-out-blind-latest.json` and a Markdown file beside it.

## Release Confidence

Changes are ready to hand off when:

- the correct verify mode passes
- any tier-specific behavioral risks were checked explicitly
- new constraints or failure modes were documented in `docs/invariants.md` or `docs/troubleshooting.md`
- production escapes, if any, are captured in `.harness/gaps.jsonl`
- both product pillars were checked explicitly when a change touches their shared editor and feedback flow
