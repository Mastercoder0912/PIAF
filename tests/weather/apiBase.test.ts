import { describe, expect, it } from "vitest";
import { API_BASE, IS_NATIVE_BUILD, apiUrl, normalizeApiBase } from "../../src/weather/apiBase";
import { fetchWeather } from "../../src/weather/client";
import { fetchForecast } from "../../src/weather/forecastClient";

describe("normalizeApiBase", () => {
  it("accepts an https site address and drops a trailing slash", () => {
    expect(normalizeApiBase("https://pacer.vercel.app")).toBe("https://pacer.vercel.app");
    expect(normalizeApiBase("  https://pacer.vercel.app/  ")).toBe("https://pacer.vercel.app");
    expect(normalizeApiBase("https://Pacer.Example.com")).toBe("https://pacer.example.com");
  });

  it.each([
    ["", /required/],
    [undefined, /required/],
    ["pacer.vercel.app", /valid web address/],
    ["http://pacer.vercel.app", /https/],
    ["https://localhost", /localhost/],
    ["https://pacer.local", /localhost/],
    ["https://pacer.vercel.app/app", /no path/],
    ["https://pacer.vercel.app/?a=1", /no \? or #/],
    ["https://user:pw@pacer.vercel.app", /username/],
  ])("rejects %j", (raw, message) => {
    expect(() => normalizeApiBase(raw)).toThrow(message);
  });
});

describe("apiUrl", () => {
  it("leaves requests relative on the website", () => {
    expect(API_BASE).toBe("");
    expect(IS_NATIVE_BUILD).toBe(false);
    expect(apiUrl("/api/weather")).toBe("/api/weather");
  });

  it("prefixes the base for a native build", () => {
    expect(apiUrl("/api/weather", "https://pacer.vercel.app")).toBe("https://pacer.vercel.app/api/weather");
  });
});

describe("the clients on the website build", () => {
  it("call relative endpoints", async () => {
    const seen: string[] = [];
    const spy = (async (input: RequestInfo | URL) => {
      seen.push(String(input));
      return new Response("{}", { status: 500 });
    }) as typeof fetch;
    await fetchWeather("lubbock", spy);
    await fetchForecast("lubbock", "2026-12-12", spy);
    expect(seen[0]).toBe("/api/weather?q=lubbock");
    expect(seen[1]).toMatch(/^\/api\/forecast\?q=lubbock&date=2026-12-12/);
  });
});
