import { describe, beforeEach, it } from "vitest";

import fs from "node:fs";
import path from "node:path";

import markdownIt from "markdown-it";
import { markdownItTable } from "../";

const testMd = (name) => async (ctx) => {
  const filename = path.resolve(__dirname, `__fixtures__/${name}.md`);
  const input = fs.readFileSync(filename, "utf8");
  await ctx.expect(ctx.md.render(input)).toMatchFileSnapshot(`./__snapshots__/${name}.html`);
};

describe("markdown-it-table", () => {
  beforeEach((ctx) => {
    ctx.md = markdownIt("commonmark").use(markdownItTable, {});
  });

  it("should parse simple table", testMd("simple"));

  it("keeps a pipe inside a double-backtick code span in one cell", testMd("code-span-pipe"));

  it.for([
    ['<span title="``">x</span>', '<span title="``">z</span>'],
    ["<https://e.com/``>", "<https://e.com/``>"],
    ["[x](https://e.com/``)", "[z](https://e.com/``)"],
    ["[``a|b``](https://e.com/``)", "[z](https://e.com/``)"],
    ["![``a|b``](image-``.png)", "![z](image-``.png)"],
  ])("keeps inline markup in separate cells: %s and %s", ([first, last], ctx) => {
    const cells = [first, "y", last];
    const row = `| ${cells.join(" | ")} |`;
    const html = ctx.md.render(`${row}\n| --- | --- | --- |\n${row}`);
    for (const tag of ["th", "td"]) {
      const expected = cells.map(
        (cell) => `<${tag}>\n<p>${ctx.md.renderInline(cell)}</p>\n</${tag}>`,
      );
      ctx.expect(html).toContain(`<tr>\n${expected.join("\n")}\n</tr>`);
    }
  });

  it.for([
    ["``literal", "`a|b`"],
    ["\\``a|b`", "next"],
    ["`a|b\\`", "next"],
  ])("preserves the cell boundaries in %s | %s", ([first, second], ctx) => {
    const input = `| A | B |\n| --- | --- |\n| ${first} | ${second} |`;
    const html = ctx.md.render(input);
    ctx.expect(html.match(/<td>/g)).toHaveLength(2);
    for (const cell of [first, second]) {
      ctx.expect(html).toContain(`<td>\n<p>${ctx.md.renderInline(cell)}</p>\n</td>`);
    }
  });

  it("should parse complex table", testMd("complex"));

  it("should parse cell with blockquote", testMd("blockquote"));

  it("should parse table with redundant indentations", testMd("indentation"));

  it("should parse table with multiple columns", testMd("multi-column"));

  it("should parse table without proper spacing", testMd("no-spacing"));

  it("should parse table with missing cell", testMd("table-missing-cell"));

  it("should parse table with empty list", testMd("table-empty-list"));

  it("should parse block syntax in padded cells", testMd("padded-cells"));

  it("should parse table inside list", testMd("table-inside-list"));

  it("should parse table followed by empty list", testMd("table-followed-by-empty-list"));

  it("should parse rows without a leading pipe", testMd("no-leading-pipe"));
});
