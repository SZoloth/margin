#!/usr/bin/env node
// Drives Margin's frontend in Chromium against the browser stubs (pnpm dev).
// Usage: node .claude/skills/verify-margin/scripts/drive.mjs <journey|doctor|list> [--theme light|dark|both] [--width PX] [--out DIR] [--url URL] [--keep-server]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const command = args[0] ?? "list";
const url = flag("url", "http://localhost:1420");
const width = Number(flag("width", "1440"));
const themes = flag("theme", "light") === "both" ? ["light", "dark"] : [flag("theme", "light")];
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.resolve(flag("out", path.join(tmpdir(), "margin-verify", `${stamp}-${command}`)));

function loadPlaywright() {
  const require = createRequire(path.join(repoRoot, "package.json"));
  try {
    return require("playwright");
  } catch {
    try {
      return createRequire(import.meta.url)("playwright");
    } catch {
      console.error("playwright not found. Cloud sessions have it preinstalled. On a Mac: npm i -g playwright && npx playwright install chromium");
      process.exit(2);
    }
  }
}

async function isUp() {
  try {
    const res = await fetch(url);
    return res.ok && (await res.text()).includes('id="root"');
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isUp()) return null;
  const port = new URL(url).port || "1420";
  const child = spawn(path.join(repoRoot, "node_modules/.bin/vite"), ["--port", port, "--strictPort"], {
    cwd: repoRoot,
    stdio: "ignore",
    detached: true,
  });
  for (let i = 0; i < 60; i++) {
    if (await isUp()) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  process.kill(-child.pid);
  throw new Error(`vite did not answer at ${url} within 30s. Did you run pnpm install?`);
}

async function findPhrase(page, phrase) {
  const box = await page.evaluate((phrase) => {
    const editor = document.querySelector(".ProseMirror");
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.indexOf(phrase);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + phrase.length);
      node.parentElement.scrollIntoView({ block: "center" });
      const r = range.getBoundingClientRect();
      return { x0: r.left + 1, x1: r.right - 1, y: r.top + r.height / 2 };
    }
    return null;
  }, phrase);
  if (!box) throw new Error(`phrase not in document: ${phrase}`);
  return box;
}

// Select with a real mouse drag, the way a reader does. Programmatic
// selection skips the mouseup handler that opens the highlight thread.
async function dragSelect(page, phrase) {
  const box = await findPhrase(page, phrase);
  await page.mouse.move(box.x0, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x1, box.y, { steps: 6 });
  await page.mouse.up();
}

// Selecting only selects (ADR-008): a pill with Highlight, Note, Never write
// this and Copy appears once the selection settles.
async function selectionToolbar(page, phrase) {
  await dragSelect(page, phrase);
  const bar = page.getByRole("toolbar", { name: "Selection" });
  await bar.waitFor();
  await page.waitForTimeout(200); // let the 120ms fade-in finish before screenshots
  return bar;
}

async function assertNoCall(ctx, cmd, when) {
  const calls = await ctx.calls();
  if (calls.some((c) => c.cmd === cmd)) throw new Error(`${cmd} was sent ${when}`);
}

const MOD = process.platform === "darwin" ? "Meta" : "Control";

// A paragraph with more catches than its room beside it can hold: "leverage"
// is a must-fix rule (replaced by "use"); the rest are soft AI tells.
const DENSE =
  "We leverage the quarterly roadmap to leverage our pivotal partnerships, and we delve into every tapestry of customer feedback. " +
  "I wanted to reach out and leverage this testament to leverage our rich tapestry of delve-worthy insight, leverage the pivotal moment, " +
  "and delve again into the testament of leverage.";

async function replaceDocument(page, heading, paragraphs) {
  await page.locator(".ProseMirror").click();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press("Backspace");
  await page.keyboard.type(`# ${heading}`, { delay: 10 });
  for (const text of paragraphs) {
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(text);
  }
  await page.waitForTimeout(900); // the rescan runs 600ms after the last edit
}

