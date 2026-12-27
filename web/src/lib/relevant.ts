/**
 * The expression language used by `relevant` and `calculated` fields.
 *
 * The same language is implemented in Python on the server
 * (api/app/science/expressions.py), and this file is copied as is into the
 * phone app. api/tests/expression_cases.json is run against all of them.
 *
 *   or_expr  := and_expr ('or' and_expr)*
 *   and_expr := cmp ('and' cmp)*
 *   cmp      := sum (('='|'!='|'<'|'>'|'<='|'>=') sum)?
 *   sum      := product (('+'|'-') product)*
 *   product  := unary (('*'|'/'|'div'|'mod') unary)*
 *   unary    := '-' unary | primary
 *   primary  := number | string | field | '(' or_expr ')' | function '(' args ')'
 *
 * A blank answer is "no value", never zero: arithmetic on it gives no value,
 * and ordering comparisons (<, >) with it are false. Use coalesce(x, 0) to
 * count a blank as zero.
 */

export type FormValues = Record<string, any>;

const ARGS: Record<string, number | null> = {
  selected: 2, not: 1, if: 3, coalesce: null, round: null, int: 1, abs: 1, min: null, max: null,
  "count-selected": 1, "string-length": 1, true: 0, false: 0,
};

type Node =
  | { k: "lit"; v: any }
  | { k: "field"; id: string }
  | { k: "or" | "and"; a: Node; b: Node }
  | { k: "cmp" | "math"; op: string; a: Node; b: Node }
  | { k: "call"; name: string; args: Node[] };

interface Token { kind: "num" | "str" | "func" | "ident" | "op" | "end"; text: string }

export class ExpressionError extends Error {}

// Letters of any alphabet, without the regex "u" flag that older engines lack.
const isLetter = (c: string) => c === "_" || c.toLowerCase() !== c.toUpperCase() || (c > "\u007f" && !/\s/.test(c));
const isDigit = (c: string) => c >= "0" && c <= "9";

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    const rest = text.slice(i);
    const num = /^(\d+(\.\d+)?|\.\d+)/.exec(rest);
    if (num) { out.push({ kind: "num", text: num[0] }); i += num[0].length; continue; }
    if (c === "'" || c === '"') {
      const end = text.indexOf(c, i + 1);
      if (end < 0) throw new ExpressionError(`Can't read '${rest.slice(0, 20)}'`);
      out.push({ kind: "str", text: text.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const fn = /^(count-selected|string-length)(?=\s*\()/.exec(rest);
    if (fn) { out.push({ kind: "func", text: fn[0] }); i += fn[0].length; continue; }
    if (isLetter(c)) {
      let j = i;
      while (j < text.length && (isLetter(text[j]) || isDigit(text[j]))) j++;
      out.push({ kind: "ident", text: text.slice(i, j) });
      i = j;
      continue;
    }
    const op = /^(<=|>=|!=|[=<>+\-*/(),])/.exec(rest);
    if (!op) throw new ExpressionError(`Can't read '${rest.slice(0, 20)}'`);
    out.push({ kind: "op", text: op[0] });
    i += op[0].length;
  }
  return out;
}

class Parser {
  private i = 0;
  private readonly toks: Token[];
  constructor(text: string) { this.toks = tokenize(text); }

  private peek(): Token { return this.toks[this.i] ?? { kind: "end", text: "" }; }
  private take(): Token { const t = this.peek(); this.i++; return t; }
  private op(...ops: string[]) { const t = this.peek(); return t.kind === "op" && ops.includes(t.text); }
  private word(...w: string[]) { const t = this.peek(); return t.kind === "ident" && w.includes(t.text); }
  private expect(op: string) {
    const t = this.take();
    if (t.kind !== "op" || t.text !== op) throw new ExpressionError(`Expected '${op}'${t.text ? ` before '${t.text}'` : " at the end"}`);
  }

  parse(): Node {
    const n = this.or();
    if (this.peek().kind !== "end") throw new ExpressionError(`Didn't expect '${this.peek().text}'`);
    return n;
  }
  private or(): Node {
    let n = this.and();
    while (this.word("or")) { this.take(); n = { k: "or", a: n, b: this.and() }; }
    return n;
  }
  private and(): Node {
    let n = this.cmp();
    while (this.word("and")) { this.take(); n = { k: "and", a: n, b: this.cmp() }; }
    return n;
  }
  private cmp(): Node {
    const n = this.sum();
    if (!this.op("=", "!=", "<", ">", "<=", ">=")) return n;
    return { k: "cmp", op: this.take().text, a: n, b: this.sum() };
  }
  private sum(): Node {
    let n = this.product();
    while (this.op("+", "-")) n = { k: "math", op: this.take().text, a: n, b: this.product() };
    return n;
  }
  private product(): Node {
    let n = this.unary();
    while (this.op("*", "/") || this.word("div", "mod")) {
      const t = this.take().text;
      n = { k: "math", op: t === "div" ? "/" : t, a: n, b: this.unary() };
    }
    return n;
  }
  private unary(): Node {
    if (this.op("-")) { this.take(); return { k: "math", op: "-", a: { k: "lit", v: 0 }, b: this.unary() }; }
    return this.primary();
  }
  private primary(): Node {
    const t = this.take();
    if (t.kind === "num") return { k: "lit", v: parseFloat(t.text) };
    if (t.kind === "str") return { k: "lit", v: t.text };
    if (t.kind === "op" && t.text === "(") { const n = this.or(); this.expect(")"); return n; }
    if (t.kind === "ident" || t.kind === "func") {
      if (this.op("(")) {
        if (!Object.prototype.hasOwnProperty.call(ARGS, t.text)) throw new ExpressionError(`${t.text}() isn't available in Questbee`);
        this.take();
        const args: Node[] = [];
        if (!this.op(")")) {
          args.push(this.or());
          while (this.op(",")) { this.take(); args.push(this.or()); }
        }
        this.expect(")");
        const need = ARGS[t.text];
        if (need !== null && args.length !== need) throw new ExpressionError(`${t.text}() needs ${need} value${need === 1 ? "" : "s"}`);
        if (need === null && !args.length) throw new ExpressionError(`${t.text}() needs a value`);
        return { k: "call", name: t.text, args };
      }
      if (["and", "or", "div", "mod"].includes(t.text)) throw new ExpressionError(`Something is missing before '${t.text}'`);
      return { k: "field", id: t.text };
    }
    throw new ExpressionError(t.text ? `Didn't expect '${t.text}'` : "The expression stops too early");
  }
}

const blank = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** The value as a number, or null when it isn't entirely one ("12 kg" and dates aren't). */
export function toNumber(v: any): number | null {
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v === "string" && /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(v)) return parseFloat(v);
  return null;
}

