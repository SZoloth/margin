import { describe, it, expect } from "vitest";
import { preserveCase } from "../preserve-case";

describe("preserveCase", () => {
  it("keeps a leading capital", () => {
    expect(preserveCase("Leverage", "use")).toBe("Use");
  });

  it("keeps all caps", () => {
    expect(preserveCase("LEVERAGE", "use")).toBe("USE");
  });

  it("leaves lower case and an empty replacement alone", () => {
    expect(preserveCase("leverage", "use")).toBe("use");
    expect(preserveCase("Leverage", "")).toBe("");
  });

  it("does not shout for a single capital letter", () => {
    expect(preserveCase("I", "we")).toBe("We");
  });

  it("capitalizes the first letter past a replacement's leading space", () => {
    expect(preserveCase("Leverage", " use")).toBe(" Use");
    expect(preserveCase("Leverage", " “use”")).toBe(" “Use”");
  });
});
