"""
The research package: one ZIP a colleague, a journal or a repository can use.

  data/records.csv        one row per record, one column per question id
  data/<repeat>.csv       one row per repeated entry, linked by record_id
  codebook.csv            what every column means: question, unit, codes, limits
  datapackage.json        the same, machine-readable (Data Package v2)
  corrections.csv         every change made after collection, with who and why
  analysis/load.R, .py    read the data with types and labels already set
  CITATION.cff, README.md

With `share=True` the package is prepared for people outside the team: personal
questions are left out, positions are rounded, times become dates, and rejected
records stay home.
"""

import csv
import io
import json
import re
import zipfile
from datetime import datetime, timezone

from app.science.expressions import to_number, to_text
from app.science.schema import (
    CHOICE,
    LOCATION,
    MEDIA,
    Question,
    answers,
    is_blank,
    merge_versions,
    split_other,
)

_FORMULA = re.compile(r"^[=@\t\r]|^[+-](?![\d\s().,-]*$)")
LICENCES = {
    "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC-BY-NC-4.0": "https://creativecommons.org/licenses/by-nc/4.0/",
    "ODbL-1.0": "https://opendatacommons.org/licenses/odbl/1-0/",
}


def safe_cell(v):
    """Text a spreadsheet would run as a formula gets a leading apostrophe."""
    return "'" + v if isinstance(v, str) and _FORMULA.match(v) else v


