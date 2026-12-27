"""
The expression language used by `relevant` and `calculated` fields.

The same language is implemented in TypeScript for the web and the phone
(`web/src/lib/relevant.ts`). `tests/expression_cases.json` is run by both test
suites, so a rule can't mean one thing in the field and another on the server.

  or_expr  := and_expr ('or' and_expr)*
  and_expr := cmp ('and' cmp)*
  cmp      := sum (('='|'!='|'<'|'>'|'<='|'>=') sum)?
  sum      := product (('+'|'-') product)*
  product  := unary (('*'|'/'|'div'|'mod') unary)*
  unary    := '-' unary | primary
  primary  := number | string | field | '(' or_expr ')' | function '(' args ')'

A blank answer is "no value", never zero: arithmetic on it gives no value, and
ordering comparisons (<, >) with it are false. Use coalesce(x, 0) to count a
blank as zero.
"""

import math
import re

FUNCTIONS = {
    "selected",
    "not",
    "if",
    "coalesce",
    "round",
    "int",
    "abs",
    "min",
    "max",
    "count-selected",
    "string-length",
    "true",
    "false",
}

_TOKEN = re.compile(
    r"\s*(?:(?P<num>\d+(?:\.\d+)?|\.\d+)|(?P<str>'[^']*'|\"[^\"]*\")"
    r"|(?P<func>(?:count-selected|string-length)(?=\s*\())"
    r"|(?P<ident>[^\W\d]\w*)|(?P<op><=|>=|!=|[=<>+\-*/(),]))"
)
_NUMBER = re.compile(r"^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$")


class ExpressionError(ValueError):
    """The expression can't be understood. The message is written for the form's author."""


def to_number(v):
    """The value as a float, or None when it isn't entirely a number ('12 kg' and dates aren't)."""
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    if isinstance(v, str) and _NUMBER.match(v):
        return float(v)
    return None


def to_text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, dict) and "choice" in v:  # select_one_other
        return to_text(v["choice"])
    return str(v)


def _blank(v) -> bool:
    return v is None or v == "" or v == []


def _truthy(v) -> bool:
    return v if isinstance(v, bool) else not _blank(v) and to_number(v) != 0


def _tokenize(text: str) -> list[tuple[str, str]]:
    out, i = [], 0
    text = text.rstrip()
    while i < len(text):
        m = _TOKEN.match(text, i)
        if not m:
            raise ExpressionError(f"Can't read '{text[i:].strip()[:20]}'")
        kind = m.lastgroup or ""
        out.append((kind, m.group(kind)))
        i = m.end()
    return out


class _Parser:
    def __init__(self, text: str):
        self.toks = _tokenize(text)
        self.i = 0

    def peek(self):
        return self.toks[self.i] if self.i < len(self.toks) else ("end", "")

    def take(self):
        t = self.peek()
        self.i += 1
        return t

    def is_word(self, *words):
        k, v = self.peek()
        return k == "ident" and v in words

    def expect(self, op):
        k, v = self.take()
        if k != "op" or v != op:
            raise ExpressionError(f"Expected '{op}'" + (f" before '{v}'" if v else " at the end"))

    def parse(self):
        node = self.or_()
        if self.peek()[0] != "end":
            raise ExpressionError(f"Didn't expect '{self.peek()[1]}'")
        return node

    def or_(self):
        n = self.and_()
        while self.is_word("or"):
            self.take()
            n = ("or", n, self.and_())
        return n

    def and_(self):
        n = self.cmp()
        while self.is_word("and"):
            self.take()
            n = ("and", n, self.cmp())
        return n

    def cmp(self):
        n = self.sum()
        k, v = self.peek()
        if k == "op" and v in ("=", "!=", "<", ">", "<=", ">="):
            self.take()
            n = ("cmp", v, n, self.sum())
        return n

    def sum(self):
        n = self.product()
        while self.peek() in (("op", "+"), ("op", "-")):
            n = ("math", self.take()[1], n, self.product())
        return n

    def product(self):
        n = self.unary()
        while self.peek() in (("op", "*"), ("op", "/")) or self.is_word("div", "mod"):
            op = {"div": "/", "mod": "mod"}.get(self.peek()[1], self.peek()[1])
            self.take()
            n = ("math", op, n, self.unary())
        return n

    def unary(self):
        if self.peek() == ("op", "-"):
            self.take()
            return ("math", "-", ("lit", 0.0), self.unary())
        return self.primary()

    def primary(self):
        k, v = self.take()
        if k == "num":
            return ("lit", float(v))
        if k == "str":
            return ("lit", v[1:-1])
        if k == "op" and v == "(":
            n = self.or_()
            self.expect(")")
            return n
        if k in ("ident", "func"):
            if self.peek() == ("op", "("):
                if v not in FUNCTIONS:
                    raise ExpressionError(f"{v}() isn't available in Questbee")
                self.take()
                args = []
                if self.peek() != ("op", ")"):
                    args.append(self.or_())
                    while self.peek() == ("op", ","):
                        self.take()
                        args.append(self.or_())
                self.expect(")")
                need = {
                    "selected": 2,
                    "if": 3,
                    "not": 1,
                    "true": 0,
                    "false": 0,
                    "abs": 1,
                    "int": 1,
                    "count-selected": 1,
                    "string-length": 1,
                }.get(v)
                if need is not None and len(args) != need:
                    raise ExpressionError(f"{v}() needs {need} value{'' if need == 1 else 's'}")
                if need is None and not args:
                    raise ExpressionError(f"{v}() needs a value")
                return ("call", v, args)
            if v in ("and", "or", "div", "mod"):
                raise ExpressionError(f"Something is missing before '{v}'")
            return ("field", v)
        raise ExpressionError(f"Didn't expect '{v}'" if v else "The expression stops too early")


