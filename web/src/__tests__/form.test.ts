import { describe, expect, it } from "vitest";
import { buildAnswers, checkValue, defaults, findProblems, FormField, progress, scope, translate } from "../lib/form";

const fields: FormField[] = [
  { id: "kind", type: "select_one", required: true, options: [{ value: "a", label: "A", translations: { es: "Á" } }] },
  { id: "size", type: "group", fields: [
    { id: "w", type: "number", min: 0, max: 10, required: true }, { id: "h", type: "number", default: "2" },
    { id: "deep", type: "group", fields: [{ id: "note1", type: "text", relevant: "w > 5", required: true }] }] },
  { id: "area", type: "calculated", expression: "w * h" },
  { id: "big", type: "text", relevant: "area > 10", required: true, label: "Big", translations: { es: { label: "Grande" } } },
  { id: "rows", type: "repeat", min_count: 1, fields: [{ id: "n", type: "number" }, { id: "x2", type: "calculated", expression: "n * w" }] },
  { id: "source", type: "hidden", default: "campaign-1" },
];

describe("form", () => {
  it("nests defaults where answers are stored", () => expect(defaults(fields)).toEqual({ size: { h: "2" }, source: "campaign-1" }));
  it("lets rules see answers in any group", () => expect(scope(fields, { size: { w: "6", h: "2" } })).toMatchObject({ w: "6", area: 12 }));
  it("leaves hidden questions out and stores numbers as numbers", () => {
    expect(buildAnswers(fields, { kind: "a", size: { w: "3", h: "2", deep: { note1: "typed earlier" } }, big: "old", rows: [{ n: "4" }] })).toEqual(
      { kind: "a", size: { w: 3, h: 2, deep: {} }, area: 6, rows: [{ n: 4, x2: 12 }], source: "campaign-1" });
  });
  it("only asks for what's visible", () => {
    const at = (v: any) => findProblems(fields, v).map((p) => p.path);
    expect(at({})).toEqual(["kind", "size.w", "rows"]);
    expect(at({ kind: "a", size: { w: "6", h: "2" }, rows: [{}] })).toEqual(["size.deep.note1", "big"]);
    expect(at({ kind: "a", size: { w: "60" }, rows: [{}] })).toContain("size.w");
  });
  it("checks 'other' has its text", () => {
    const f: FormField = { id: "o", type: "select_one_other", required: true };
    expect(checkValue(f, { choice: "__other__", other: " " })).toBeTruthy();
    expect(checkValue(f, { choice: "__other__", other: "Puma" })).toBeNull();
    expect(checkValue(f, "a")).toBeNull();
  });
  it("translates and keeps what isn't translated", () => {
    const t = translate(fields, "es");
    expect([t[0].options![0].label, t[3].label, t[1].fields![0].id]).toEqual(["Á", "Grande", "w"]);
  });
  it("measures progress through groups", () => expect(progress(fields, { kind: "a", size: {} })).toBe(0.5));
});
