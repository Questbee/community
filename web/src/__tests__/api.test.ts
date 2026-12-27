import { afterEach, expect, it, vi } from "vitest";
import { resolveApiUrl } from "../lib/api";

const at = (href: string) => vi.stubGlobal("window", { location: new URL(href) });
afterEach(() => { vi.unstubAllGlobals(); });

it("finds the API from the address the page was opened with", () => {
  at("http://localhost:3000/forms");
  expect(resolveApiUrl()).toBe("http://localhost:8000/api/v1");
  at("http://192.168.1.20:3000/forms");
  expect(resolveApiUrl()).toBe("http://192.168.1.20:8000/api/v1");
  at("https://study.example.org/p/abc");
  expect(resolveApiUrl()).toBe("https://study.example.org/api/v1");
});
