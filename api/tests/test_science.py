"""The science core: rules, dataset layout, quality checks, XLSForm. No database needed."""

import csv
import io
import json
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from openpyxl import Workbook

from app.routers.forms import validate_for_publishing
from app.science import expressions, quality
from app.science.package import Dataset, safe_cell
from app.science.schema import check_answers, merge_versions
from app.science.templates import TEMPLATES
from app.science.xlsform import XLSFormError, export_xlsform, import_xlsform

CASES = json.loads((Path(__file__).parent / "expression_cases.json").read_text())
NOW = datetime(2026, 5, 4, 15, 30, tzinfo=timezone.utc)


@pytest.mark.parametrize("text,values,want", CASES["relevant"])
def test_relevant(text, values, want):
    assert expressions.is_relevant(text, values) is want


@pytest.mark.parametrize("text,values,want", CASES["calculated"])
def test_calculated(text, values, want):
    assert expressions.calculate(text, values) == want


@pytest.mark.parametrize("text", CASES["problems"])
def test_problem_is_explained(text):
    assert expressions.problem(text)


def F(id, type="text", **kw):  # noqa: A002
    return {"id": id, "type": type, "label": id.title(), **kw}


V1 = [
    F("site"),
    F("water", "group", fields=[F("ph", "number", min=0, max=14)]),
    F("old"),
    F("sp", "select_one_other", options=[{"value": "a", "label": "Ant"}]),
    F(
        "seen",
        "select_multiple",
        options=[{"value": "x", "label": "X"}, {"value": "y", "label": "Y"}],
    ),
]
V2 = [
    F("site"),
    F("ph", "number", min=0, max=14, unit="pH"),
    F("phone", "phone"),
    F("pos", "geopoint"),
    F("plants", "repeat", fields=[F("name"), F("cover", "number"), F("owner", personal=True)]),
    F(
        "kind",
        "select_one",
        options=[{"value": "1", "label": "One"}, {"value": "2", "label": "Two"}],
    ),
]


def rec(n, version, data, **kw):
    base = dict(
        id=f"{n:08d}-0000-0000-0000-000000000000",
        form_version_id=version,
        data_json=data,
        user_id="u",
        source="phone",
        collected_at=NOW + timedelta(hours=n),
        submitted_at=NOW + timedelta(hours=n),
        started_at=None,
        review_status="new",
    )
    return NS(**{**base, **kw})


def dataset(subs, share=False, edits=(), study=None):
    versions = [
        NS(id="v1", version_num=1, schema_json={"fields": V1}),
        NS(id="v2", version_num=2, schema_json={"fields": V2}),
    ]
    return Dataset(
        "Río survey",
        study or {},
        versions,
        subs,
        {"u": "ana@example.org"},
        [],
        list(edits),
        share=share,
    )


def table(text):
    return list(csv.DictReader(io.StringIO(text)))


SUBS = [
    rec(
        1,
        "v1",
        {
            "site": "A",
            "water": {"ph": "7.1"},
            "old": "kept",
            "sp": {"choice": "__other__", "other": "Puma"},
            "seen": ["y"],
        },
    ),
    rec(
        2,
        "v2",
        {
            "site": "=1+1",
            "ph": 6.5,
            "phone": "+593 99 123",
            "pos": {"latitude": -0.123456, "longitude": -78.987654, "accuracy": 5},
            "plants": [{"name": "Fern", "cover": "20", "owner": "Luz"}],
            "kind": "2",
        },
    ),
]


def test_every_version_and_group_reaches_the_dataset():
    a, b = table(dataset(SUBS).records_csv())
    assert (a["ph"], a["old"], a["sp"], a["sp_other"], a["seen__x"], a["seen__y"]) == (
        "7.1",
        "kept",
        "other",
        "Puma",
        "0",
        "1",
    )
    assert (b["ph"], b["seen__x"], b["site"], b["phone"], b["form_version"]) == (
        "6.5",
        "",
        "'=1+1",
        "+593 99 123",
        "2",
    )
    assert b["plants_count"] == "1"