def _compare(op, a, b) -> bool:
    if op in ("<", ">", "<=", ">=") and (_blank(a) or _blank(b)):
        return False
    x, y = to_number(a), to_number(b)
    if x is None or y is None:
        x, y = to_text(a), to_text(b)
    return {"=": x == y, "!=": x != y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y}[op]


def _eval(n, values):
    kind = n[0]
    if kind == "lit":
        return n[1]
    if kind == "field":
        return values.get(n[1])
    if kind == "or":
        return _truthy(_eval(n[1], values)) or _truthy(_eval(n[2], values))
    if kind == "and":
        return _truthy(_eval(n[1], values)) and _truthy(_eval(n[2], values))
    if kind == "cmp":
        return _compare(n[1], _eval(n[2], values), _eval(n[3], values))
    if kind == "math":
        a, b = to_number(_eval(n[2], values)), to_number(_eval(n[3], values))
        if a is None or b is None or (n[1] in ("/", "mod") and b == 0):
            return None
        return {
            "+": a + b,
            "-": a - b,
            "*": a * b,
            "/": a / b if b else None,
            "mod": math.fmod(a, b) if b else None,
        }[n[1]]
    name, args = n[1], n[2]
    if name == "if":
        return _eval(args[1] if _truthy(_eval(args[0], values)) else args[2], values)
    v = [_eval(a, values) for a in args]
    if name == "true":
        return True
    if name == "false":
        return False
    if name == "not":
        return not _truthy(v[0])
    if name == "selected":
        if isinstance(v[0], list):
            return to_text(v[1]) in [to_text(x) for x in v[0]]
        return to_text(v[0]) == to_text(v[1])
    if name == "count-selected":
        return float(len(v[0])) if isinstance(v[0], list) else (0.0 if _blank(v[0]) else 1.0)
    if name == "string-length":
        return float(len(to_text(v[0])))
    if name == "coalesce":
        return next((x for x in v if not _blank(x)), None)
    nums = [to_number(x) for x in v]
    if name in ("min", "max"):
        known = [x for x in nums if x is not None]
        return (min if name == "min" else max)(known) if known else None
    if nums[0] is None:
        return None
    if name == "abs":
        return abs(nums[0])
    if name == "int":
        return float(math.trunc(nums[0]))
    # round half up, the same on every device (Python and JavaScript differ by default)
    p = 10 ** int(nums[1] if len(nums) > 1 and nums[1] is not None else 0)
    return math.floor(nums[0] * p + 0.5) / p


def parse(text: str):
    return _Parser(text).parse()


def problem(text: str | None) -> str | None:
    """What's wrong with an expression, or None when it's fine (or empty)."""
    if not text or not text.strip():
        return None
    try:
        parse(text)
    except ExpressionError as e:
        return str(e)
    return None


def fields_used(text: str) -> set[str]:
    found: set[str] = set()

    def walk(n):
        if isinstance(n, tuple):
            if n[0] == "field":
                found.add(n[1])
            for x in n[1:]:
                walk(x)
        elif isinstance(n, list):
            for x in n:
                walk(x)

    walk(parse(text))
    return found


def is_relevant(text: str | None, values: dict) -> bool:
    """Should the question be shown? An unreadable rule shows it, so nothing is lost."""
    if not text or not text.strip():
        return True
    try:
        return _truthy(_eval(parse(text), values))
    except ExpressionError:
        return True


def calculate(text: str | None, values: dict):
    """The calculated value (number, text or true/false), or None."""
    if not text or not text.strip():
        return None
    try:
        return _eval(parse(text), values)
    except ExpressionError:
        return None
