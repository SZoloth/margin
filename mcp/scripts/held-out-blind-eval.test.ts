import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  buildBlindJudgePrompt,
  buildGeneratorPrompt,
  computeRuleLift,
  evaluatePairWithSwap,
  runHeldOutBlindEval,
  splitHeldOutCorpus,
  type CorpusSample,
  type PairOutcome,
  type WritingRule,
} from "./held-out-blind-eval.ts";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const corpusPath = join(scriptDir, "fixtures/held-out-synthetic-corpus.json");
const rulesPath = join(scriptDir, "fixtures/synthetic-rules.json");
const corpus: CorpusSample[] = JSON.parse(readFileSync(corpusPath, "utf8"));
const rules: WritingRule[] = JSON.parse(readFileSync(rulesPath, "utf8"));
const { brief, referenceSample, writingType } = corpus[0];
const candidateA = corpus[1].referenceSample;
const candidateB = corpus[2].referenceSample;

function verdict(winner: "A" | "B" | "tie"): string {
  return JSON.stringify({ winner, confidence: 3, reason: "Test verdict.", rules_helped: [], rules_hurt: [] });
}

describe("held-out corpus split", () => {
  it("splits reproducibly by writing type with disjoint IDs, briefs, and references", () => {
    const split = splitHeldOutCorpus(corpus, 0.5);
    expect(splitHeldOutCorpus([...corpus].reverse(), 0.5)).toEqual(split);
    expect(split.inSample).toHaveLength(15);
    expect(split.heldOut).toHaveLength(15);
    expect(new Set(split.heldOut.slice(0, 5).map((sample) => sample.writingType)).size).toBe(5);

    const trainingIds = new Set(split.inSample.map((sample) => sample.id));
    const trainingText = new Set(split.inSample.flatMap((sample) => [sample.brief, sample.referenceSample]));
    for (const sample of split.heldOut) {
      expect(trainingIds.has(sample.id)).toBe(false);
      expect(trainingText.has(sample.brief)).toBe(false);
      expect(trainingText.has(sample.referenceSample)).toBe(false);
    }
  });

  it("rejects duplicated briefs and references with case or whitespace changes", () => {
    for (const field of ["brief", "referenceSample"] as const) {
      const duplicate = { ...corpus[1], [field]: `\n${corpus[0][field].toUpperCase().replaceAll(" ", "  ")} ` };
      expect(() => splitHeldOutCorpus([corpus[0], duplicate], 0.5)).toThrow("Duplicate corpus briefs or references");
    }
  });
});

describe("prompt boundaries", () => {
  it("gives the generator the brief and only the assigned editorial guidance", () => {
    const coached = buildGeneratorPrompt(brief, rules, writingType);
    const uncoached = buildGeneratorPrompt(brief, null, writingType);
    const ablated = buildGeneratorPrompt(brief, rules.slice(1), writingType);
    for (const prompt of [coached, uncoached, ablated]) {
      expect(prompt).toContain(brief);
      expect(prompt).toContain(writingType);
      expect(prompt).not.toContain(referenceSample);
    }
    for (const { id, instruction } of rules) {
      expect(coached).toContain(instruction);
      expect(coached).not.toContain(id);
      expect(uncoached).not.toContain(instruction);
    }
    expect(ablated).not.toContain(rules[0].instruction);
    expect(ablated).toContain(rules[1].instruction);
  });

  it("gives the judge the reference and A/B drafts without condition labels or rule IDs", () => {
    const prompt = buildBlindJudgePrompt(brief, referenceSample, candidateA, candidateB);
    expect(JSON.parse(prompt)).toMatchObject({ brief, reference: referenceSample, A: candidateA, B: candidateB });
    expect(prompt).not.toMatch(/\b(?:un)?coached\b/i);
    for (const { id, instruction } of rules) {
      expect(prompt).not.toContain(id);
      expect(prompt).not.toContain(instruction);
    }
  });
});

describe("order-swapped scoring", () => {
  const outcomes = [
    ["A", "B", true, true, "coached_win"],
    ["A", "tie", true, false, "coached_win"],
    ["tie", "B", false, true, "coached_win"],
    ["A", "A", true, false, "tie_pos_bias"],
    ["B", "B", false, true, "tie_pos_bias"],
    ["B", "A", false, false, "uncoached_win"],
    ["B", "tie", false, false, "uncoached_win"],
    ["tie", "A", false, false, "uncoached_win"],
    ["tie", "tie", false, false, "tie"],
  ] as const;

  it.each(outcomes)("scores votes %s and %s as the expected outcome", (forward, reverse, wonForward, wonReverse, outcome) => {
    const judge = vi.fn().mockReturnValueOnce(verdict(forward)).mockReturnValueOnce(verdict(reverse));
    expect(evaluatePairWithSwap(brief, referenceSample, candidateA, candidateB, judge)).toMatchObject({
      coachedWonForward: wonForward,
      coachedWonReverse: wonReverse,
      outcome,
      forward: { winner: forward },
      reverse: { winner: reverse },
    });
    expect(judge.mock.calls.map(([prompt]) => JSON.parse(prompt))).toMatchObject([
      { A: candidateA, B: candidateB },
      { A: candidateB, B: candidateA },
    ]);
  });

  it("rejects invalid judge output instead of scoring it as a tie", () => {
    const invalidVerdicts = [
      `\`\`\`json\n${verdict("A")}\n\`\`\``,
      JSON.stringify({ ...JSON.parse(verdict("A")), confidence: 6 }),
      JSON.stringify({ ...JSON.parse(verdict("A")), rules_helped: [rules[0].id] }),
    ];
    for (const response of invalidVerdicts) {
      expect(() => evaluatePairWithSwap(brief, referenceSample, candidateA, candidateB, () => response))
        .toThrow("one JSON verdict");
    }
  });
});

