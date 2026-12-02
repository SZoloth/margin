import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SectionHeader } from "../SectionHeader";

describe("SectionHeader", () => {
  it("renders as h3 element", () => {
    render(<SectionHeader title="Appearance" />);

    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading).toBeInTheDocument();
  });

  it("shows the title in sentence case, like the palette's section labels", () => {
    render(<SectionHeader title="Appearance" />);

    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading).not.toHaveClass("uppercase");
    expect(heading).toHaveTextContent("Appearance");
  });
});