// What a reader sees beside the text: entries not folded away, the chip, and any overlap.
async function readMargin(page) {
  return page.evaluate(() => {
    const visible = (el) => el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden";
    const entries = [...document.querySelectorAll(".sidenote")].filter(visible);
    const chips = [...document.querySelectorAll(".margin-fold")].filter(visible);
    const boxes = [...entries, ...chips].map((el) => ({ el, r: el.getBoundingClientRect() }));
    let overlaps = 0;
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        if (a.r.bottom > b.r.top + 1 && b.r.bottom > a.r.top + 1) overlaps++;
      }),
    );
    return {
      shown: entries.length,
      total: document.querySelectorAll(".sidenote").length,
      overlaps,
      chips: chips.map((c) => c.textContent),
      kinds: entries.map((e) => e.dataset.kind),
      wide: (document.querySelector(".margin-column")?.getBoundingClientRect().width ?? 0) >= 260,
    };
  });
}

async function openViewMenu(page) {
  await page.getByRole("button", { name: "View" }).click();
  await page.getByRole("menu", { name: "View" }).waitFor();
}

async function openPalette(page) {
  await page.keyboard.press(`${MOD}+k`);
  const input = page.getByRole("combobox");
  await input.waitFor();
  await page.waitForTimeout(250); // the input takes focus after two animation frames
  return input;
}

// Open a file the way a reader does: ⌘K, type part of the name, pick the file.
async function openFileViaPalette(page, query, filename, title) {
  const input = await openPalette(page);
  await input.fill(query);
  await page.getByRole("option", { name: new RegExp(filename.replace(".", "\\.")) }).click();
  await page.locator(".queue-title-text", { hasText: title }).waitFor();
}

async function titlebarState(page) {
  return page.evaluate(() => ({
    title: document.querySelector(".queue-title-text")?.textContent ?? null,
    badge: document.querySelector(".queue-title-count")?.textContent ?? null,
    bottom: document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? null,
    firstParagraphTop: document.querySelector(".ProseMirror p")?.getBoundingClientRect().top ?? null,
  }));
}

async function addNote(ctx, phrase, text) {
  const bar = await selectionToolbar(ctx.page, phrase);
  await bar.getByRole("button", { name: "Note" }).click();
  const thread = ctx.page.getByRole("dialog", { name: "Highlight notes" });
  await thread.waitFor();
  await thread.getByPlaceholder("What should change here?").fill(text);
  await ctx.page.keyboard.press(`${MOD}+Enter`);
  await ctx.page.waitForTimeout(300);
  await ctx.page.keyboard.press("Escape");
  await ctx.page.waitForTimeout(500);
}