def test_shared_package_holds_nothing_personal():
    edits = [
        NS(
            submission_id=SUBS[1].id,
            field_id="phone",
            old_value="+593 1",
            new_value="+593 99 123",
            reason="typo",
            created_at=NOW,
            user_email="ana@example.org",
        ),
        NS(
            submission_id=SUBS[1].id,
            field_id="pos",
            old_value={"latitude": -0.123456},
            new_value=None,
            reason="wrong",
            created_at=NOW,
            user_email="ana@example.org",
        ),
    ]
    z = zipfile.ZipFile(
        io.BytesIO(
            dataset(
                [*SUBS, rec(3, "v2", {"site": "SECRET"}, review_status="rejected")], True, edits
            ).zip()
        )
    )
    everything = "\n".join(z.read(n).decode() for n in z.namelist())
    for private in (
        "+593",
        "ana@example.org",
        "Luz",
        "0.123456",
        "78.987654",
        "SECRET",
        "15:30",
        "16:30",
        SUBS[1].id,
    ):
        assert private not in everything, private
    assert "-78.99" in z.read("data/records.csv").decode()
    assert "CHECK-BEFORE-PUBLISHING.md" in z.namelist()


def test_package_describes_every_column():
    d = dataset(SUBS)
    header = next(csv.reader(io.StringIO(d.records_csv())))
    pkg = d.datapackage()
    assert [f["name"] for f in pkg["resources"][0]["schema"]["fields"]] == header
    assert [
        r["column"] for r in table(d.codebook_csv()) if r["file"] == "data/records.csv"
    ] == header
    assert len(header) == len(set(header))
    compile(d.load_py(), "load.py", "exec")


def test_skip_logic_decides_what_is_required():
    fields = [
        F("a"),
        F("why", required=True, relevant="a = 'x'"),
        F("g", "group", fields=[F("n", "number", required=True, min=1)]),
    ]
    assert [p.field_id for p in check_answers(fields, {"a": "y", "g": {"n": 3}})] == []
    assert [p.code for p in check_answers(fields, {"a": "x", "g": {"n": 0}})] == [
        "required",
        "range",
    ]
    assert check_answers(fields, {"a": "y", "n": 3}) == []  # scripts post grouped answers flat


def test_quality_flags():
    fields = [F("n", "number"), F("a"), F("b"), F("c"), F("pos", "geopoint")]
    subs = [rec(i, "v", {"n": 10 + i % 3, "a": str(i), "b": "b", "c": "c"}) for i in range(1, 15)]
    subs += [
        rec(20, "v", {"n": 900, "a": "z"}),
        rec(21, "v", dict(subs[0].data_json)),
        rec(22, "v", {"pos": {"latitude": 1, "longitude": 1, "accuracy": 300}}),
        rec(23, "v", {}, collected_at=NOW + timedelta(days=9)),
    ]
    flags = quality.check_dataset(merge_versions([(1, fields)]), subs, {"v": fields})
    assert {k[:8].lstrip("0"): [f["code"] for f in v] for k, v in flags.items()} == {
        "20": ["outlier"],
        "21": ["duplicate"],
        "22": ["gps"],
        "23": ["clock"],
    }


def test_formula_cells():
    assert [safe_cell(v) for v in ("=A1", "@x", "+cmd|x", "-5.2", "+593 99", "ok")] == [
        "'=A1",
        "'@x",
        "'+cmd|x",
        "-5.2",
        "+593 99",
        "ok",
    ]


@pytest.mark.parametrize("key", TEMPLATES)
def test_templates_can_be_published(key):
    validate_for_publishing(TEMPLATES[key]["schema"])


