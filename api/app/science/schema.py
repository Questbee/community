"""
Reading form schemas and the answers collected with them.

Answers inside a group are stored nested ({"site": {"ph": 7.1}}), and a form
changes over its life. These helpers are the one place that knows how to find a
value and which questions a dataset has, across every published version.
"""

import re
from dataclasses import dataclass
from dataclasses import field as dc_field

from app.science.expressions import is_relevant, to_number

DISPLAY = frozenset({"note", "divider"})
MEDIA = frozenset({"photo", "audio", "signature", "file"})
LOCATION = frozenset({"geopoint", "geotrace", "route"})
CHOICE = frozenset({"select_one", "select_multiple", "select_one_other"})
# Answers that identify a person unless the author says otherwise.
PERSONAL_BY_DEFAULT = frozenset({"email", "phone", "signature", "photo", "audio", "file"})
OTHER = "__other__"


@dataclass
class Question:
    """One question of a dataset, merged over every version of its form."""

    id: str
    type: str
    label: str
    spec: dict
    group: str = ""
    versions: list[int] = dc_field(default_factory=list)
    retired: bool = False

    @property
    def personal(self) -> bool:
        return bool(self.spec.get("personal", self.type in PERSONAL_BY_DEFAULT))


def paths(fields: list, prefix: tuple = (), group: str = "") -> list[tuple[tuple, dict, str]]:
    """(path, field, group label) for every question; groups are opened, repeats are not."""
    out = []
    for f in fields or []:
        t = f.get("type")
        if t in DISPLAY or not f.get("id"):
            continue
        if t == "group":
            out += paths(f.get("fields", []), (*prefix, f["id"]), f.get("label") or f["id"])
        else:
            out.append(((*prefix, f["id"]), f, group))
    return out


def get_at(data, path: tuple):
    """Value at a path. Falls back to the bare id, which is how scripts often post grouped answers."""
    cur = data
    for key in path:
        if not isinstance(cur, dict) or key not in cur:
            return data.get(path[-1]) if isinstance(data, dict) and len(path) > 1 else None
        cur = cur[key]
    return cur


def set_at(data: dict, path: tuple, value) -> dict:
    """A copy of `data` with the value replaced."""
    out = dict(data)
    if len(path) == 1:
        out[path[0]] = value
    else:
        inner = out.get(path[0])
        out[path[0]] = set_at(inner if isinstance(inner, dict) else {}, path[1:], value)
    return out


def answers(fields: list, data: dict) -> dict:
    """{question id: value}, whatever group each one sits in."""
    return {p[-1]: get_at(data or {}, p) for p, _, _ in paths(fields)}


def merge_versions(versions: list[tuple[int, list]]) -> list[Question]:
    """Every question ever asked: the current version's order first, then retired ones."""
    out: dict[str, Question] = {}
    ordered = sorted(versions, key=lambda v: v[0], reverse=True)
    for i, (num, fields) in enumerate(ordered):
        for path, f, group in paths(fields):
            q = out.get(path[-1])
            if q is None:
                out[path[-1]] = q = Question(
                    id=path[-1],
                    type=f.get("type", "text"),
                    spec=dict(f),
                    group=group,
                    label=(f.get("label") or path[-1]).strip(),
                    retired=i > 0,
                )
            else:
                _merge_spec(q.spec, f)
            q.versions.insert(0, num)
    return list(out.values())


def _merge_spec(newer: dict, older: dict) -> None:
    """Keep options and repeat columns an older version had, so old answers stay readable."""
    if older.get("options"):
        known = {o.get("value") for o in newer.get("options", [])}
        newer["options"] = [
            *newer.get("options", []),
            *(o for o in older["options"] if o.get("value") not in known),
        ]
    if newer.get("type") == "repeat" and older.get("type") == "repeat":
        known_ids = {p[-1] for p, _, _ in paths(newer.get("fields", []))}
        newer["fields"] = [
            *newer.get("fields", []),
            *(f for p, f, _ in paths(older.get("fields", [])) if p[-1] not in known_ids),
        ]
    if older.get("personal"):  # once personal, always handled as personal
        newer["personal"] = True