const journeys = {
  async "never-write-this"(ctx) {
    const phrase = "a quick call";
    const bar = await selectionToolbar(ctx.page, phrase);
    await ctx.shot("selected");
    await assertNoCall(ctx, "create_highlight", "on selection alone");
    await bar.getByRole("button", { name: "Never write this" }).click();
    // First run: the Writing guard offer echoes the phrase. Later runs: a toast.
    await ctx.page.getByText(`“${phrase}”`, { exact: false }).first().waitFor();
    await ctx.shot("rule-made");
    ctx.expectCall("create_highlight");
    ctx.expectCall("create_never_write_rule", (a) => JSON.stringify(a).includes(phrase));
  },

  async "highlight-and-note"(ctx) {
    const bar = await selectionToolbar(ctx.page, "real-time insight");
    await bar.getByRole("button", { name: "Note" }).click();
    const thread = ctx.page.getByRole("dialog", { name: "Highlight notes" });
    await thread.waitFor();
    await thread.getByRole("radio", { name: "Highlight green" }).click();
    await thread.getByPlaceholder("What should change here?").fill("Say what the insight is.");
    await ctx.page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    await ctx.page.waitForTimeout(400);
    await ctx.shot("noted");
    ctx.expectCall("create_highlight");
    ctx.expectCall("update_highlight", (a) => JSON.stringify(a).includes("green"));
    ctx.expectCall("create_margin_note", (a) => JSON.stringify(a).includes("Say what the insight is."));

    // Closing the card leaves the note in the margin, level with its passage
    // (ADR-013), when the window leaves room for it.
    await ctx.page.keyboard.press("Escape");
    await ctx.page.waitForTimeout(500);
    const placement = await ctx.page.evaluate(() => {
      const mark = document.querySelector("mark[data-highlight-id]");
      const column = document.querySelector(".margin-column");
      const note = document.querySelector(".sidenote:not(.sidenote--catch)");
      const dot = document.querySelector(".margin-indicator");
      return {
        mark: mark ? mark.getBoundingClientRect().top : null,
        wide: column ? column.getBoundingClientRect().width >= 260 : false,
        note: note && note.offsetParent !== null ? { top: note.getBoundingClientRect().top, text: note.textContent } : null,
        dotShown: !!dot && dot.offsetParent !== null,
      };
    });
    await ctx.shot("sidenote");
    if (placement.mark === null) throw new Error("no saved highlight on the page");
    if (placement.wide) {
      if (!placement.note) throw new Error("wide margin but no sidenote shown");
      if (!placement.note.text?.includes("Say what the insight is.")) throw new Error(`sidenote shows "${placement.note.text}"`);
      if (Math.abs(placement.note.top - placement.mark) > 6) {
        throw new Error(`sidenote sits ${Math.round(placement.note.top - placement.mark)}px from its passage`);
      }
    } else if (!placement.dotShown) {
      throw new Error("narrow margin but no note dot shown");
    }
  },

  async "select-and-copy"(ctx) {
    await ctx.page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    const phrase = "delve into";
    const bar = await selectionToolbar(ctx.page, phrase);
    await ctx.shot("selected");
    await bar.getByRole("button", { name: "Copy" }).click();
    await bar.getByRole("button", { name: "Copied" }).waitFor();
    await ctx.shot("copied");
    const copied = await ctx.page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    if (copied !== null && !copied.includes(phrase)) throw new Error(`clipboard held "${copied}"`);
    await ctx.page.waitForTimeout(900);
    if (await bar.isVisible()) throw new Error("toolbar still showing after Copy");
    await assertNoCall(ctx, "create_highlight", "by selecting and copying");
    const marks = await ctx.page.locator("mark[data-highlight-id]").count();
    if (marks > 0) throw new Error(`${marks} highlight(s) on the page after select and copy`);
  },

  async "learn-mode"(ctx) {
    // Walden, "Where I Lived, and What I Lived For" (Thoreau, 1854, public domain).
    const first = "I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach, and not, when I came to die, discover that I had not lived. I did not wish to live what was not life, living is so dear; nor did I wish to practise resignation, unless it was quite necessary.";
    const second = "I wanted to live deep and suck out all the marrow of life, to live so sturdily and Spartan-like as to put to rout all that was not life, to cut a broad swath and shave close, to drive life into a corner, and reduce it to its lowest terms.";
    const mod = process.platform === "darwin" ? "Meta" : "Control";
    const page = ctx.page;

    await page.locator(".ProseMirror").click();
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press("Backspace");
    await page.keyboard.type("# Walden", { delay: 20 });
    await page.keyboard.press("Enter");
    const heading = (await page.locator(".ProseMirror h1").textContent())?.trim();
    if (heading !== "Walden") throw new Error(`expected a Walden heading, got ${JSON.stringify(heading)}`);
    await page.keyboard.insertText(first);
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(second);

    await page.keyboard.press(`${mod}+Shift+L`);
    const learn = page.getByRole("dialog", { name: "Learn Walden" });
    await learn.waitFor();
    await page.waitForTimeout(100);
    await ctx.shot("ready");

    // A wrong letter is underlined and does not stop the letters after it.
    await page.keyboard.type("I went to the Xoods", { delay: 12 });
    await page.locator(".learn-miss").waitFor();
    const missed = await page.locator(".learn-miss").first().textContent();
    if (missed !== "w") throw new Error(`miss showed ${JSON.stringify(missed)}, expected the source letter w`);
    const matched = await page.locator(".learn-match").allTextContents();
    if (!matched.join("").includes("I went to the")) throw new Error("typed letters did not brighten");
    if (!matched.join("").includes("oods")) throw new Error("letters after the mistake did not match");
    await ctx.shot("mistake");

    // The mask is written on a short debounce, under whatever id the open document has.
    await page.waitForFunction(() => {
      const raw = localStorage.getItem("margin-learn-progress");
      if (!raw) return false;
      return Object.values(JSON.parse(raw)).some((doc) => doc.document?.mask?.includes("0") && doc.document.charactersTyped > 0);
    });

    await page.keyboard.press("Escape");
    await learn.waitFor({ state: "hidden" });
    await page.waitForFunction(() => {
      const editor = document.querySelector(".ProseMirror");
      const sel = window.getSelection();
      if (!editor || !sel?.anchorNode || !editor.contains(sel.anchorNode)) return false;
      const range = document.createRange();
      range.setStart(editor, 0);
      try {
        range.setEnd(sel.anchorNode, sel.anchorOffset);
      } catch {
        return false;
      }
      return range.toString().includes("I went");
    });
    await ctx.shot("returned");

    await page.keyboard.press(`${mod}+Shift+L`);
    await learn.waitFor();
    if ((await page.locator(".learn-miss").count()) < 1) throw new Error("the saved mistake was not restored");
    await ctx.shot("resumed");
    await page.keyboard.press("Escape");
    await learn.waitFor({ state: "hidden" });

    const bar = await selectionToolbar(page, "essential facts");
    await bar.getByRole("button", { name: "Learn" }).click();
    await learn.waitFor();
    const selectionText = await page.locator(".learn-column").innerText();
    if (!selectionText.includes("essential facts")) throw new Error(`selection passage: ${selectionText}`);
    if (selectionText.includes("I went to the woods")) throw new Error("selection learn opened the whole document");
    await ctx.shot("selection");
    await page.keyboard.press("Escape");
    await learn.waitFor({ state: "hidden" });

    const noteBar = await selectionToolbar(page, "marrow of life");
    await noteBar.getByRole("button", { name: "Note" }).click();
    const thread = page.getByRole("dialog", { name: "Highlight notes" });
    await thread.waitFor();
    await thread.getByRole("button", { name: "Learn" }).click();
    await learn.waitFor();
    const highlightText = await page.locator(".learn-column").innerText();
    if (!highlightText.includes("marrow of life")) throw new Error(`highlight passage: ${highlightText}`);
    if (highlightText.includes("Spartan-like")) throw new Error("highlight learn showed more than the highlight");
    await ctx.shot("highlight");
    ctx.expectCall("create_highlight", (a) => JSON.stringify(a).includes("marrow of life"));
    await page.keyboard.press("Escape");
    await learn.waitFor({ state: "hidden" });

    await page.keyboard.press(`${mod}+k`);
    await page.getByRole("option", { name: "Learn this text" }).click();
    await learn.waitFor();
    const whole = await page.locator(".learn-column").innerText();
    if (!whole.includes("I went to the woods") || !whole.includes("marrow of life")) {
      throw new Error(`palette did not open the document: ${whole.slice(0, 180)}`);
    }
    await ctx.shot("palette");
  },

  async "ai-tells"(ctx) {
    const page = ctx.page;
    const tells = page.locator('.ProseMirror .rule-violation[data-rule-id^="tells:"]');
    await page.locator(".ProseMirror p").last().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("I wanted to reach out to delve into the rich tapestry of logistics.");
    await page.waitForTimeout(900); // the rescan runs 600ms after the last edit
    const marked = await tells.evaluateAll((els) => els.map((el) => el.textContent));
    for (const phrase of ["I wanted to reach out", "rich tapestry"]) {
      if (!marked.includes(phrase)) throw new Error(`"${phrase}" not marked; marked: ${JSON.stringify(marked)}`);
    }
    await ctx.shot("marked");
    await tells.filter({ hasText: "I wanted to reach out" }).first().click();
    const card = page.getByRole("dialog", { name: /AI tell/ });
    await card.waitFor();
    await card.getByText("Try: just reach out", { exact: false }).waitFor();
    await ctx.shot("card");
    await page.keyboard.press("Escape");
    await openViewMenu(page);
    await page.getByRole("menuitem", { name: /Text size and font/ }).click();
    const toggle = page.getByRole("switch", { name: "AI tells" });
    await toggle.click();
    await page.waitForTimeout(200);
    if ((await tells.count()) > 0) throw new Error(`${await tells.count()} tells still marked with the lens off`);
    await ctx.shot("lens-off");
    await toggle.click();
    await page.waitForTimeout(200);
    if ((await tells.count()) === 0) throw new Error("tells did not come back with the lens on");
    await ctx.shot("lens-on");
  },

  async "margin-dense"(ctx) {
    const { page } = ctx;
    await replaceDocument(page, "Dense", [DENSE]);
    await addNote(ctx, "quarterly roadmap", "Name the decision this roadmap serves.");
    const margin = await readMargin(page);
    await ctx.shot("folded");
    if (!margin.wide) throw new Error("margin too narrow for entries at 1440px");
    if (margin.overlaps > 0) throw new Error(`${margin.overlaps} overlapping margin entries`);
    if (!margin.chips.some((c) => /^\+\d+ more$/.test(c ?? ""))) throw new Error(`no "+N more" chip; chips: ${JSON.stringify(margin.chips)}`);
    if (margin.shown >= margin.total) throw new Error("nothing folded in a dense paragraph");
    if (!margin.kinds.includes("note")) throw new Error("the note folded away before the catches did");

    await page.locator(".margin-fold").first().click();
    await page.waitForTimeout(150);
    const open = await readMargin(page);
    await ctx.shot("expanded");
    if (open.overlaps > 0) throw new Error(`${open.overlaps} overlapping entries after expanding`);
    if (open.shown !== margin.total) throw new Error(`expanded room shows ${open.shown} of the ${margin.total} entries it had when folded`);
    if (!open.chips.includes("Show less")) throw new Error(`no "Show less" chip; chips: ${JSON.stringify(open.chips)}`);

    await page.locator(".margin-fold").first().click();
    await page.waitForTimeout(150);
    const closed = await readMargin(page);
    if (closed.shown >= closed.total) throw new Error("Show less did not fold the room again");
  },

  async "margin-modes"(ctx) {
    const { page } = ctx;
    await replaceDocument(page, "Modes", [DENSE]);
    await addNote(ctx, "quarterly roadmap", "Name the decision this roadmap serves.");
    const body = () => page.locator(".ProseMirror p").first().boundingBox();
    const mode = () => page.evaluate(() => document.documentElement.dataset.marginMode);
    const before = await body();

    const all = await readMargin(page);
    await ctx.shot("all");
    if (!all.kinds.includes("note") || !all.kinds.some((k) => k !== "note")) throw new Error(`All should show the note and catches: ${JSON.stringify(all.kinds)}`);

    await page.keyboard.press("Control+Meta+m");
    await page.waitForTimeout(250);
    const notes = await readMargin(page);
    await ctx.shot("notes");
    if ((await mode()) !== "notes") throw new Error(`Ctrl+Cmd+M did not move to Notes (mode ${await mode()})`);
    if (notes.kinds.length !== 1 || notes.kinds[0] !== "note") throw new Error(`Notes should show only the note: ${JSON.stringify(notes.kinds)}`);

    await page.keyboard.press("Control+Meta+m");
    await page.waitForTimeout(250);
    const off = await readMargin(page);
    await ctx.shot("off");
    if ((await mode()) !== "off") throw new Error(`Ctrl+Cmd+M did not move to Off (mode ${await mode()})`);
    if (off.shown !== 0 || off.chips.length) throw new Error(`Off should show nothing: ${off.shown} entries, chips ${JSON.stringify(off.chips)}`);
    const dots = await page.locator(".margin-indicator").count();
    if (dots !== 0) throw new Error(`Off still draws ${dots} dots`);
    const after = await body();
    if (!before || !after || Math.abs(before.x - after.x) > 0.5 || Math.abs(before.y - after.y) > 0.5 || Math.abs(before.width - after.width) > 0.5) {
      throw new Error(`text moved between modes: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    }

    await openViewMenu(page);
    await ctx.shot("view-menu");
    await page.getByRole("radio", { name: "All" }).click();
    await page.waitForTimeout(250);
    if ((await mode()) !== "all") throw new Error("the All segment did not restore the margin");
    const back = await readMargin(page);
    if (back.shown < 2) throw new Error("the margin did not come back");

    await page.locator(".ProseMirror").click();
    await page.keyboard.press(`${MOD}+/`);
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await sheet.waitFor();
    await ctx.shot("shortcut-sheet");
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
  },

  async queue(ctx) {
    const { page } = ctx;
    // The first-run draft is the first document in the queue.
    const first = await titlebarState(page);
    if (first.title !== "First draft" || first.badge !== null) throw new Error(`titlebar at start: ${JSON.stringify(first)}`);

    // ⌘O is for opening a file: the palette starts on a recent file, or Browse files, never on Now reading.
    await page.keyboard.press(`${MOD}+o`);
    await page.getByRole("combobox").waitFor();
    await page.waitForTimeout(250); // the palette fades in
    const picked = await page.getByRole("option", { selected: true }).evaluate((el) => ({
      text: el.textContent?.trim() ?? "",
      section: el.closest('[role="group"]')?.getAttribute("aria-label") ?? null,
    }));
    if (picked.section !== "Recent files" && !picked.text.startsWith("Browse files")) throw new Error(`⌘O selected ${JSON.stringify(picked)}`);
    await ctx.shot("palette-open-file");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(350);

    await openFileViaPalette(page, "teardown", "TEARDOWN.md", "Teardown");
    await page.waitForTimeout(350); // the palette's exit fade
    const two = await titlebarState(page);
    await ctx.shot("titlebar");
    if (two.title !== "Teardown" || two.badge !== "1 up next") throw new Error(`titlebar after a second document: ${JSON.stringify(two)}`);
    if (two.bottom === null || Math.round(two.bottom) !== 38) throw new Error(`titlebar is ${two.bottom}px tall, not 38`);
    if (two.firstParagraphTop === null || two.firstParagraphTop < two.bottom) {
      throw new Error(`the first paragraph (top ${two.firstParagraphTop}) sits under the titlebar (bottom ${two.bottom})`);
    }

    await openFileViaPalette(page, "priya", "2026-11-24-priya-reply.md", "Priya reply");
    await openFileViaPalette(page, "ui-audit", "UI-audit.md", "UI audit");
    await page.waitForTimeout(350);
    const four = await titlebarState(page);
    if (four.badge !== "3 up next") throw new Error(`titlebar after four documents: ${JSON.stringify(four)}`);

    // ⌘↵ on a file lines it up last in Up next without opening it.
    const search = await openPalette(page);
    await search.fill("holiday");
    await page.getByRole("option", { name: /holiday-sale-plan\.md/ }).waitFor();
    await page.keyboard.press("ArrowDown"); // the file is the only row, so it is already selected; this keeps the selection on it
    await page.keyboard.press(`${MOD}+Enter`);
    await page.getByText("Added Holiday sale plan to your queue").waitFor();
    await page.waitForTimeout(350);
    const queued = await titlebarState(page);
    if (queued.title !== "UI audit" || queued.badge !== "4 up next") throw new Error(`after adding to the queue: ${JSON.stringify(queued)}`);

    // The queue lives in the palette: Now reading, Up next, Actions.
    const input = await openPalette(page);
    const group = (name) => page.getByRole("group", { name, exact: true });
    for (const name of ["Now reading", "Up next", "Actions"]) await group(name).waitFor();
    const rows = async (name) => (await group(name).getByRole("option").allTextContents()).map((t) => t.trim());
    const expectRows = (got, want, what) => {
      if (want.some((w, i) => !got[i]?.startsWith(w[0]) || !got[i].endsWith(w[1]))) throw new Error(`${what}: ${JSON.stringify(got)}`);
    };
    expectRows(await rows("Now reading"), [["UI audit", "⌘1"]], "Now reading");
    expectRows(await rows("Up next"), [["First draft", "⌘2"], ["Teardown", "⌘3"], ["Priya reply", "⌘4"], ["Holiday sale plan", "⌘5"]], "Up next");
    await ctx.shot("palette");

    // ⌥↓ moves the selected Up next row down the queue.
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(100);
    await page.keyboard.press("Alt+ArrowDown");
    await page.waitForTimeout(200);
    expectRows(await rows("Up next"), [["Teardown", "⌘2"], ["First draft", "⌘3"], ["Priya reply", "⌘4"], ["Holiday sale plan", "⌘5"]], "Up next after ⌥↓");
    await ctx.shot("palette-reordered");

    // Typing filters everything together; the margin mode command is among the actions.
    await input.fill("notes");
    await page.getByRole("option", { name: /Margin: Notes/ }).waitFor();
    await ctx.shot("palette-filtered");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(350);
    const mode = await page.evaluate(() => document.documentElement.dataset.marginMode);
    if (mode !== "notes") throw new Error(`running "Margin: Notes" left the margin mode at ${mode}`);

    // ⌘W is done, next: the item after the current one, wrapping round to the head of the queue.
    await page.keyboard.press(`${MOD}+w`);
    await page.getByText("Done. Now reading Teardown").waitFor();
    await ctx.shot("done-next");
    const wrapped = await titlebarState(page);
    if (wrapped.title !== "Teardown" || wrapped.badge !== "3 up next") throw new Error(`after the first ⌘W: ${JSON.stringify(wrapped)}`);
    await page.keyboard.press(`${MOD}+w`);
    await page.getByText("Done. Now reading First draft").waitFor();
    await page.keyboard.press(`${MOD}+w`);
    await page.getByText("Done. Now reading Priya reply").waitFor();
    await page.keyboard.press(`${MOD}+w`);
    await page.getByText("Done. Now reading Holiday sale plan").waitFor();
    const last = await titlebarState(page);
    if (last.title !== "Holiday sale plan" || last.badge !== null) throw new Error(`with one document left: ${JSON.stringify(last)}`);
    // The queued document had no text cached; it loads from disk when it comes up.
    await page.locator(".ProseMirror h1", { hasText: "Holiday sale plan" }).waitFor();

    // The title button opens the palette; closing it returns focus to the button.
    await page.waitForTimeout(350);
    await page.locator(".queue-title").click();
    await group("Now reading").waitFor();
    await page.getByText("Nothing queued. Open a file with ⌘O and it lines up here.").waitFor();
    await ctx.shot("palette-empty-queue");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.classList.contains("queue-title"));

    await openViewMenu(page);
    await ctx.shot("view-menu");
    for (const name of [/Text size and font/, /Learn from this document/, /Shortcuts/]) await page.getByRole("menuitem", { name }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu", { name: "View" }).waitFor({ state: "detached" });

    await page.locator(".ProseMirror").click();
    await page.keyboard.press(`${MOD}+/`);
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await sheet.waitFor();
    await sheet.getByRole("region", { name: "Queue" }).waitFor();
    await ctx.shot("shortcut-sheet");
    await page.keyboard.press("Escape");

    await page.keyboard.press(`${MOD}+w`);
    await page.getByText("Queue empty").waitFor();
    await ctx.shot("queue-empty");
  },

  async "catch-shortcuts"(ctx) {
    const { page } = ctx;
    await replaceDocument(page, "Catches", ["We should leverage the plan before we leverage the budget."]);
    const text = () => page.locator(".ProseMirror p").first().innerText();
    await page.keyboard.press(`${MOD}+'`);
    await page.waitForTimeout(200);
    const focus = await page.evaluate(() => ({
      mark: document.querySelector(".rule-violation[data-focus]")?.textContent ?? null,
      entry: document.querySelector(".sidenote[data-focused]")?.textContent ?? null,
    }));
    await ctx.shot("focused");
    if (focus.mark !== "leverage") throw new Error(`Cmd+' did not focus a catch: ${JSON.stringify(focus)}`);
    if (!focus.entry?.includes("leverage")) throw new Error(`the focused catch has no ringed margin entry: ${JSON.stringify(focus)}`);

    await page.keyboard.press(`${MOD}+Enter`);
    await page.waitForTimeout(300);
    const one = await text();
    await ctx.shot("accepted");
    if (!one.startsWith("We should use the plan before we leverage")) throw new Error(`Cmd+Enter did not replace the focused catch: ${one}`);
    const next = await page.evaluate(() => document.querySelector(".rule-violation[data-focus]")?.textContent ?? null);
    if (next !== "leverage") throw new Error(`focus did not move on to the next catch (${next})`);

    await page.keyboard.press(`${MOD}+Alt+Enter`);
    await page.waitForTimeout(300);
    const all = await text();
    if (all.includes("leverage")) throw new Error(`Cmd+Alt+Enter left a catch behind: ${all}`);

    // Typing while a rule card is open closes it, so Replace can never land on a catch that moved.
    await replaceDocument(page, "Card", ["We leverage the plan."]);
    const entry = page.locator(".sidenote", { hasText: "leverage" }).first();
    await entry.focus();
    await page.keyboard.press("Enter");
    const card = page.locator(".rule-violation-popover");
    await card.waitFor();
    // Put the caret back in the text without a click (a click outside the card closes it on its own).
    await page.evaluate(() => {
      const ed = document.querySelector(".ProseMirror");
      ed.focus();
      const sel = window.getSelection();
      sel.selectAllChildren(ed.querySelector("p"));
      sel.collapseToEnd();
    });
    await page.waitForTimeout(200);
    if (!(await card.isVisible())) throw new Error("the card closed before any typing");
    await page.keyboard.type("!");
    await card.waitFor({ state: "detached" });
    await page.keyboard.type("?");
    const typed = await page.locator(".ProseMirror p").first().innerText();
    if (!typed.endsWith("plan.!?")) throw new Error(`keystrokes after the card closed missed the text: ${typed}`);
    if (await page.locator(".rule-violation[data-open]").count()) throw new Error("the open mark stayed after the card closed");
  },

  async "highlight-only"(ctx) {
    const bar = await selectionToolbar(ctx.page, "fast-paced landscape");
    await bar.getByRole("button", { name: "Highlight" }).click();
    await ctx.page.locator("mark[data-highlight-id]").first().waitFor();
    await ctx.page.waitForTimeout(300);
    if (await ctx.page.getByRole("dialog", { name: "Highlight notes" }).isVisible()) {
      throw new Error("Highlight opened the note card; only Note should");
    }
    await ctx.shot("highlighted");
    // Collapse first: a drag that starts inside a live selection moves the text.
    await ctx.page.keyboard.press("ArrowRight");
    const again = await selectionToolbar(ctx.page, "fast-paced landscape");
    await again.getByRole("button", { name: "Remove highlight" }).waitFor();
    await ctx.shot("inside-highlight");
    ctx.expectCall("create_highlight", (a) => JSON.stringify(a).includes("fast-paced landscape"));
  },
};

async function runJourney(pw, name, theme) {
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: theme });
  page.setDefaultTimeout(10000);
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const failures = [];
  let step = 0;
  const ctx = {
    page,
    shot: async (label) => {
      const file = path.join(outDir, `${theme}-${String(++step).padStart(2, "0")}-${label}.png`);
      await page.screenshot({ path: file });
    },
    calls: () => page.evaluate(() => window.__MARGIN_STUB_CALLS__ ?? []),
    expectCall: () => {},
  };
  const expectations = [];
  ctx.expectCall = (cmd, check = () => true) => expectations.push({ cmd, check });

  try {
    await page.goto(url);
    await page.locator(".ProseMirror").waitFor();
    await page.evaluate(() => {
      window.__MARGIN_STUB_CALLS__ = [];
      // The design-playground version picker (dev-only Vite plugin) floats over toasts.
      let el = document.querySelector('[aria-label="Select UI version"]');
      while (el && getComputedStyle(el).position !== "fixed") el = el.parentElement;
      el?.remove();
    });
    await ctx.shot("start");
    await journeys[name](ctx);
  } catch (e) {
    failures.push(`journey threw: ${e.message.split("\n")[0]}`);
    await ctx.shot("failure").catch(() => {});
  }
  const calls = await ctx.calls().catch(() => []);
  for (const { cmd, check } of expectations) {
    if (!calls.some((c) => c.cmd === cmd && check(c.args))) failures.push(`expected backend call ${cmd} not sent`);
  }
  const unhandled = [...new Set(calls.filter((c) => !c.handled).map((c) => c.cmd))];
  writeFileSync(path.join(outDir, `${theme}-calls.json`), JSON.stringify(calls, null, 2));
  writeFileSync(path.join(outDir, `${theme}-console-errors.json`), JSON.stringify(consoleErrors, null, 2));
  await browser.close();
  return { theme, pass: failures.length === 0, failures, unhandled, consoleErrors: consoleErrors.length };
}

