import { describe, expect, it } from "vitest";
import { formatTenths } from "../../src/display";
import { buildSamePaceResult, convertSamePace, equivalentSeconds, COMMON_CONVERTER_METERS } from "../../src/effort/samePace";

// Expected numbers were worked out separately with exact fractions (Python's Fraction), not taken from the app.

function convert(originalDistanceText: string, originalTimeText: string, newDistanceText: string) {
  const outcome = convertSamePace({ originalDistanceText, originalTimeText, newDistanceText });
  if (!outcome.ok) throw new Error(`expected a result: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}

describe("the coach's example: 800 m in 2:45.0 converted to 600 m", () => {
  const r = convert("800", "2:45.0", "600");

  it("is 123.75 s, shown as 2:03.8", () => {
    expect(r.equivalentSeconds).toBe(123.75);
    expect(formatTenths(r.equivalentSeconds)).toBe("2:03.8");
  });

  it("has a pace of 206.25 s per km (3:26.3) and 331.9272 s per mile (5:31.9)", () => {
    expect(r.secondsPerKm).toBe(206.25);
    expect(formatTenths(r.secondsPerKm)).toBe("3:26.3");
    expect(r.secondsPerMile).toBeCloseTo(331.9272, 9);
    expect(formatTenths(r.secondsPerMile)).toBe("5:31.9");
  });

  it("has splits at 200, 400 and 600 m: 41.25 s each, 41.25 / 82.5 / 123.75 s in total", () => {
    expect(r.rows.map((row) => row.distanceMeters)).toEqual([200, 400, 600]);
    expect(r.rows.map((row) => row.cumulativeSeconds)).toEqual([41.25, 82.5, 123.75]);
    r.rows.forEach((row) => expect(row.splitSeconds).toBeCloseTo(41.25, 9));
    expect(r.rows.map((row) => formatTenths(row.cumulativeSeconds))).toEqual(["0:41.3", "1:22.5", "2:03.8"]);
    expect(r.rows[2]!.isFinish).toBe(true);
  });

  it("matches the formula 165 x (600 / 800) from the request", () => {
    expect(165 * (600 / 800)).toBe(123.75);
    expect(equivalentSeconds(165, 800, 600)).toBe(123.75);
  });
});

describe("a longer distance", () => {
  it("800 m in 2:45.0 over 1600 m is 5:30.0 and over 5000 m is 17:11.3 (1031.25 s)", () => {
    expect(convert("800", "2:45.0", "1600").equivalentSeconds).toBe(330);
    expect(formatTenths(convert("800", "2:45.0", "1600").equivalentSeconds)).toBe("5:30.0");
    expect(convert("800", "2:45.0", "5000").equivalentSeconds).toBe(1031.25);
    expect(formatTenths(1031.25)).toBe("17:11.3");
  });

  it("the pace is unchanged: 206.25 s per km and 331.9272 s per mile whatever the new distance", () => {
    for (const d of ["200", "400", "600", "1600", "5000", "1234"]) {
      const r = convert("800", "2:45.0", d);
      expect(r.secondsPerKm).toBe(206.25);
      expect(r.secondsPerMile).toBeCloseTo(331.9272, 9);
    }
  });

  it("a longer race's splits: 1000 m in 16:40.0 over 3200 m is 10:40.0 with 80 s every 400 m", () => {
    const r = convert("5000", "16:40.0", "3200");
    expect(r.equivalentSeconds).toBe(640);
    expect(r.secondsPerKm).toBe(200);
    expect(r.secondsPerMile).toBeCloseTo(321.8688, 9);
    expect(r.rows.map((row) => row.cumulativeSeconds)).toEqual([80, 160, 240, 320, 400, 480, 560, 640]);
  });
});

describe("a shorter distance", () => {
  it("800 m in 2:45.0 over 400 m is 1:22.5 and over 200 m is 0:41.3 (41.25 s)", () => {
    expect(convert("800", "2:45.0", "400").equivalentSeconds).toBe(82.5);
    expect(formatTenths(82.5)).toBe("1:22.5");
    expect(convert("800", "2:45.0", "200").equivalentSeconds).toBe(41.25);
    expect(formatTenths(41.25)).toBe("0:41.3");
  });
});

describe("equal original and new distances", () => {
  it("returns the original time exactly, with the same splits", () => {
    const r = convert("1600", "5:30.0", "1600");
    expect(r.equivalentSeconds).toBe(330);
    expect(r.rows.at(-1)!.cumulativeSeconds).toBe(330);
    expect(r.secondsPerKm).toBe(206.25);
  });

  it("is exact for awkward values too (no rounding creeps in): 1234.5 m in 4:56.78", () => {
    const r = convert("1234.5", "4:56.78", "1234.5");
    expect(r.equivalentSeconds).toBe(296.78);
  });
});

describe("custom distances", () => {
  it("1200 m in 4:12.3 (252.3 s) over 1500 m is 315.375 s = 5:15.4, pace 3:30.3 per km and 5:38.4 per mile", () => {
    const r = convert("1200", "4:12.3", "1500");
    expect(r.equivalentSeconds).toBeCloseTo(315.375, 9);
    expect(formatTenths(r.equivalentSeconds)).toBe("5:15.4");
    expect(r.secondsPerKm).toBeCloseTo(210.25, 9);
    expect(formatTenths(r.secondsPerKm)).toBe("3:30.3");
    expect(r.secondsPerMile).toBeCloseTo(338.364576, 9);
    expect(formatTenths(r.secondsPerMile)).toBe("5:38.4");
  });

  it("splits for a distance that doesn't divide evenly end at the finish: 1500 m has a last stretch of 100 m", () => {
    const r = convert("1200", "4:12.3", "1500");
    expect(r.rows.map((row) => row.distanceMeters)).toEqual([200, 400, 600, 800, 1000, 1200, 1400, 1500]);
    expect(r.rows[7]!.splitSeconds).toBeCloseTo(21.025, 9); // 100 m at 0.21025 s per meter
  });

  it("a mile can be typed as 1609.344", () => {
    const r = convert("1609.344", "5:00.0", "1609.344");
    expect(r.rows.at(-1)!.label).toBe("1 mile");
    expect(r.secondsPerMile).toBeCloseTo(300, 9);
  });

  it("every distance offered in the pickers works as the original and as the new distance", () => {
    for (const a of COMMON_CONVERTER_METERS) {
      for (const b of COMMON_CONVERTER_METERS) {
        const r = convert(String(a), "10:00.0", String(b));
        expect(r.equivalentSeconds).toBeCloseTo((600 * b) / a, 9);
      }
    }
    expect([...COMMON_CONVERTER_METERS]).toEqual([200, 400, 600, 800, 1000, 1200, 1600, 3200, 5000]);
  });
});

describe("decimal-second inputs", () => {
  it("2:45.37 (165.37 s) from 800 m to 600 m is 124.0275 s = 2:04.0, pace 3:26.7 per km and 5:32.7 per mile", () => {
    const r = convert("800", "2:45.37", "600");
    expect(r.originalSeconds).toBeCloseTo(165.37, 9);
    expect(r.equivalentSeconds).toBeCloseTo(124.0275, 9);
    expect(formatTenths(r.equivalentSeconds)).toBe("2:04.0");
    expect(formatTenths(r.secondsPerKm)).toBe("3:26.7");
    expect(formatTenths(r.secondsPerMile)).toBe("5:32.7");
  });

  it("whole seconds work too: 2:45 is 165 s", () => {
    expect(convert("800", "2:45", "600").equivalentSeconds).toBe(123.75);
  });
});

describe("time formatting and rounding of the results", () => {
  it("rounds half up once, on the final value: 123.75 -> 2:03.8, 41.25 -> 0:41.3, 1031.25 -> 17:11.3", () => {
    expect(formatTenths(123.75)).toBe("2:03.8");
    expect(formatTenths(41.25)).toBe("0:41.3");
    expect(formatTenths(1031.25)).toBe("17:11.3");
  });

  it("never prints 60 seconds: 59.96 s is shown as 1:00.0", () => {
    expect(formatTenths(convert("1000", "0:59.96", "1000").equivalentSeconds)).toBe("1:00.0");
  });

  it("shows hours for long results: 5000 m in 20:00.0 over 42195 m is 2:48:46.8 (10126.8 s)", () => {
    const r = convert("5000", "20:00.0", "42195");
    expect(r.equivalentSeconds).toBeCloseTo(10126.8, 9);
    expect(formatTenths(r.equivalentSeconds)).toBe("2:48:46.8");
  });

  it("keeps full precision internally: the unrounded value is what is stored", () => {
    const r = convert("800", "2:45.0", "600");
    expect(r.equivalentSeconds).not.toBe(123.8);
    expect(convert("700", "2:00.0", "1000").equivalentSeconds).toBeCloseTo(171.42857142857142, 12);
  });
});

describe("invalid, zero, negative or missing inputs", () => {
  const errorsFor = (a: string, t: string, b: string) => {
    const outcome = convertSamePace({ originalDistanceText: a, originalTimeText: t, newDistanceText: b });
    if (outcome.ok) throw new Error(`expected errors for ${a} / ${t} / ${b}`);
    return outcome.errors;
  };

  it("missing inputs: each blank field is named in its own words", () => {
    const e = errorsFor("", "", "");
    expect(e.originalDistance).toBe("Enter the original distance in meters, for example 1600.");
    expect(e.originalTime).toBe("Enter the original time, for example 4:30.0.");
    expect(e.newDistance).toBe("Enter the new distance in meters, for example 1600.");
  });

  it("whitespace counts as missing", () => {
    expect(errorsFor("  ", "   ", " ")).toHaveProperty("originalTime");
  });

  it("zero distances and a zero time are rejected", () => {
    expect(errorsFor("0", "2:45.0", "600").originalDistance).toBe("The original distance must be greater than 0 meters.");
    expect(errorsFor("800", "2:45.0", "0").newDistance).toBe("The new distance must be greater than 0 meters.");
    expect(errorsFor("800", "0:00.0", "600").originalTime).toBe("The original time must be greater than 0:00.");
    expect(errorsFor("800", "0:00", "600")).toHaveProperty("originalTime");
  });

  it("negative values are rejected", () => {
    expect(errorsFor("-800", "2:45.0", "600").originalDistance).toMatch(/is not a distance/);
    expect(errorsFor("800", "2:45.0", "-600").newDistance).toMatch(/is not a distance/);
    expect(errorsFor("800", "-2:45.0", "600")).toHaveProperty("originalTime");
  });

  it("non-numbers and badly formed times are rejected with a reason", () => {
    expect(errorsFor("abc", "2:45.0", "600").originalDistance).toMatch(/is not a distance/);
    expect(errorsFor("800", "2:45.0", "6OO").newDistance).toMatch(/is not a distance/);
    expect(errorsFor("800", "abc", "600").originalTime).toMatch(/MM:SS/);
    expect(errorsFor("800", "2:75.0", "600").originalTime).toMatch(/less than 60/);
    expect(errorsFor("800", "165", "600").originalTime).toMatch(/MM:SS/);
  });

  it("reports every problem at once, and none when all three are fine", () => {
    expect(Object.keys(errorsFor("", "x", "0")).sort()).toEqual(["newDistance", "originalDistance", "originalTime"]);
    expect(Object.keys(errorsFor("800", "", "600"))).toEqual(["originalTime"]);
    expect(convertSamePace({ originalDistanceText: "800", originalTimeText: "2:45.0", newDistanceText: "600" }).ok).toBe(true);
  });

  it("the low-level functions refuse nonsense rather than returning Infinity or NaN", () => {
    expect(() => equivalentSeconds(0, 800, 600)).toThrow(RangeError);
    expect(() => equivalentSeconds(165, 0, 600)).toThrow(RangeError);
    expect(() => equivalentSeconds(165, 800, 0)).toThrow(RangeError);
    expect(() => equivalentSeconds(165, 800, Number.NaN)).toThrow(RangeError);
    expect(() => buildSamePaceResult(800, -1, 600)).toThrow(RangeError);
  });
});