describe("leave-one-rule-out lift", () => {
  const mixed: PairOutcome[] = ["coached_win", "coached_win", "tie_pos_bias", "tie", "tie", "tie"];
  const allLost: PairOutcome[] = ["uncoached_win", "uncoached_win", "uncoached_win", "uncoached_win", "uncoached_win"];

  it("reports zero or balanced discordant pairs as inconclusive rather than pruning", () => {
    expect(computeRuleLift(rules[0].id, mixed, mixed)).toMatchObject({
      winRate: 2 / 6,
      netLift: 0,
      helped: 0,
      hurt: 0,
      pValue: 1,
      pruneRecommendation: "inconclusive",
    });
    expect(computeRuleLift(rules[0].id, allLost, allLost)).toMatchObject({
      winRate: 0,
      winRateWithoutRule: 0,
      netLift: 0,
      helped: 0,
      hurt: 0,
      pValue: 1,
      pruneRecommendation: "inconclusive",
    });
    expect(computeRuleLift(rules[1].id, mixed, ["tie", "coached_win", "coached_win", "tie", "tie", "tie"])).toMatchObject({
      netLift: 0,
      helped: 1,
      hurt: 1,
      pValue: 1,
      pruneRecommendation: "inconclusive",
    });
  });

  it("marks small-sample or high-p directional lift for review before keep or prune", () => {
    expect(computeRuleLift(rules[2].id, mixed, ["coached_win", "tie", "tie", "tie", "tie", "tie"])).toMatchObject({
      helped: 1,
      hurt: 0,
      pruneRecommendation: "review",
    });
    expect(computeRuleLift(rules[3].id, allLost, ["coached_win", "uncoached_win", "uncoached_win", "uncoached_win", "uncoached_win"])).toMatchObject({
      helped: 0,
      hurt: 1,
      netLift: -0.2,
      pruneRecommendation: "review",
    });
    expect(computeRuleLift(rules[4].id, mixed, ["uncoached_win", "tie", "tie", "tie", "tie", "tie"])).toMatchObject({
      helped: 2,
      hurt: 0,
      pruneRecommendation: "review",
    });
  });

  it("recommends keep or prune only when paired discordant wins pass the threshold", () => {
    const fiveWins: PairOutcome[] = ["coached_win", "coached_win", "coached_win", "coached_win", "coached_win"];
    const fiveLosses: PairOutcome[] = ["uncoached_win", "uncoached_win", "uncoached_win", "uncoached_win", "uncoached_win"];
    const kept = computeRuleLift(rules[5].id, fiveWins, fiveLosses);
    expect(kept.helped).toBe(5);
    expect(kept.hurt).toBe(0);
    expect(kept.pValue).toBeCloseTo(0.0625, 4);
    expect(kept.pruneRecommendation).toBe("keep");

    const pruned = computeRuleLift(rules[6].id, fiveLosses, fiveWins);
    expect(pruned.helped).toBe(0);
    expect(pruned.hurt).toBe(5);
    expect(pruned.pValue).toBeCloseTo(0.0625, 4);
    expect(pruned.pruneRecommendation).toBe("prune");
  });
});

describe("mock CLI", () => {
  const options = {
    cwd: join(scriptDir, ".."),
    encoding: "utf8" as const,
    env: { ...process.env, MARGIN_EVAL_CMD: "exit 86", MARGIN_JUDGE_CMD: "exit 87" },
  };
  const args = ["--import", "tsx", "scripts/held-out-blind-eval.ts", "--mock"];

  it("writes deterministic JSON and a Markdown report without model commands", () => {
    const directory = mkdtempSync(join(scriptDir, ".held-out-test-"));
    try {
      const out = join(directory, "report.json");
      const markdown = join(directory, "summary.md");
      const stdout = execFileSync(process.execPath, [
        ...args, "--ablate", "--limit", "5", "--corpus", corpusPath, "--rules", rulesPath,
        "--out", out, "--md-out", markdown,
      ], options);

      const report = runHeldOutBlindEval(corpus, rules, { limit: 5, mock: true, ablate: true });
      expect(JSON.parse(readFileSync(out, "utf8"))).toEqual(report);
      expect(report.results.map(({ sampleId }) => sampleId)).toEqual(report.split.heldOut.slice(0, 5));
      expect(report.ruleLift).toHaveLength(rules.length);
      for (const result of report.results) {
        expect(result.withoutRule.map(({ ruleId }) => ruleId)).toEqual(rules.map(({ id }) => id));
      }
      expect(stdout).toContain("Held-out blind eval (mock). 5 comparisons");
      const contents = readFileSync(markdown, "utf8");
      expect(contents).toContain("These scores only verify the harness.");
      expect(contents).toContain("position-conflict ties");
      expect(contents).toContain("| Omitted rule | With rule | Without rule | Lift (pp) | Helped / Hurt | Paired p | Recommendation |");
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it("rejects input paths outside the worktree before reading them", () => {
    const result = spawnSync(process.execPath, [...args, "--corpus", "../../fixture-outside-worktree.json"], options);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Benchmark file paths must stay inside the worktree.");
  });
});