def _csv(header: list[str], rows: list[dict]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=header, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({k: safe_cell(v) for k, v in r.items()})
    return buf.getvalue()


def _coarse(v, places: int | None):
    n = to_number(v)
    return "" if n is None else (round(n, places) if places is not None else n)


def columns(q: Question, share: bool, places: int | None) -> list[dict]:
    """The dataset columns one question produces: name, Data Package type, description."""
    base = {"question": q.id, "label": q.label, "unit": q.spec.get("unit") or ""}

    def col(suffix, typ, what=""):
        return {
            **base,
            "key": q.id + suffix,
            "name": q.id + suffix,
            "type": typ,
            "description": q.label + (f" ({what})" if what else ""),
        }

    t = q.type
    if t == "geopoint":
        note = f"rounded to {places} decimals" if places is not None else "WGS 84"
        cols = [
            col("_lat", "number", f"latitude, {note}"),
            col("_lon", "number", f"longitude, {note}"),
        ]
        return (
            cols
            if share
            else [
                *cols,
                col("_accuracy_m", "number", "GPS accuracy in metres"),
                col("_altitude_m", "number", "altitude in metres"),
            ]
        )
    if t in ("geotrace", "route"):
        if share:  # a line shows where someone went; it can't be made vague by rounding
            return []
        cols = [col("_wkt", "string", "line, WKT, WGS 84")]
        return (
            cols
            if t == "geotrace"
            else [
                *cols,
                col("_distance_m", "number", "distance in metres"),
                col("_duration_s", "number", "duration in seconds"),
            ]
        )
    if t == "select_one_other":
        cols = [col("", "string")]
        return cols if share else [*cols, col("_other", "string", "text given for 'other'")]
    if t == "select_multiple":
        return [
            col("__" + str(o.get("value")), "integer", f"{o.get('label')}: 1 = selected, 0 = not")
            for o in q.spec.get("options", [])
        ]
    if t == "repeat":
        return [col("_count", "integer", "number of entries")]
    if t in MEDIA:
        return [col("_files", "string", "file names in media/")]
    return [col("", {"number": "number", "calculated": "any", "date": "date"}.get(t, "string"))]


def lay_out(
    head: list[dict], questions: list[Question], share: bool, places: int | None
) -> tuple[list[dict], dict]:
    """All columns of a table, and for each question which cell goes in which column.

    A question may be called like a built-in column (`source`) or like a part of another one
    (`site_lat`). The later one gets a number, so no answer ever lands on top of another.
    """
    cols, names, taken = list(head), {}, {c["name"].lower() for c in head}
    for q in questions:
        names[q.id] = {}
        for c in columns(q, share, places):
            name, n = c["key"], 2
            while name.lower() in taken:
                name, n = f"{c['key']}_{n}", n + 1
            taken.add(name.lower())
            names[q.id][c["key"]] = name
            cols.append({**c, "name": name})
    return cols, names


def _place(names: dict, values: dict) -> dict:
    return {names[k]: v for k, v in values.items() if k in names}


def _table(r: Question) -> str:
    """File name of a repeating section. `records` is the main table's."""
    return "records_entries" if r.id.lower() == "records" else r.id


def cells(q: Question, v, share: bool, places: int | None, files: list) -> dict:
    t, i = q.type, q.id
    if t == "geopoint":
        v = v if isinstance(v, dict) else {}
        return {
            f"{i}_lat": _coarse(v.get("latitude"), places),
            f"{i}_lon": _coarse(v.get("longitude"), places),
            f"{i}_accuracy_m": _coarse(v.get("accuracy"), None),
            f"{i}_altitude_m": _coarse(v.get("altitude"), None),
        }
    if t in ("geotrace", "route"):
        d = v if isinstance(v, dict) else {}
        return {
            f"{i}_wkt": wkt(d.get("points") if t == "route" else v),
            f"{i}_distance_m": d.get("distance_meters", ""),
            f"{i}_duration_s": d.get("duration_seconds", ""),
        }
    if t == "select_one_other":
        choice, other = split_other(v)
        return {i: choice, f"{i}_other": other}
    if t == "select_multiple":
        if is_blank(v):
            return {}
        chosen = {str(x) for x in (v if isinstance(v, list) else [v])}
        return {
            f"{i}__{o.get('value')}": int(str(o.get("value")) in chosen)
            for o in q.spec.get("options", [])
        }
    if t == "repeat":
        return {f"{i}_count": len(v) if isinstance(v, list) else ""}
    if t in MEDIA:
        return {f"{i}_files": "|".join(files)}
    if isinstance(v, (dict, list)):
        return {i: json.dumps(v, ensure_ascii=False)}
    return {i: to_text(v)}


def wkt(points) -> str:
    pts = [p for p in points or [] if isinstance(p, dict) and p.get("latitude") is not None]
    pairs = ", ".join(f"{p['longitude']} {p['latitude']}" for p in pts)
    return f"LINESTRING ({pairs})" if len(pts) > 1 else ""


def media_name(mf) -> str:
    return f"{mf.submission_id[:8]}_{mf.field_name}_{mf.id[:8]}." + (
        mf.storage_path.rsplit(".", 1)[-1][:5] if "." in mf.storage_path else "bin"
    )


class Dataset:
    """A form's records laid out as tables."""

    def __init__(
        self,
        form_name: str,
        study: dict,
        versions: list,
        subs: list,
        emails: dict,
        media: list,
        edits: list,
        share: bool = False,
        places: int = 2,
    ):
        self.form_name, self.study, self.share = form_name, study or {}, share
        self.places = places if share else None
        self.version_num = {v.id: v.version_num for v in versions}
        self.fields_of = {v.id: (v.schema_json or {}).get("fields", []) for v in versions}
        self.all_questions = merge_versions(
            [(v.version_num, self.fields_of[v.id]) for v in versions]
        )
        self.withheld = [
            q
            for q in self.all_questions
            if share and (q.personal or q.type in ("geotrace", "route"))
        ]
        hidden = {q.id for q in self.withheld}
        self.questions = [q for q in self.all_questions if q.id not in hidden]
        self.subs = [s for s in subs if not (share and s.review_status == "rejected")]
        self.left_out = len(subs) - len(self.subs)
        self.ids = {s.id: f"R{n:05d}" if share else s.id for n, s in enumerate(self.subs, 1)}
        self.media = [] if share else media
        self.files: dict = {}
        for mf in self.media:
            self.files.setdefault((mf.submission_id, mf.field_name), []).append(media_name(mf))
        self.emails, self.edits = emails, edits
        self.meta = [
            {"name": "record_id", "type": "string", "description": "Identifies one record"},
            {
                "name": "collected_at",
                "type": "date" if share else "datetime",
                "description": "Day the record was filled in (UTC)"
                if share
                else "When the record was filled in (UTC)",
            },
            {
                "name": "form_version",
                "type": "integer",
                "description": "Version of the form that was used",
            },
            {
                "name": "review_status",
                "type": "string",
                "description": "new, approved, flagged or rejected",
            },
        ]
        if not share:
            self.meta += [
                {
                    "name": "submitted_at",
                    "type": "datetime",
                    "description": "When it reached the server (UTC)",
                },
                {"name": "submitted_by", "type": "string", "description": "Account that sent it"},
                {"name": "source", "type": "string", "description": "phone, web, public or api"},
            ]
        self.main_cols, self.names = lay_out(self.meta, self.questions, share, self.places)

    def _meta(self, s) -> dict:
        def utc(d):
            return d.astimezone(timezone.utc) if d else None

        c, sub = utc(s.collected_at or s.submitted_at), utc(s.submitted_at)
        return {
            "record_id": self.ids[s.id],
            "form_version": self.version_num.get(s.form_version_id, ""),
            "collected_at": c.strftime("%Y-%m-%d" if self.share else "%Y-%m-%dT%H:%M:%SZ")
            if c
            else "",
            "submitted_at": sub.strftime("%Y-%m-%dT%H:%M:%SZ") if sub else "",
            "submitted_by": self.emails.get(s.user_id or "", ""),
            "source": s.source or "",
            "review_status": s.review_status,
        }

    def rows(self) -> list[dict]:
        out = []
        for s in self.subs:
            vals = answers(self.fields_of.get(s.form_version_id, []), s.data_json)
            row = self._meta(s)
            for q in self.questions:
                row.update(
                    _place(
                        self.names[q.id],
                        cells(
                            q,
                            vals.get(q.id),
                            self.share,
                            self.places,
                            self.files.get((s.id, q.id), []),
                        ),
                    )
                )
            out.append(row)
        return out

    def records_csv(self) -> str:
        return _csv([c["name"] for c in self.main_cols], self.rows())

    def repeats(self) -> list[tuple[Question, list[dict], str]]:
        """(repeat question, its columns, csv) for each repeating section."""
        out = []
        for r in self.questions:
            if r.type != "repeat":
                continue
            inner = [
                q
                for q in merge_versions([(1, r.spec.get("fields", []))])
                if not (self.share and (q.personal or q.type in ("geotrace", "route")))
            ]
            cols, names = lay_out(
                [
                    self.meta[0],
                    {
                        "name": "entry",
                        "type": "integer",
                        "description": "Position within the record, from 1",
                    },
                ],
                inner,
                self.share,
                self.places,
            )
            rows = []
            for s in self.subs:
                entries = answers(self.fields_of.get(s.form_version_id, []), s.data_json).get(r.id)
                for n, e in enumerate(entries if isinstance(entries, list) else [], 1):
                    if not isinstance(e, dict):
                        continue
                    vals = answers(r.spec.get("fields", []), e)
                    row = {"record_id": self.ids[s.id], "entry": n}
                    for q in inner:
                        row.update(
                            _place(
                                names[q.id],
                                cells(
                                    q,
                                    vals.get(q.id),
                                    self.share,
                                    self.places,
                                    self._entry_files(s, q, vals.get(q.id)),
                                ),
                            )
                        )
                    rows.append(row)
            out.append((r, cols, _csv([c["name"] for c in cols], rows)))
        return out

    def _entry_files(self, s, q: Question, v) -> list[str]:
        """Files of one repeated entry, matched by the name the device gave them."""
        if q.type not in MEDIA or is_blank(v):
            return []
        names = [
            re.sub(r"[^\w.-]", "_", str(x).rsplit("/", 1)[-1])[-100:]
            for x in (v if isinstance(v, list) else [v])
        ]
        return [
            media_name(m)
            for m in self.media
            if m.submission_id == s.id
            and m.field_name == q.id
            and any(m.storage_path.endswith(n) for n in names)
        ]

    # ── describing the data ────────────────────────────────────────────────

    def _spec(self, col: dict, inside: Question | None = None) -> dict:
        qs = merge_versions([(1, inside.spec.get("fields", []))]) if inside else self.questions
        return next(
            (
                q.spec | {"_versions": q.versions, "_retired": q.retired, "_type": q.type}
                for q in qs
                if q.id == col.get("question")
            ),
            {},
        )

    def codebook_csv(self) -> str:
        head = [
            "file",
            "column",
            "type",
            "question",
            "unit",
            "values",
            "minimum",
            "maximum",
            "asked_when",
            "required",
            "form_versions",
            "note",
        ]
        rows = []
        for file, cols, inside in [
            ("data/records.csv", self.main_cols, None),
            *((f"data/{_table(r)}.csv", c, r) for r, c, _ in self.repeats()),
        ]:
            for c in cols:
                s = self._spec(c, inside)
                opts = (
                    s.get("options", [])
                    if s.get("_type") in ("select_one", "select_one_other")
                    else []
                )
                rows.append(
                    {
                        "file": file,
                        "column": c["name"],
                        "type": c["type"],
                        "question": c["description"],
                        "unit": c.get("unit", ""),
                        "values": "; ".join(f"{o.get('value')} = {o.get('label')}" for o in opts),
                        "minimum": s.get("min", ""),
                        "maximum": s.get("max", ""),
                        "asked_when": s.get("relevant") or "",
                        "required": "yes" if s.get("required") else "",
                        "form_versions": ", ".join(map(str, s.get("_versions", [])))
                        if not inside
                        else "",
                        "note": "; ".join(
                            x
                            for x in (
                                f"question id: {c['question']}"
                                if c.get("key", c["name"]) != c["name"]
                                else "",
                                f"calculated as {s['expression']}" if s.get("expression") else "",
                                "no longer asked" if s.get("_retired") else "",
                                s.get("hint") or "",
                            )
                            if x
                        ),
                    }
                )
        return _csv(head, rows)

    def _resource(
        self, name: str, path: str, cols: list[dict], inside: Question | None = None
    ) -> dict:
        fields = []
        for c in cols:
            s = self._spec(c, inside)
            f: dict = {"name": c["name"], "type": c["type"], "description": c["description"]}
            if c.get("unit"):
                f["unit"] = c["unit"]
            if s.get("_type") in ("select_one", "select_one_other") and c["key"] == c["question"]:
                f["categories"] = [
                    {"value": str(o["value"]), "label": o.get("label") or str(o["value"])}
                    for o in s.get("options", [])
                ]
                if s["_type"] == "select_one_other":
                    f["categories"].append({"value": "other", "label": "Other"})
            fields.append(f)
        schema: dict = {
            "$schema": "https://datapackage.org/profiles/2.0/tableschema.json",
            "fields": fields,
            "missingValues": [""],
        }
        if inside:
            schema["foreignKeys"] = [
                {
                    "fields": ["record_id"],
                    "reference": {"resource": "records", "fields": ["record_id"]},
                }
            ]
        else:
            schema["primaryKey"] = ["record_id"]
        return {
            "name": name,
            "path": path,
            "type": "table",
            "format": "csv",
            "mediatype": "text/csv",
            "encoding": "utf-8",
            "schema": schema,
        }

    def datapackage(self) -> dict:
        st = self.study
        out: dict = {
            "$schema": "https://datapackage.org/profiles/2.0/datapackage.json",
            "name": slug(self.form_name),
            "title": st.get("title") or self.form_name,
            "description": st.get("summary") or "",
            "created": _now().strftime("%Y-%m-%dT%H:%M:%SZ"),
            "resources": [
                self._resource("records", "data/records.csv", self.main_cols),
                *(
                    self._resource(slug(_table(r)), f"data/{_table(r)}.csv", c, r)
                    for r, c, _ in self.repeats()
                ),
            ],
        }
        if st.get("licence") in LICENCES:
            out["licenses"] = [{"name": st["licence"], "path": LICENCES[st["licence"]]}]
        people = [
            {
                "title": a["name"],
                **({"organization": a["affiliation"]} if a.get("affiliation") else {}),
                **({"path": f"https://orcid.org/{a['orcid']}"} if a.get("orcid") else {}),
                "roles": ["author"],
            }
            for a in st.get("authors", [])
            if a.get("name")
        ]
        if people:
            out["contributors"] = people
        if st.get("keywords"):
            out["keywords"] = st["keywords"]
        return out

    def citation(self) -> str:
        st = self.study

        def q(s):
            return json.dumps(str(s), ensure_ascii=False)

        lines = [
            "cff-version: 1.2.0",
            'message: "If you use this dataset, please cite it as below."',
            "type: dataset",
            f"title: {q(st.get('title') or self.form_name)}",
            "authors:",
        ]
        for a in [a for a in st.get("authors", []) if a.get("name")] or [
            {"name": "Unnamed author (fill this in)"}
        ]:
            lines.append(f"  - name: {q(a['name'])}")
            if a.get("affiliation"):
                lines.append(f"    affiliation: {q(a['affiliation'])}")
            if a.get("orcid"):
                lines.append(f"    orcid: {q('https://orcid.org/' + a['orcid'])}")
        lines.append(f"date-released: {_now():%Y-%m-%d}")
        if st.get("doi"):
            lines.append(f"doi: {q(st['doi'])}")
        if st.get("licence"):
            lines.append(f"license: {st['licence']}")
        if st.get("keywords"):
            lines += ["keywords:", *(f"  - {q(k)}" for k in st["keywords"])]
        return "\n".join(lines) + "\n"

    def corrections_csv(self) -> str:
        shown = {
            q.id
            for q in self.questions
            if not (self.share and (q.type in LOCATION or q.type == "repeat"))
        }
        head = ["record_id", "question_id", "old_value", "new_value", "reason", "corrected_at"]
        if not self.share:
            head.append("corrected_by")
        return _csv(
            head,
            [
                {
                    "record_id": self.ids[e.submission_id],
                    "question_id": e.field_id,
                    "reason": e.reason,
                    "old_value": _plain(e.old_value),
                    "new_value": _plain(e.new_value),
                    "corrected_at": e.created_at.strftime("%Y-%m-%d"),
                    "corrected_by": e.user_email or "",
                }
                for e in self.edits
                if e.submission_id in self.ids and e.field_id in shown
            ],
        )

    def geojson(self) -> str:
        feats = []
        for s in self.subs:
            vals = answers(self.fields_of.get(s.form_version_id, []), s.data_json)
            for q in self.questions:
                geom = geometry(q.type, vals.get(q.id), self.places)
                if geom:
                    feats.append(
                        {
                            "type": "Feature",
                            "geometry": geom,
                            "properties": {
                                "record_id": self.ids[s.id],
                                "question": q.id,
                                "label": q.label,
                                "collected_at": self._meta(s)["collected_at"],
                            },
                        }
                    )
        return json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False)

    def load_r(self) -> str:
        out = [
            f"# Loads {self.form_name}. Run it from the package folder (the one with README.md).",
            "# Only base R is needed.",
            "",
        ]
        for name, path, cols, inside in self._tables():
            out.append(
                f'{name} <- read.csv("{path}", colClasses = "character", na.strings = "", encoding = "UTF-8", check.names = FALSE)'
            )
            for c in cols:
                col, s = f"{name}[[{_r(c['name'])}]]", self._spec(c, inside)
                if c["type"] in ("number", "integer") or (
                    c["type"] == "any" and self._numeric(c["name"])
                ):
                    out.append(f"{col} <- as.numeric({col})")
                elif c["type"] == "date":
                    out.append(f"{col} <- as.Date({col})")
                elif c["type"] == "datetime":
                    out.append(
                        f'{col} <- as.POSIXct({col}, format = "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")'
                    )
                elif (
                    s.get("_type") in ("select_one", "select_one_other")
                    and c["key"] == c["question"]
                ):
                    opts = _options(s)
                    out.append(
                        f"{col} <- factor({col}, levels = c({', '.join(_r(v) for v, _ in opts)}), "
                        f"labels = c({', '.join(_r(lab) for lab in _unique([x for _, x in opts]))}))"
                    )
                if c.get("question"):
                    out.append(f'attr({col}, "label") <- {_r(c["description"])}')
            out.append("")
        return "\n".join(out + ["str(records)", ""])

    def load_py(self) -> str:
        out = [
            f'"""Loads {self.form_name}. Run it from the package folder. Needs pandas."""'.replace(
                "\\", ""
            ),
            "import pandas as pd",
            "",
        ]
        for name, path, cols, inside in self._tables():
            out.append(
                f'{name} = pd.read_csv("{path}", dtype=str, keep_default_na=False, na_values=[""])'
            )
            for c in cols:
                col, s = f"{name}[{c['name']!r}]", self._spec(c, inside)
                if c["type"] in ("number", "integer") or (
                    c["type"] == "any" and self._numeric(c["name"])
                ):
                    out.append(f"{col} = pd.to_numeric({col})")
                elif c["type"] in ("date", "datetime"):
                    out.append(f"{col} = pd.to_datetime({col})")
                elif (
                    s.get("_type") in ("select_one", "select_one_other")
                    and c["key"] == c["question"]
                ):
                    opts = _options(s)
                    labels = _unique([x for _, x in opts])
                    out.append(
                        f"{col} = pd.Categorical({col}.map({dict(zip([v for v, _ in opts], labels))!r}), "
                        f"categories={labels!r})"
                    )
            out.append("")
        return "\n".join(out + ['if __name__ == "__main__":', "    records.info()", ""])

    def _tables(self):
        reps = self.repeats()
        return [
            ("records", "data/records.csv", self.main_cols, None),
            *((_name(_table(r)), f"data/{_table(r)}.csv", c, r) for r, c, _ in reps),
        ]

    def _numeric(self, col: str) -> bool:
        vals = [r.get(col) for r in self.rows()]
        known = [v for v in vals if v not in ("", None)]
        return bool(known) and all(to_number(v) is not None for v in known)

    def readme(self) -> str:
        st, o = self.study, []
        o += [f"# {st.get('title') or self.form_name}", ""]
        if st.get("summary"):
            o += [st["summary"], ""]
        facts = [
            ("Records", str(len(self.subs))),
            ("Exported", f"{_now():%Y-%m-%d}"),
            ("Form", self.form_name),
            ("Authors", ", ".join(a["name"] for a in st.get("authors", []) if a.get("name"))),
            ("Ethics approval", st.get("ethics")),
            ("Funding", st.get("funding")),
            ("DOI", st.get("doi")),
            ("Licence", st.get("licence")),
            ("Contact", st.get("contact")),
        ]
        o += [f"- **{k}:** {v}" for k, v in facts if v]
        if st.get("methods"):
            o += ["", "## How the data was collected", "", st["methods"]]
        o += [
            "",
            "## Files",
            "",
            "- `data/records.csv`: one row per record; column names are question ids",
            *(
                f"- `data/{_table(r)}.csv`: {r.label}, one row per entry, linked by `record_id`"
                for r in self.questions
                if r.type == "repeat"
            ),
            "- `codebook.csv`: what every column means, with units, codes and limits",
            "- `datapackage.json`: the same description for software (Data Package v2)",
            "- `corrections.csv`: every value changed after collection, with the reason",
            "- `analysis/load.R`, `analysis/load.py`: load the tables with types and labels set",
            "- `CITATION.cff`: how to cite this dataset",
        ]
        if any(q.type in LOCATION for q in self.questions):
            o.append("- `data/locations.geojson`: positions for a map (WGS 84)")
        if self.media:
            o.append("- `media/`: photos and files, named in the `_files` columns")
        o += [
            "",
            "## Reading the values",
            "",
            "- An empty cell means the question wasn't answered or wasn't asked. It never means zero.",
            "- Questions with several choices have one column per option: 1 selected, 0 not, empty if unanswered.",
            "- Text that a spreadsheet would run as a formula starts with an apostrophe (').",
        ]
        status = {
            k: sum(s.review_status == k for s in self.subs)
            for k in ("approved", "new", "flagged", "rejected")
        }
        o += ["", "## Review", "", *(f"- {n} {k}" for k, n in status.items() if n)]
        if self.share:
            o += [
                "",
                "## What was changed for sharing",
                "",
                f"- Positions are rounded to {self.places} decimals (about {111 / 10 ** (self.places or 0):.2g} km north to south).",
                "- Times are reduced to days, and accounts and device details are left out.",
                f"- {self.left_out} rejected record(s) left out.",
            ]
            if self.withheld:
                o.append(
                    "- Questions left out: " + ", ".join(f"`{q.id}`" for q in self.withheld) + "."
                )
        return "\n".join(o) + "\n"

    def checklist(self) -> str:
        """What a person still has to judge before publishing. Goes to the author, inside the ZIP."""
        texts = [q for q in self.questions if q.type in ("text", "textarea", "barcode")]
        texts += [
            q
            for r in self.questions
            if r.type == "repeat"
            for q in merge_versions([(1, r.spec.get("fields", []))])
            if q.type in ("text", "textarea") and not q.personal
        ]
        o = [
            "# Before you publish this",
            "",
            "Questbee removed what it knows is personal. It can't read meaning, so please check:",
            "",
        ]
        if texts:
            o += [
                "- [ ] These free-text answers may name people or places: "
                + ", ".join(f"`{q.id}`" for q in texts)
            ]
        if any(q.type == "geopoint" for q in self.questions):
            o += [
                "- [ ] Rounded positions are vague enough. In thinly populated areas, or for threatened species, "
                "even a 1 km square can give away a home or a nest."
            ]
        o += [
            "- [ ] No combination of answers (age + job + village) points to one person",
            "- [ ] The corrections and their reasons in `corrections.csv` don't mention anyone",
            "- [ ] Sharing fits the consent people gave and your ethics approval",
            "- [ ] Authors, licence and title in `CITATION.cff` are right",
            "",
            "Then delete this file and upload the ZIP to a repository such as Zenodo, OSF or Dryad to get a DOI.",
        ]
        return "\n".join(o) + "\n"

    def zip(self, read_media=None) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("README.md", self.readme())
            z.writestr("data/records.csv", self.records_csv())
            for r, _, text in self.repeats():
                z.writestr(f"data/{_table(r)}.csv", text)
            if any(q.type in LOCATION for q in self.questions):
                z.writestr("data/locations.geojson", self.geojson())
            z.writestr("codebook.csv", self.codebook_csv())
            z.writestr(
                "datapackage.json", json.dumps(self.datapackage(), indent=2, ensure_ascii=False)
            )
            z.writestr("corrections.csv", self.corrections_csv())
            z.writestr("CITATION.cff", self.citation())
            z.writestr("analysis/load.R", self.load_r())
            z.writestr("analysis/load.py", self.load_py())
            if self.share:
                z.writestr("CHECK-BEFORE-PUBLISHING.md", self.checklist())
            for mf in self.media if read_media else []:
                content = read_media(mf)
                if content is not None:
                    z.writestr(f"media/{media_name(mf)}", content)
        return buf.getvalue()