async function doctor(pw) {
  const browser = await pw.chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator(".ProseMirror").waitFor({ timeout: 15000 });
  const report = await page.evaluate(() => ({
    title: document.title,
    editorMounted: !!document.querySelector(".ProseMirror"),
    stubbedBackend: Array.isArray(window.__MARGIN_STUB_CALLS__),
    firstHeading: document.querySelector(".ProseMirror h1")?.textContent ?? null,
  }));
  await browser.close();
  return report;
}

async function main() {
  if (command === "list") {
    console.log(["doctor", ...Object.keys(journeys)].join("\n"));
    return 0;
  }
  if (command !== "doctor" && !journeys[command]) {
    console.error(`unknown journey ${command}. Known: ${Object.keys(journeys).join(", ")}`);
    return 2;
  }
  mkdirSync(outDir, { recursive: true });
  const pw = loadPlaywright();
  const server = await ensureServer();
  try {
    if (command === "doctor") {
      const report = await doctor(pw);
      console.log(JSON.stringify(report, null, 2));
      return report.editorMounted && report.stubbedBackend ? 0 : 1;
    }
    const results = [];
    for (const theme of themes) results.push(await runJourney(pw, command, theme));
    const summary = { journey: command, url, evidence: outDir, results };
    writeFileSync(path.join(outDir, "result.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    return results.every((r) => r.pass) ? 0 : 1;
  } finally {
    if (server && !args.includes("--keep-server")) process.kill(-server.pid);
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
