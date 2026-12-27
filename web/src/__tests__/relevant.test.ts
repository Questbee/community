import { describe, expect, it } from "vitest";
import cases from "../../../api/tests/expression_cases.json";
import { calculate, evaluateRelevant, expressionProblem } from "../lib/relevant";

// The same cases run in the API's tests: a rule must mean one thing in the field and on the server.
describe("expressions", () => {
  it.each(cases.relevant as [string, any, boolean][])("relevant %s with %j", (text, values, want) => {
    expect(evaluateRelevant(text, values)).toBe(want);
  });
  it.each(cases.calculated as [string, any, any][])("calculated %s with %j", (text, values, want) => {
    expect(calculate(text, values)).toBe(want);
  });
  it.each(cases.problems)("explains what's wrong with %s", (text) => {
    expect(expressionProblem(text)).toBeTruthy();
  });
});
