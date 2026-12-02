import { render, waitFor, act } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { Reader } from "@/components/editor/Reader";
import { applyAcceptedCorrection } from "../apply-accepted-correction";

describe("applyAcceptedCorrection", () => {
  it("replaces the text inside the targeted highlight instead of the first duplicate match", async () => {
    let editorRef: Editor | null = null;

    render(
      <Reader
        content={`<p><mark data-color="yellow" data-highlight-id="h-1">duplicate phrase</mark> before <mark data-color="yellow" data-highlight-id="h-2">duplicate phrase</mark>.</p>`}
        onUpdate={() => {}}
        isLoading={false}
        onEditorReady={(editor) => {
          editorRef = editor;
        }}
      />,
    );

    await waitFor(() => {
      expect(editorRef).toBeTruthy();
    });

    // Use sync act() — avoids async act() hang caused by TipTap's pending state updates
    // in React 19 (async act() waits indefinitely for the scheduler to drain).
    act(() => {
      expect(
        applyAcceptedCorrection(
          editorRef!,
          "h-2",
          "duplicate phrase",
          "specific phrase",
        ),
      ).toBe(true);
    });

    await waitFor(() => {
      const html = editorRef!.getHTML();
      expect(html).toContain('data-highlight-id="h-1">duplicate phrase</mark>');
      expect(html).toContain('data-highlight-id="h-2">specific phrase</mark>');
    }, { timeout: 10000 });
  });

  it("returns false and leaves the document unchanged when the highlight is missing", async () => {
    let editorRef: Editor | null = null;

    render(
      <Reader
        content={'<p><mark data-color="yellow" data-highlight-id="h-1">duplicate phrase</mark></p>'}
        onUpdate={() => {}}
        isLoading={false}
        onEditorReady={(editor) => {
          editorRef = editor;
        }}
      />,
    );

    await waitFor(() => {
      expect(editorRef).toBeTruthy();
    });

    const before = editorRef!.getHTML();

    await act(async () => {
      expect(
        applyAcceptedCorrection(
          editorRef!,
          "missing-highlight",
          "duplicate phrase",
          "specific phrase",
        ),
      ).toBe(false);
    });

    expect(editorRef!.getHTML()).toBe(before);
  });

  it("refuses a match that spans unmarked text between two fragments of the highlight", async () => {
    let editorRef: Editor | null = null;

    render(
      <Reader
        content={`<p><mark data-color="yellow" data-highlight-id="h-1">alpha </mark>KEEP THIS <mark data-color="yellow" data-highlight-id="h-1">beta</mark></p>`}
        onUpdate={() => {}}
        isLoading={false}
        onEditorReady={(editor) => {
          editorRef = editor;
        }}
      />,
    );

    await waitFor(() => {
      expect(editorRef).toBeTruthy();
    });

    const before = editorRef!.getHTML();

    act(() => {
      expect(
        applyAcceptedCorrection(editorRef!, "h-1", "alpha beta", "gamma"),
      ).toBe(false);
    });

    expect(editorRef!.getHTML()).toBe(before);
    expect(editorRef!.getText()).toContain("KEEP THIS");
  });

  it("refuses while another document loads, leaving the correction pending", async () => {
    let editorRef: Editor | null = null;
    const props = {
      content: '<p><mark data-color="yellow" data-highlight-id="h-1">duplicate phrase</mark></p>',
      onUpdate: () => {},
      isLoading: false,
      onEditorReady: (editor: Editor) => {
        editorRef = editor;
      },
    };
    const { rerender } = render(<Reader {...props} locked />);
    await waitFor(() => {
      expect(editorRef).toBeTruthy();
    });

    act(() => {
      expect(applyAcceptedCorrection(editorRef!, "h-1", "duplicate phrase", "specific phrase")).toBe(false);
    });
    expect(editorRef!.getHTML()).toContain("duplicate phrase");

    act(() => rerender(<Reader {...props} locked={false} />));
    act(() => {
      expect(applyAcceptedCorrection(editorRef!, "h-1", "duplicate phrase", "specific phrase")).toBe(true);
    });
  });
});