def book(survey, choices=(), settings=()):
    wb = Workbook()
    wb.active.title = "survey"
    for name, rows in (("survey", survey), ("choices", choices), ("settings", settings)):
        ws = wb[name] if name in wb.sheetnames else wb.create_sheet(name)
        for r in rows:
            ws.append(r)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def test_xlsform_import():
    got = import_xlsform(
        book(
            [
                [
                    "type",
                    "name",
                    "label::English (en)",
                    "label::Español (es)",
                    "relevant",
                    "constraint",
                    "required",
                    "calculation",
                    "choice_filter",
                ],
                ["start", "start"],
                ["deviceid", "deviceid"],
                ["select_one yn", "agree", "Agree?", "¿Acepta?", "", "", "yes"],
                ["begin group", "main", "Main", "Principal", "${agree} = 'yes'"],
                ["integer", "age", "Age", "Edad", "", ". >= 0 and . <= 120"],
                ["decimal", "odd-name", "Odd", "Raro", "", ". > ${age}"],
                ["calculate", "months", "", "", "", "", "", "${age} * 12"],
                ["text", "x", "X", "X", "pulldata('a','b','c','d') = 1"],
                ["select_multiple yn", "many", "Many", "Muchos", "", "", "", "", "a=${age}"],
                ["end group"],
                ["rank yn", "r", "Rank", "Orden"],
            ],
            [
                ["list_name", "name", "label::English (en)", "label::Español (es)"],
                ["yn", "yes", "Yes", "Sí"],
                ["yn", "no", "No", "No"],
            ],
            [["form_title"], ["Survey"]],
        )
    )
    s, report = got["schema"], " | ".join(r["message"] for r in got["report"])
    ids = {f["id"]: f for f in s["fields"]}
    main = {f["id"]: f for f in ids["main"]["fields"]}
    assert s["title"] == "Survey" and s["languages"] == ["Español (es)"]
    assert ids["start"]["type"] == "timestamp" and ids["agree"]["required"]
    assert ids["agree"]["options"][0] == {
        "value": "yes",
        "label": "Yes",
        "translations": {"Español (es)": "Sí"},
    }
    assert ids["agree"]["translations"]["Español (es)"]["label"] == "¿Acepta?"
    assert ids["main"]["relevant"] == "agree = 'yes'" and (
        main["age"]["min"],
        main["age"]["max"],
    ) == (0, 120)
    assert (
        main["months"]["expression"] == "age * 12"
        and "odd_name" in main
        and "relevant" not in main["x"]
    )
    for told in ("deviceid", "odd_name", "Limit not imported", "pulldata", "filtering", "Ranking"):
        assert told in report, told
    validate_for_publishing(s)


@pytest.mark.parametrize("key", TEMPLATES)
def test_xlsform_round_trip(key):
    schema = TEMPLATES[key]["schema"]
    back = import_xlsform(export_xlsform("x", "x", 1, schema))["schema"]

    def rule(f, key):  # compared by meaning: '/' comes back as 'div'
        return expressions.parse(f[key]) if f.get(key) else None

    def shape(fields):
        return [
            (
                f["id"],
                rule(f, "relevant"),
                f.get("min"),
                f.get("max"),
                rule(f, "expression"),
                bool(f.get("required")),
                [o["value"] for o in f.get("options", [])],
                shape(f.get("fields", [])),
            )
            for f in fields
            if f["type"] != "divider"
        ]

    assert shape(back["fields"]) == shape(schema["fields"])


def test_xlsform_errors_are_plain():
    with pytest.raises(XLSFormError, match="can't be opened"):
        import_xlsform(b"nope")
    with pytest.raises(XLSFormError, match="never closed"):
        import_xlsform(book([["type", "name", "label"], ["begin repeat", "r", "R"]]))


def test_answers_never_land_on_top_of_another_column():
    fields = [
        F("source", "select_one", options=[{"value": "tap", "label": "Tap"}]),
        F("site", "geopoint"),
        F("site_lat", "number"),
        F("records", "repeat", fields=[F("entry"), F("entry_2")]),
    ]
    d = Dataset(
        "x",
        {},
        [NS(id="v", version_num=1, schema_json={"fields": fields})],
        [
            rec(
                1,
                "v",
                {
                    "source": "tap",
                    "site": {"latitude": 1, "longitude": 2},
                    "site_lat": 9,
                    "records": [{"entry": "a", "entry_2": "b"}],
                },
            )
        ],
        {},
        [],
        [],
    )
    row = table(d.records_csv())[0]
    assert (row["source"], row["source_2"], row["site_lat"], row["site_lat_2"]) == (
        "phone",
        "tap",
        "1.0",
        "9",
    )
    assert len({c["name"] for c in d.main_cols}) == len(d.main_cols)
    assert 'factor(records[["source_2"]]' in d.load_r()
    assert any(
        r["column"] == "source_2" and "question id: source" in r["note"]
        for r in table(d.codebook_csv())
    )
    repeat = d.repeats()[0]
    assert table(repeat[2]) == [
        {"record_id": rec(1, "v", {}).id, "entry": "1", "entry_2": "a", "entry_2_2": "b"}
    ]
    assert {r["path"] for r in d.datapackage()["resources"]} == {
        "data/records.csv",
        "data/records_entries.csv",
    }