def media_fields(fields: list) -> set[str]:
    """Ids of every question that takes a file, repeats included."""
    out = set()
    for f in fields or []:
        if f.get("type") in MEDIA:
            out.add(f["id"])
        out |= media_fields(f.get("fields") or [])
    return out


def split_other(v) -> tuple[str, str]:
    """(choice, other text) for a 'select one + other' answer, in any shape clients have used."""
    if isinstance(v, dict):
        choice = v.get("choice", v.get("selection", "")) or ""
        text = v.get("other", v.get("other_text", "")) or ""
        return ("other" if choice == OTHER else str(choice)), str(text)
    return ("" if v is None else str(v)), ""


def is_blank(v) -> bool:
    if isinstance(v, dict) and "choice" in v:
        return not v.get("choice") or (
            v["choice"] == OTHER and not str(v.get("other") or "").strip()
        )
    return v is None or v == "" or v == [] or v == {}


@dataclass
class Problem:
    code: str  # required | range | pattern | option | number
    field_id: str
    label: str
    message: str


def check_answers(fields: list, data: dict, outer: dict | None = None) -> list[Problem]:
    """Problems in one record. Questions hidden by skip logic are never a problem."""
    data = data if isinstance(data, dict) else {}
    # Rules see every answer, whatever group it sits in.
    scope = {**(outer or {}), **answers(fields, data), **data}
    out: list[Problem] = []
    for f in fields or []:
        fid, t = f.get("id"), f.get("type")
        if (
            not fid
            or t in DISPLAY
            or t == "calculated"
            or not is_relevant(f.get("relevant"), scope)
        ):
            continue
        label = f.get("label") or fid
        v = data.get(fid)
        if t == "group":
            inner = (
                v
                if isinstance(v, dict)
                else {
                    c.get("id"): data[c.get("id")]
                    for c in f.get("fields", [])
                    if c.get("id") in data
                }
            )
            out += check_answers(f.get("fields", []), inner, scope)
            continue
        if t == "repeat":
            rows = v if isinstance(v, list) else []
            low = f.get("min_count") or (1 if f.get("required") else 0)
            if len(rows) < low:
                out.append(Problem("required", fid, label, f"{label}: at least {low} needed"))
            for row in rows:
                out += check_answers(f.get("fields", []), row, scope)
            continue
        if is_blank(v):
            if f.get("required"):
                out.append(Problem("required", fid, label, f"{label} is required"))
            continue
        out += _check_value(f, v, label)
    return out


def _check_value(f: dict, v, label: str) -> list[Problem]:
    t, fid = f.get("type"), f["id"]
    if t == "number":
        n = to_number(v)
        if n is None:
            return [Problem("number", fid, label, f"{label}: '{v}' isn't a number")]
        lo, hi, unit = to_number(f.get("min")), to_number(f.get("max")), f.get("unit") or ""
        tail = f" {unit}" if unit else ""
        if lo is not None and n < lo:
            return [
                Problem(
                    "range",
                    fid,
                    label,
                    f"{label}: {n:g}{tail} is below the minimum of {lo:g}{tail}",
                )
            ]
        if hi is not None and n > hi:
            return [
                Problem(
                    "range",
                    fid,
                    label,
                    f"{label}: {n:g}{tail} is above the maximum of {hi:g}{tail}",
                )
            ]
    if t in ("text", "barcode") and f.get("pattern"):
        try:
            if not re.fullmatch(f["pattern"], str(v)):
                return [
                    Problem(
                        "pattern",
                        fid,
                        label,
                        f.get("pattern_message") or f"{label} isn't in the expected format",
                    )
                ]
        except re.error:
            pass
    if t in ("select_one", "select_multiple") and f.get("options"):
        known = {str(o.get("value")) for o in f["options"]}
        bad = [str(x) for x in (v if isinstance(v, list) else [v]) if str(x) not in known]
        if bad:
            return [Problem("option", fid, label, f"{label}: '{bad[0]}' isn't one of the options")]
    return []
