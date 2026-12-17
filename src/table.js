// Copied from https://github.com/markdown-it/markdown-it/blob/master/lib/rules_block/table.js

const LIST_MARKER_RE = /^(?:[*+-]|\d+[.)])$/;

// Openers of comments and raw text elements. A browser treats everything after
// one as part of it until the matching closer.
const RAW_TEXT_OPEN_RE =
  /<!--|<(script|style|textarea|title|xmp|iframe|noembed|noframes|plaintext)(?=[\s/>]|$)/gi;

// Whether `html` opens a comment or raw text element that it does not close.
// A cell ends at the next pipe, so its closer may be in another cell.
function leavesRawTextOpen(html) {
  const lower = html.toLowerCase();
  const opener = new RegExp(RAW_TEXT_OPEN_RE);
  let match;
  while ((match = opener.exec(lower))) {
    const closer = match[1] ? `</${match[1]}` : "-->";
    const end = lower.indexOf(closer, opener.lastIndex);
    if (end === -1) return true;
    opener.lastIndex = end + closer.length;
  }
  return false;
}

function isSpace(code) {
  switch (code) {
    case 0x09:
    case 0x20:
      return true;
  }
  return false;
}

// Strips spaces and tabs from both ends. Other whitespace, such as NBSP, is
// content to markdown, so it stays.
function trimPadding(text) {
  let start = 0;
  let end = text.length;
  while (start < end && isSpace(text.charCodeAt(start))) start++;
  while (end > start && isSpace(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

function getLine(state, line) {
  var pos = state.bMarks[line] + state.tShift[line],
    max = state.eMarks[line];

  return state.src.substr(pos, max - pos);
}

// Use the active inline rules in silent mode so HTML, autolinks and link
// destinations consume their own backticks before we look for code spans.
function collectCodePipes(inline, start, end, pipes) {
  const { src, md } = inline;
  for (let pos = start; pos < end;) {
    inline.pos = pos;
    md.inline.skipToken(inline);
    const next = inline.pos;

    if (src[pos] === "`") {
      // An unmatched run consumes just the backticks and contains no pipes.
      for (let i = pos; i < next; i++) {
        if (src[i] === "|") pipes.add(i);
      }
    } else if (src[pos] === "[" || src.startsWith("![", pos)) {
      // Links and images are skipped as one token. Their labels can contain
      // inline code even though their destinations and titles cannot.
      const bracket = src[pos] === "[" ? pos : pos + 1;
      if (next > bracket + 1) {
        const labelEnd = md.helpers.parseLinkLabel(inline, bracket, bracket === pos);
        collectCodePipes(inline, bracket + 1, labelEnd, pipes);
      }
    }
    pos = next;
  }
}

function escapedSplit(str, state) {
  const codePipes = new Set();
  if (str.includes("`")) {
    const inline = new state.md.inline.State(str, state.md, state.env, []);
    collectCodePipes(inline, 0, str.length, codePipes);
  }

  const cells = [];
  let cellStart = 0;
  for (let pos = 0; pos < str.length; pos++) {
    if (str[pos] === "\\") {
      pos++;
    } else if (str[pos] === "|" && !codePipes.has(pos)) {
      cells.push(str.slice(cellStart, pos));
      cellStart = pos + 1;
    }
  }
  cells.push(str.slice(cellStart));
  return cells;
}

// Splits a trimmed row into cells. Only an unescaped pipe at either end is a
// delimiter, so `\|` at the end of a row stays in the last cell. A row of a
// single `|` is one empty cell.
function splitRow(lineText, state) {
  const columns = escapedSplit(lineText, state);
  if (columns.length && columns[0] === "") columns.shift();
  if (columns.length && columns[columns.length - 1] === "") columns.pop();
  return columns.length ? columns : [""];
}

// Parses a body cell as block content in a state of its own. Block rules then see
// only the cell's text: they cannot read the next cell's pipe, and the table's
// lines keep their original marks for the rules that run after the table.
function pushCell(state, text, line) {
  const tokensBeforeCell = state.tokens.length;
  // A cell holding only a list marker is text, as in markdown-it's built-in tables.
  let isInline = LIST_MARKER_RE.test(text.trim());

  if (!isInline) {
    // Cell padding aligns columns, so block rules see the cell without it, and a
    // padded cell never becomes an indented code block.
    const cell = new state.md.block.State(trimPadding(text), state.md, state.env, state.tokens);
    cell.level = state.level;
    state.md.block.tokenize(cell, 0, cell.lineMax);

    const tokens = state.tokens.slice(tokensBeforeCell);
    // Raw HTML that stays open past the cell would swallow the rest of the page,
    // so the cell falls back to inline text, where markdown-it escapes it.
    isInline = tokens.some(
      (token) => token.type === "html_block" && leavesRawTextOpen(token.content),
    );
    if (isInline) {
      state.tokens.length = tokensBeforeCell;
    } else {
      for (const token of tokens) {
        if (token.map) token.map = [token.map[0] + line, token.map[1] + line];
      }
    }
  }

  if (state.tokens.length === tokensBeforeCell) {
    let token = state.push("paragraph_open", "p", 1);
    token = state.push("inline", "", 0);
    token.content = isInline ? text.trim() : "";
    token.map = [line, line + 1];
    token.children = [];
    state.push("paragraph_close", "p", -1);
  }
}

export default function table(state, startLine, endLine, silent) {
  var ch,
    lineText,
    pos,
    i,
    nextLine,
    columns,
    columnCount,
    token,
    aligns,
    t,
    tableLines,
    tbodyLines;

  // should have at least two lines
  if (startLine + 2 > endLine) {
    return false;
  }

  nextLine = startLine + 1;

  if (state.sCount[nextLine] < state.blkIndent) {
    return false;
  }

  // if it's indented more than 3 spaces, it should be a code block
  if (state.sCount[nextLine] - state.blkIndent >= 4) {
    return false;
  }

  // first character of the second line should be '|', '-', ':',
  // and no other characters are allowed but spaces;
  // basically, this is the equivalent of /^[-:|][-:|\s]*$/ regexp

  pos = state.bMarks[nextLine] + state.tShift[nextLine];
  if (pos >= state.eMarks[nextLine]) {
    return false;
  }

  ch = state.src.charCodeAt(pos++);
  if (ch !== 0x7c /* | */ && ch !== 0x2d /* - */ && ch !== 0x3a /* : */) {
    return false;
  }

  while (pos < state.eMarks[nextLine]) {
    ch = state.src.charCodeAt(pos);

    if (ch !== 0x7c /* | */ && ch !== 0x2d /* - */ && ch !== 0x3a /* : */ && !isSpace(ch)) {
      return false;
    }

    pos++;
  }

  lineText = getLine(state, startLine + 1);

  columns = lineText.split("|");
  aligns = [];
  for (i = 0; i < columns.length; i++) {
    t = columns[i].trim();
    if (!t) {
      // allow empty columns before and after table, but not in between columns;
      // e.g. allow ` |---| `, disallow ` ---||--- `
      if (i === 0 || i === columns.length - 1) {
        continue;
      } else {
        return false;
      }
    }

    if (!/^:?-+:?$/.test(t)) {
      return false;
    }
    if (t.charCodeAt(t.length - 1) === 0x3a /* : */) {
      aligns.push(t.charCodeAt(0) === 0x3a /* : */ ? "center" : "right");
    } else if (t.charCodeAt(0) === 0x3a /* : */) {
      aligns.push("left");
    } else {
      aligns.push("");
    }
  }

  lineText = getLine(state, startLine).trim();
  if (lineText.indexOf("|") === -1) {
    return false;
  }
  if (state.sCount[startLine] - state.blkIndent >= 4) {
    return false;
  }
  columns = splitRow(lineText, state);

  // header row will define an amount of columns in the entire table,
  // and align row shouldn't be smaller than that (the rest of the rows can)
  columnCount = columns.length;
  if (columnCount > aligns.length) {
    return false;
  }

  if (silent) {
    return true;
  }

  token = state.push("table_open", "table", 1);
  token.map = tableLines = [startLine, 0];

  // token     = state.push('thead_open', 'thead', 1);
  // token.map = [ startLine, startLine + 1 ];

  token = state.push("tr_open", "tr", 1);
  token.map = [startLine, startLine + 1];

  for (i = 0; i < columns.length; i++) {
    token = state.push("th_open", "th", 1);
    token.map = [startLine, startLine + 1];
    if (aligns[i]) {
      token.attrs = [["style", "text-align:" + aligns[i]]];
    }

    token = state.push("paragraph_open", "p", 1);
    token = state.push("inline", "", 0);
    token.content = columns[i].trim();
    token.map = [startLine, startLine + 1];
    token.children = [];
    token = state.push("paragraph_close", "p", -1);

    token = state.push("th_close", "th", -1);
  }

  token = state.push("tr_close", "tr", -1);
  token.map = tbodyLines = [startLine + 2, 0];

  const oldParentType = state.parentType;
  state.parentType = "table";
  // A line that starts another block ends the table, as in markdown-it's own tables.
  const terminatorRules = state.md.block.ruler.getRules("blockquote");

  for (nextLine = startLine + 2; nextLine < endLine; nextLine++) {
    if (state.sCount[nextLine] < state.blkIndent) {
      break;
    }

    if (terminatorRules.some((rule) => rule(state, nextLine, endLine, true))) {
      break;
    }

    lineText = getLine(state, nextLine).trim();
    if (lineText.indexOf("|") === -1) {
      break;
    }
    if (state.sCount[nextLine] - state.blkIndent >= 4) {
      break;
    }
    columns = splitRow(lineText, state);

    token = state.push("tr_open", "tr", 1);

    for (i = 0; i < columns.length; i++) {
      token = state.push("td_open", "td", 1);
      if (aligns[i]) {
        token.attrs = [["style", "text-align:" + aligns[i]]];
      }

      pushCell(state, columns[i], nextLine);

      token = state.push("td_close", "td", -1);
    }

    token = state.push("tr_close", "tr", -1);
  }
  token = state.push("table_close", "table", -1);

  tableLines[1] = tbodyLines[1] = nextLine;
  state.parentType = oldParentType;
  state.line = nextLine;
  return true;
}
