"""
Automatic checks that point a person at records worth a second look.

A flag is a question, not a verdict: nothing here changes or hides data.
"""

import json
import statistics
from collections import defaultdict
from datetime import timedelta

from app.science.expressions import to_number
from app.science.schema import MEDIA, Question, answers, check_answers, is_blank

MIN_FOR_OUTLIERS = 10
POOR_GPS_M = 50


def flag(code: str, message: str, field_id: str | None = None) -> dict:
    return {"code": code, "message": message, "field_id": field_id}


def fences(values: list[float]) -> tuple[float, float] | None:
    """Tukey's outer fences (3 × IQR): only values far from everything else fall outside."""
    if len(values) < MIN_FOR_OUTLIERS:
        return None
    q1, _, q3 = statistics.quantiles(values, n=4, method="inclusive")
    iqr = q3 - q1
    return (q1 - 3 * iqr, q3 + 3 * iqr) if iqr > 0 else None


def check_dataset(
    questions: list[Question], subs: list, fields_of: dict, media: dict | None = None
) -> dict:
    """{submission id: [flags]} for records that have any.

    `fields_of` maps form_version_id to that version's fields; `media` is
    {(submission id, field id): files} or None to skip the upload check.
    """
    out: dict[str, list[dict]] = defaultdict(list)
    rows = {s.id: answers(fields_of.get(s.form_version_id, []), s.data_json) for s in subs}
    counted = [s for s in subs if getattr(s, "review_status", "new") != "rejected"]

    for s in subs:
        for p in check_answers(fields_of.get(s.form_version_id, []), s.data_json):
            out[s.id].append(flag(p.code, p.message, p.field_id))
        if (
            s.collected_at
            and s.submitted_at
            and s.collected_at > s.submitted_at + timedelta(days=1)
        ):
            out[s.id].append(
                flag("clock", "Collected in the future: check the date on that device")
            )

    for q in questions:
        if q.type in ("number", "calculated"):
            nums = {s.id: to_number(rows[s.id].get(q.id)) for s in counted}
            limits = fences([n for n in nums.values() if n is not None])
            if limits:
                for sid, n in nums.items():
                    if n is not None and not limits[0] <= n <= limits[1]:
                        out[sid].append(
                            flag("outlier", f"{q.label}: {n:g} is far from the other answers", q.id)
                        )
        elif q.type == "geopoint":
            for s in subs:
                v = rows[s.id].get(q.id)
                if not isinstance(v, dict):
                    continue
                lat, lon, acc = (to_number(v.get(k)) for k in ("latitude", "longitude", "accuracy"))
                if lat == 0 and lon == 0:
                    out[s.id].append(
                        flag("gps", f"{q.label}: the position is 0, 0 (no real fix)", q.id)
                    )
                elif acc is not None and acc > POOR_GPS_M:
                    out[s.id].append(
                        flag("gps", f"{q.label}: GPS was only accurate to {acc:.0f} m", q.id)
                    )
        elif q.type in MEDIA and media is not None:
            for s in subs:
                if not is_blank(rows[s.id].get(q.id)) and not media.get((s.id, q.id)):
                    out[s.id].append(
                        flag(
                            "media", f"{q.label}: the file hasn't arrived from the device yet", q.id
                        )
                    )

    _duplicates(questions, counted, rows, out)
    _too_fast(counted, out)
    return dict(out)


def _duplicates(questions, subs, rows, out) -> None:
    keep = [q.id for q in questions if q.type not in MEDIA and q.type != "timestamp"]
    seen: dict[str, list[str]] = defaultdict(list)
    for s in subs:
        filled = {k: rows[s.id].get(k) for k in keep if not is_blank(rows[s.id].get(k))}
        # Two short tick-box records are often honestly identical, so ask for some substance.
        if len(filled) >= 4:
            seen[json.dumps(filled, sort_keys=True, default=str)].append(s.id)
    for ids in seen.values():
        for sid in ids[1:]:
            out[sid].append(flag("duplicate", f"Every answer is identical to record {ids[0][:8]}"))


def _too_fast(subs, out) -> None:
    took = {
        s.id: (s.collected_at - s.started_at).total_seconds()
        for s in subs
        if getattr(s, "started_at", None) and s.collected_at and s.collected_at > s.started_at
    }
    if len(took) < MIN_FOR_OUTLIERS:
        return
    usual = statistics.median(took.values())
    for sid, sec in took.items():
        if usual >= 60 and sec < usual / 4:
            out[sid].append(
                flag("fast", f"Filled in {sec:.0f} s; most take about {usual / 60:.0f} min")
            )


def summarise(questions: list[Question], subs: list, fields_of: dict) -> list[dict]:
    """What each question's answers look like, ready to draw."""
    rows = [answers(fields_of.get(s.form_version_id, []), s.data_json) for s in subs]
    return [_summary(q, [r.get(q.id) for r in rows]) for q in questions]


def _summary(q: Question, values: list) -> dict:
    known = [v for v in values if not is_blank(v)]
    out = {
        "id": q.id,
        "label": q.label,
        "type": q.type,
        "group": q.group,
        "unit": q.spec.get("unit"),
        "retired": q.retired,
        "personal": q.personal,
        "answered": len(known),
        "total": len(values),
    }
    if q.type in ("number", "calculated"):
        nums = [n for n in (to_number(v) for v in known) if n is not None]
        if nums:
            out["stats"] = {
                "n": len(nums),
                "mean": statistics.fmean(nums),
                "median": statistics.median(nums),
                "sd": statistics.stdev(nums) if len(nums) > 1 else None,
                "min": min(nums),
                "max": max(nums),
            }
            out["histogram"] = histogram(nums)
    elif q.type in ("select_one", "select_multiple", "select_one_other"):
        count: dict[str, int] = defaultdict(int)
        for v in known:
            if q.type == "select_one_other":
                v = v.get("choice", v.get("selection")) if isinstance(v, dict) else v
            for x in v if isinstance(v, list) else [v]:
                count[str(x)] += 1
        labels = {
            str(o.get("value")): o.get("label") or str(o.get("value"))
            for o in q.spec.get("options", [])
        }
        if q.type == "select_one_other":
            labels["__other__"] = "Other"
        out["choices"] = [
            {"value": k, "label": lab, "count": count.pop(k, 0)} for k, lab in labels.items()
        ]
        out["choices"] += [{"value": k, "label": k, "count": n} for k, n in count.items()]
    return out


def histogram(nums: list[float], bins: int = 12) -> list[dict]:
    lo, hi = min(nums), max(nums)
    if lo == hi:
        return [{"from": lo, "to": hi, "count": len(nums)}]
    if all(n.is_integer() for n in nums) and hi - lo < bins:
        return [
            {"from": v, "to": v, "count": nums.count(v)}
            for v in (lo + i for i in range(int(hi - lo) + 1))
        ]
    step = (hi - lo) / bins
    counts = [0] * bins
    for n in nums:
        counts[min(int((n - lo) / step), bins - 1)] += 1
    return [
        {"from": lo + i * step, "to": lo + (i + 1) * step, "count": c} for i, c in enumerate(counts)
    ]
