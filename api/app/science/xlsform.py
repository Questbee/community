"""
XLSForm in and out: the spreadsheet format ODK, KoboToolbox, SurveyCTO and Ona share.

Importing never guesses in silence. Whatever Questbee can't reproduce exactly is
listed in the report, with the row it came from, so the author can fix it before
anyone collects data.
"""

import io
import re

from openpyxl import Workbook, load_workbook

from app.science import expressions

MAX_ROWS = 5000
SIMPLE = {
    "text": "text",
    "string": "text",
    "integer": "number",
    "int": "number",
    "decimal": "number",
    "date": "date",
    "time": "time",
    "datetime": "datetime",
    "note": "note",
    "image": "photo",
    "photo": "photo",
    "audio": "audio",
    "video": "file",
    "file": "file",
    "geopoint": "geopoint",
    "location": "geopoint",
    "geotrace": "geotrace",
    "barcode": "barcode",
    "calculate": "calculated",
    "hidden": "hidden",
    "range": "number",
    "start": "timestamp",
}
AUTOMATIC = {
    "end",
    "today",
    "deviceid",
    "username",
    "phonenumber",
    "simserial",
    "subscriberid",
    "audit",
    "start-geopoint",
    "background-audio",
}
TO_XLS = {
    "text": "text",
    "textarea": "text",
    "number": "decimal",
    "email": "text",
    "phone": "text",
    "date": "date",
    "time": "time",
    "datetime": "datetime",
    "timestamp": "datetime",
    "note": "note",
    "photo": "image",
    "audio": "audio",
    "signature": "image",
    "file": "file",
    "geopoint": "geopoint",
    "geotrace": "geotrace",
    "route": "geotrace",
    "barcode": "barcode",
    "calculated": "calculate",
    "hidden": "hidden",
}


class XLSFormError(ValueError):
    pass