def geometry(t: str, v, places: int | None = None) -> dict | None:
    if t == "geopoint" and isinstance(v, dict):
        lat, lon = to_number(v.get("latitude")), to_number(v.get("longitude"))
        if lat is None or lon is None:
            return None
        return {"type": "Point", "coordinates": [_coarse(lon, places), _coarse(lat, places)]}
    pts = (
        v.get("points") if t == "route" and isinstance(v, dict) else v if t == "geotrace" else None
    )
    line = [
        [p["longitude"], p["latitude"]]
        for p in pts or []
        if isinstance(p, dict) and p.get("latitude") is not None and p.get("longitude") is not None
    ]
    return {"type": "LineString", "coordinates": line} if len(line) > 1 else None


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60] or "dataset"


def _now():
    return datetime.now(timezone.utc)


def _name(s: str) -> str:
    n = re.sub(r"\W", "_", s, flags=re.ASCII)
    return f"{n}_entries" if n == "records" or not n[:1].isalpha() else n


def _r(s) -> str:
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ") + '"'


def _options(spec: dict) -> list[tuple[str, str]]:
    opts = [(str(o["value"]), str(o.get("label") or o["value"])) for o in spec.get("options", [])]
    return opts + ([("other", "Other")] if spec["_type"] == "select_one_other" else [])


def _unique(labels: list[str]) -> list[str]:
    out: list[str] = []
    for x in labels:
        out.append(x if x not in out else f"{x} ({len(out) + 1})")
    return out


def _plain(v) -> str:
    return json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else to_text(v)


__all__ = ["CHOICE", "Dataset", "geometry", "safe_cell", "slug"]