function toText(v: any): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "object" && !Array.isArray(v) && "choice" in v) return toText(v.choice);
  return String(v);
}

const truthy = (v: any): boolean => (typeof v === "boolean" ? v : !blank(v) && toNumber(v) !== 0);

function compare(op: string, a: any, b: any): boolean {
  if (op !== "=" && op !== "!=" && (blank(a) || blank(b))) return false;
  let x: any = toNumber(a), y: any = toNumber(b);
  if (x === null || y === null) { x = toText(a); y = toText(b); }
  switch (op) {
    case "=": return x === y;
    case "!=": return x !== y;
    case "<": return x < y;
    case ">": return x > y;
    case "<=": return x <= y;
    default: return x >= y;
  }
}

function run(n: Node, values: FormValues): any {
  switch (n.k) {
    case "lit": return n.v;
    case "field": return Object.prototype.hasOwnProperty.call(values, n.id) ? values[n.id] : null;
    case "or": return truthy(run(n.a, values)) || truthy(run(n.b, values));
    case "and": return truthy(run(n.a, values)) && truthy(run(n.b, values));
    case "cmp": return compare(n.op, run(n.a, values), run(n.b, values));
    case "math": {
      const a = toNumber(run(n.a, values)), b = toNumber(run(n.b, values));
      if (a === null || b === null || ((n.op === "/" || n.op === "mod") && b === 0)) return null;
      return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : n.op === "/" ? a / b : a % b;
    }
  }
  const { name, args } = n;
  if (name === "if") return run(truthy(run(args[0], values)) ? args[1] : args[2], values);
  const v = args.map((a) => run(a, values));
  switch (name) {
    case "true": return true;
    case "false": return false;
    case "not": return !truthy(v[0]);
    case "selected": return Array.isArray(v[0]) ? v[0].map(toText).includes(toText(v[1])) : toText(v[0]) === toText(v[1]);
    case "count-selected": return Array.isArray(v[0]) ? v[0].length : blank(v[0]) ? 0 : 1;
    case "string-length": return toText(v[0]).length;
    case "coalesce": return v.find((x) => !blank(x)) ?? null;
    case "min":
    case "max": {
      const known = v.map(toNumber).filter((x): x is number => x !== null);
      return known.length ? Math[name](...known) : null;
    }
  }
  const x = toNumber(v[0]);
  if (x === null) return null;
  if (name === "abs") return Math.abs(x);
  if (name === "int") return Math.trunc(x);
  const p = Math.pow(10, Math.trunc(toNumber(v[1]) ?? 0));
  return Math.floor(x * p + 0.5) / p;
}

/** What's wrong with an expression, or null when it's fine (or empty). */
export function expressionProblem(text: string | undefined): string | null {
  if (!text || !text.trim()) return null;
  try { new Parser(text).parse(); return null; } catch (e) { return (e as Error).message; }
}

/** Should the question be shown? An unreadable rule shows it, so nothing is lost. */
export function evaluateRelevant(text: string | undefined, values: FormValues): boolean {
  if (!text || !text.trim()) return true;
  try { return truthy(run(new Parser(text).parse(), values)); } catch { return true; }
}

/** The calculated value (number, text or true/false), or null. */
export function calculate(text: string | undefined, values: FormValues): any {
  if (!text || !text.trim()) return null;
  try { return run(new Parser(text).parse(), values); } catch { return null; }
}