def _txt(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _sheet(wb, name: str) -> list[tuple[int, dict]]:
    ws = next((wb[n] for n in wb.sheetnames if n.strip().lower() == name), None)
    if ws is None:
        return []
    head: list[str] | None = None
    out = []
    for n, row in enumerate(ws.iter_rows(values_only=True), 1):
        if n > MAX_ROWS:
            raise XLSFormError(f"The '{name}' sheet has more than {MAX_ROWS} rows")
        cells = [_txt(c) for c in row]
        if not any(cells):
            continue
        if head is None:
            head = [
                re.sub(r"\s*::?\s*", "::", c, count=1)
                if re.match(r"(?i)(label|hint|image|media)\s*:", c)
                else c.lower()
                for c in cells
            ]
            continue
        out.append((n, {h: c for h, c in zip(head, cells) if h}))
    return out


def _lang(col: str) -> tuple[str, str]:
    """'label::Español (es)' → ('label', 'Español (es)')"""
    kind, _, lang = col.partition("::")
    return kind.strip().lower(), lang.strip()


def _texts(row: dict, kind: str) -> dict[str, str]:
    """{language: text}; '' is the column without a language."""
    return {lang: v for k, v in row.items() for c, lang in [_lang(k)] if c == kind and v}


class _Importer:
    def __init__(self, wb):
        self.survey, self.choices_rows = _sheet(wb, "survey"), _sheet(wb, "choices")
        self.settings = (_sheet(wb, "settings") or [(0, {})])[0][1]
        if not self.survey:
            raise XLSFormError("This spreadsheet has no 'survey' sheet, so it isn't an XLSForm")
        self.report: list[dict] = []
        self.names: dict[str, str] = {}
        self.used: set[str] = set()
        langs = [
            lang
            for _, r in [*self.survey, *self.choices_rows]
            for k in r
            for c, lang in [_lang(k)]
            if c in ("label", "hint") and lang
        ]
        self.languages = list(dict.fromkeys(langs))
        default = self.settings.get("default_language", "")
        self.default = (
            default if default in self.languages else (self.languages[0] if self.languages else "")
        )
        self.choices = self._choices()

    def say(self, row: int, name: str, message: str) -> None:
        self.report.append({"row": row, "question": name, "message": message})

    def _text(self, row: dict, kind: str) -> tuple[str, dict[str, str]]:
        """(text in the default language, {other language: text})"""
        t = _texts(row, kind)
        main = t.get("") or t.get(self.default) or next(iter(t.values()), "")
        return self._refs(main), {k: self._refs(v) for k, v in t.items() if k and k != self.default}

    @staticmethod
    def _refs(s: str) -> str:
        return re.sub(r"</?[a-z][^>]*>", "", s)

    def _choices(self) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {}
        for _, r in self.choices_rows:
            lst, value = r.get("list_name") or r.get("list name"), r.get("name") or r.get("value")
            if not lst or not value:
                continue
            label, other = self._text(r, "label")
            opt: dict = {"value": value, "label": label or value}
            if other:
                opt["translations"] = other
            out.setdefault(lst, []).append(opt)
        return out

    def _id(self, name: str, row: int) -> str:
        fid = re.sub(r"\W+", "_", name, flags=re.ASCII).strip("_") or f"question_{row}"
        fid = f"q_{fid}" if fid[0].isdigit() else fid
        base, n = fid, 2
        while fid in self.used or fid in ("and", "or", "div", "mod"):
            fid, n = f"{base}_{n}", n + 1
        self.used.add(fid)
        if fid != name and name:
            self.say(
                row,
                name,
                f"Renamed to '{fid}': ids use letters, numbers and _ and appear once per form",
            )
        self.names.setdefault(name, fid)
        return fid

    def expression(self, text: str) -> str:
        s = re.sub(r"\$\{\s*([^}]+?)\s*\}", lambda m: f" {self.names.get(m[1], m[1])} ", text)
        s = re.sub(r"\bstring-length\b", "string-length", s)
        return re.sub(r"\s+", " ", s).strip()

    def _rule(self, row: int, name: str, what: str, text: str) -> str | None:
        """The rule in Questbee's language, or None with an entry in the report."""
        if not text:
            return None
        expr = self.expression(text)
        why = expressions.problem(expr)
        if not why:
            missing = expressions.fields_used(expr) - self.used
            why = f"it uses '{sorted(missing)[0]}', which isn't in the form" if missing else None
        if why:
            self.say(row, name, f"{what} not imported ({why}): {text}")
            return None
        return expr

    def _constraint(self, f: dict, row: int, name: str, text: str, message: str) -> None:
        if not text:
            return
        limits: dict = {}
        for part in re.split(r"\s+and\s+", text.strip()):
            part = part.strip().strip("()")
            m = re.fullmatch(r"\.\s*(>=|<=)\s*(-?\d+(?:\.\d+)?)", part)
            rx = re.fullmatch(r"regex\(\s*\.\s*,\s*(['\"])(.+)\1\s*\)?", part)
            if m and f["type"] == "number":
                limits["min" if m[1] == ">=" else "max"] = float(m[2]) if "." in m[2] else int(m[2])
            elif rx and f["type"] == "text":
                limits["pattern"] = rx[2]
                if message:
                    limits["pattern_message"] = message
            else:
                self.say(
                    row,
                    name,
                    f"Limit not imported (Questbee checks a minimum, a maximum or a pattern): {text}",
                )
                return
        f.update(limits)

    def run(self) -> dict:
        # Ids first: a rule may refer to a question further down.
        ids = {n: self._id(r.get("name", ""), n) for n, r in self.survey if self._makes_field(r)}
        root: list = []
        stack: list[tuple[str, list]] = [("form", root)]
        for n, r in self.survey:
            raw = re.sub(r"\s+", " ", r.get("type", "")).strip()
            low = raw.lower()
            name = r.get("name", "")
            m = re.fullmatch(r"(begin|end)[ _]?(group|repeat)", low)
            if m and m[1] == "end":
                if len(stack) == 1 or stack[-1][0] != m[2]:
                    raise XLSFormError(f"Row {n}: 'end {m[2]}' doesn't match an open {m[2]}")
                stack.pop()
                continue
            if not raw:
                continue
            if low in AUTOMATIC or low.replace(" ", "") in AUTOMATIC:
                self.say(
                    n,
                    name or raw,
                    f"'{raw}' left out: Questbee records who, when and which device by itself",
                )
                continue
            if r.get("disabled", "").lower() in ("yes", "true"):
                continue
            f = self._field(n, r, raw, low, ids.get(n, ""), m)
            stack[-1][1].append(f)
            if m:
                stack.append((m[2], f["fields"]))
        if len(stack) > 1:
            raise XLSFormError(f"A {stack[-1][0]} is opened but never closed")
        schema: dict = {
            "version": 1,
            "title": self.settings.get("form_title") or "Imported form",
            "fields": root,
        }
        if len(self.languages) > 1:
            schema["default_language"] = self.default
            schema["languages"] = [x for x in self.languages if x != self.default]
        return {"schema": schema, "report": self.report}

    @staticmethod
    def _makes_field(r: dict) -> bool:
        low = r.get("type", "").lower().strip()
        return (
            bool(low)
            and not low.startswith("end")
            and low not in AUTOMATIC
            and r.get("disabled", "").lower() not in ("yes", "true")
        )

    def _field(self, n: int, r: dict, raw: str, low: str, fid: str, section) -> dict:
        name = r.get("name", "") or fid
        label, label_tr = self._text(r, "label")
        hint, hint_tr = self._text(r, "hint")
        f: dict = {"id": fid, "type": "text", "label": label or name}
        sel = re.match(
            r"(?i)(select[ _]one|select[ _]multiple|select1|select|rank)(?:[ _]from[ _]file)?\s+(\S+)(.*)",
            raw,
        )
        if section:
            f.update(type=section[2], fields=[])
            if section[2] == "repeat" and r.get("repeat_count"):
                if r["repeat_count"].isdigit():
                    f["min_count"] = f["max_count"] = int(r["repeat_count"])
                else:
                    self.say(
                        n,
                        name,
                        f"Repeat count not imported; people add entries themselves: {r['repeat_count']}",
                    )
        elif sel:
            kind, lst, rest = sel[1].lower().replace("_", " "), sel[2], sel[3].lower()
            f["type"] = "select_multiple" if kind in ("select multiple", "select") else "select_one"
            f["options"] = [dict(o) for o in self.choices.get(lst, [])]
            if kind == "rank":
                f["type"] = "text"
                f.pop("options")
                self.say(n, name, "Ranking isn't available: imported as a text answer")
            elif not f["options"]:
                f["options"] = [{"value": "option_1", "label": "Option 1"}]
                self.say(
                    n,
                    name,
                    f"The choice list '{lst}' is empty or in a separate file: add the options in the builder",
                )
            if "or_other" in rest.replace(" ", "_") and f["type"] != "text":
                if f["type"] == "select_one":
                    f["type"] = "select_one_other"
                else:
                    f["options"].append({"value": "other", "label": "Other"})
                    self.say(n, name, "'Other' was added as an option without a text box")
            if r.get("choice_filter"):
                self.say(
                    n,
                    name,
                    f"All options are shown; filtering them isn't available: {r['choice_filter']}",
                )
        elif low == "acknowledge" or low == "trigger":
            f.update(type="select_one", options=[{"value": "ok", "label": "OK"}])
        elif low.split(" ")[0] in SIMPLE:
            f["type"] = SIMPLE[low.split(" ")[0]]
            if low == "video":
                self.say(n, name, "Video becomes a file attachment")
        elif low == "geoshape":
            f["type"] = "geotrace"
            self.say(n, name, "Area becomes a line: walk the edge and return to the start")
        else:
            self.say(n, name, f"'{raw}' isn't available: imported as a text answer")
        if f["type"] == "text" and "multiline" in r.get("appearance", "").lower():
            f["type"] = "textarea"
        if f["type"] == "photo" and "signature" in r.get("appearance", "").lower():
            f["type"] = "signature"
        if f["type"] == "note":
            f["body"] = label
        if low == "range":
            for part in r.get("parameters", "").replace(";", " ").split():
                k, _, v = part.partition("=")
                if k in ("start", "end") and expressions.to_number(v) is not None:
                    f["min" if k == "start" else "max"] = expressions.to_number(v)
        if hint:
            f["hint"] = hint
        tr = {
            lang: {
                k: v
                for k, v in (
                    ("label", label_tr.get(lang)),
                    ("hint", hint_tr.get(lang)),
                    ("body", label_tr.get(lang) if f["type"] == "note" else None),
                )
                if v
            }
            for lang in {**label_tr, **hint_tr}
        }
        if tr:
            f["translations"] = tr
        if r.get("required", "").lower() in ("yes", "true", "true()"):
            f["required"] = True
        elif r.get("required", "").lower() not in ("", "no", "false", "false()"):
            self.say(n, name, f"Only sometimes required: set to optional ({r['required']})")
        if r.get("read_only", r.get("readonly", "")).lower() in ("yes", "true", "true()"):
            f["read_only"] = True
        relevant = self._rule(n, name, "Skip rule", r.get("relevant", ""))
        if relevant:
            f["relevant"] = relevant
        calc = r.get("calculation", "")
        if f["type"] == "calculated":
            f["expression"] = self._rule(n, name, "Calculation", calc) or ""
        elif calc:
            self.say(n, name, f"Calculated default not imported: {calc}")
        if r.get("default"):
            if re.search(r"[(${]", r["default"]):
                if r["default"].replace(" ", "") in ("today()", "now()"):
                    f["default"] = r["default"].strip()[:-2].strip()
                else:
                    self.say(n, name, f"Default not imported: {r['default']}")
            else:
                f["default"] = (
                    r["default"].split() if f["type"] == "select_multiple" else r["default"]
                )
        self._constraint(
            f,
            n,
            name,
            r.get("constraint", ""),
            next(iter(_texts(r, "constraint_message").values()), ""),
        )
        if "${" in label:
            self.say(
                n, name, "The question's text quotes another answer; Questbee shows it as written"
            )
        return f


def import_xlsform(content: bytes) -> dict:
    """{'schema': …, 'report': [{'row', 'question', 'message'}]}"""
    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as e:
        raise XLSFormError("This file can't be opened as an Excel workbook (.xlsx)") from e
    return _Importer(wb).run()


def _to_xls_expr(text: str) -> str:
    fields = expressions.fields_used(text)

    def sub(m):
        w = m[0]
        return w if w[0] in "'\"" or w not in fields else "${" + w + "}"

    return re.sub(r"'[^']*'|\"[^\"]*\"|[^\W\d]\w*", sub, text).replace("/", " div ")


def export_xlsform(name: str, form_id: str, version: int, schema: dict) -> bytes:
    langs = schema.get("languages") or []
    default = schema.get("default_language") or "Default"

    def names(kind):
        return [f"{kind}::{x}" for x in [default, *langs]] if langs else [kind]

    survey = [
        [
            "type",
            "name",
            *names("label"),
            *names("hint"),
            "required",
            "relevant",
            "constraint",
            "constraint_message",
            "calculation",
            "default",
            "appearance",
            "read_only",
        ]
    ]
    choices = [["list_name", "name", *names("label")]]

    def texts(f, kind, main):
        return [main, *(f.get("translations", {}).get(x, {}).get(kind, "") for x in langs)]

    def walk(fields):
        for f in fields:
            t = f.get("type")
            if t == "divider":
                continue
            limits = []
            if t == "number":
                limits = [
                    f". {op} {f[k]}"
                    for k, op in (("min", ">="), ("max", "<="))
                    if f.get(k) not in (None, "")
                ]
            elif f.get("pattern"):
                limits = [f"regex(., '{f['pattern']}')"]
            xt, appearance = (
                TO_XLS.get(t, "text"),
                {"textarea": "multiline", "signature": "signature"}.get(t, ""),
            )
            if t in ("group", "repeat"):
                xt = f"begin_{t}"
            elif t in ("select_one", "select_multiple", "select_one_other"):
                xt = (
                    f"{'select_multiple' if t == 'select_multiple' else 'select_one'} {f['id']}_options"
                    + (" or_other" if t == "select_one_other" else "")
                )
                for o in f.get("options", []):
                    tr = o.get("translations", {})
                    choices.append(
                        [
                            f"{f['id']}_options",
                            o["value"],
                            o.get("label", ""),
                            *(tr.get(x, "") for x in langs),
                        ]
                    )
            d = f.get("default")
            main = f.get("body") or f.get("label", "") if t == "note" else f.get("label", "")
            survey.append(
                [
                    xt,
                    f["id"],
                    *texts(f, "label", main),
                    *texts(f, "hint", f.get("hint", "")),
                    "yes" if f.get("required") else "",
                    _to_xls_expr(f["relevant"]) if f.get("relevant") else "",
                    " and ".join(limits),
                    f.get("pattern_message", ""),
                    _to_xls_expr(f["expression"]) if f.get("expression") else "",
                    {"today": "today()", "now": "now()"}.get(
                        d, " ".join(d) if isinstance(d, list) else d
                    )
                    if d
                    else ("now()" if t == "timestamp" else ""),
                    appearance,
                    "yes" if f.get("read_only") else "",
                ]
            )
            if t in ("group", "repeat"):
                walk(f.get("fields", []))
                survey.append([f"end_{t}"])

    walk(schema.get("fields", []))
    wb = Workbook()
    for title, rows in (
        ("survey", survey),
        ("choices", choices),
        (
            "settings",
            [
                ["form_title", "form_id", "version", *(["default_language"] if langs else [])],
                [
                    schema.get("title") or name,
                    re.sub(r"\W+", "_", name.lower()) or form_id,
                    str(version),
                    *([default] if langs else []),
                ],
            ],
        ),
    ):
        ws = wb.active if title == "survey" else wb.create_sheet()
        ws.title = title
        for row in rows:
            ws.append(row)
            for c in ws[ws.max_row]:
                if isinstance(c.value, str) and c.value.startswith("="):
                    c.data_type = "s"  # text, never a live formula
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
