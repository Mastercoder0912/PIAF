import { describe, expect, it } from "vitest";
import { formatTenths } from "../../src/display";
import {
  buildEffortPlan,
  calculateEffort,
  intervalForDistance,
  parseEffortPercent,
  parsePersonalBest,
  parseRaceMeters,
  rowDistances,
  targetSecondsForEffort,
} from "../../src/effort/effort";

// Expected numbers below were worked out separately with exact fractions (Python's Fraction), not taken from the app.

function plan(distanceText: string, pb: string, effort: string) {
  const outcome = calculateEffort({ distanceText, personalBestText: pb, effortText: effort });
  if (!outcome.ok) throw new Error(`expected a plan: ${JSON.stringify(outcome.errors)}`);
  return outcome.plan;
}

describe("the coach's example: 1600 m, personal best 4:30.0, 80% effort", () => {
  const p = plan("1600", "4:30.0", "80%");

  it("targets 337.5 s (5:37.5) for the whole race", () => {
    expect(p.targetSeconds).toBe(337.5);
    expect(formatTenths(p.targetSeconds)).toBe("5:37.5");
  });

  it("has a row every 200 m, ending at the 1600 m finish", () => {
    expect(p.rows.map((r) => r.distanceMeters)).toEqual([200, 400, 600, 800, 1000, 1200, 1400, 1600]);
    expect(p.rows.map((r) => r.isFinish)).toEqual([false, false, false, false, false, false, false, true]);
  });

  it("is 84.375 s at 400 m and 168.75 s at 800 m, shown as 1:24.4 and 2:48.8", () => {
    const at = (m: number) => p.rows.find((r) => r.distanceMeters === m)!;
    expect(at(400).cumulativeSeconds).toBe(84.375);
    expect(at(800).cumulativeSeconds).toBe(168.75);
    expect(formatTenths(at(400).cumulativeSeconds)).toBe("1:24.4");
    expect(formatTenths(at(800).cumulativeSeconds)).toBe("2:48.8");
  });

  it("has every cumulative time as a multiple of 42.1875 s, and every split equal to 42.1875 s", () => {
    p.rows.forEach((row, i) => {
      expect(row.cumulativeSeconds).toBeCloseTo(42.1875 * (i + 1), 9);
      expect(row.splitSeconds).toBeCloseTo(42.1875, 9);
    });
    expect(p.rows.map((r) => formatTenths(r.cumulativeSeconds))).toEqual([
      "0:42.2", "1:24.4", "2:06.6", "2:48.8", "3:30.9", "4:13.1", "4:55.3", "5:37.5",
    ]);
  });

  it("the finish is exactly the target and the splits add up to it", () => {
    expect(p.rows[p.rows.length - 1]!.cumulativeSeconds).toBe(p.targetSeconds);
    const sum = p.rows.reduce((total, r) => total + r.splitSeconds, 0);
    expect(sum).toBeCloseTo(p.targetSeconds, 9);
  });
});

describe("100% effort is the personal best", () => {
  it("gives the personal best at the finish and proportional times before it", () => {
    const p = plan("800", "2:03.9", "100");
    expect(p.targetSeconds).toBeCloseTo(123.9, 9);
    expect(p.rows.map((r) => r.cumulativeSeconds)).toEqual([expect.closeTo(30.975, 9), expect.closeTo(61.95, 9), expect.closeTo(92.925, 9), 123.9 as number]);
    expect(formatTenths(p.rows[3]!.cumulativeSeconds)).toBe("2:03.9");
  });

  it("is the same whatever the distance: the finish equals the personal best exactly", () => {
    for (const d of ["400", "800", "1600", "3200", "5000", "1234"]) {
      expect(plan(d, "4:30.0", "100").targetSeconds).toBe(270);
    }
  });
});

describe("lower effort is slower, by the personal-best-speed rule", () => {
  it("90% of speed takes 1/0.9 of the time; 80% takes 1.25x", () => {
    expect(targetSecondsForEffort(270, 90)).toBeCloseTo(300, 9);
    expect(targetSecondsForEffort(270, 80)).toBe(337.5);
    expect(targetSecondsForEffort(270, 50)).toBe(540);
  });
});

describe("different race distances", () => {
  it("400 m: rows at 200 and 400", () => {
    expect(rowDistances(400)).toEqual([200, 400]);
  });

  it("800 m: rows at 200, 400, 600 and 800", () => {
    expect(rowDistances(800)).toEqual([200, 400, 600, 800]);
  });

  it("3200 m: every 400 m (8 rows), checked against the exact fraction for a 9:01.0 best at 85%", () => {
    const p = plan("3200", "9:01.0", "85");
    expect(p.rows.map((r) => r.distanceMeters)).toEqual([400, 800, 1200, 1600, 2000, 2400, 2800, 3200]);
    expect(p.targetSeconds).toBeCloseTo(636.4705882352941, 9);
    expect(p.rows[0]!.cumulativeSeconds).toBeCloseTo(79.55882352941177, 9);
    expect(p.rows[3]!.cumulativeSeconds).toBeCloseTo(318.2352941176471, 9);
    expect(formatTenths(p.targetSeconds)).toBe("10:36.5");
  });

  it("5000 m: every 1000 m (5 rows), 20:00 best at 90% is 22:13.3 (1333.33 s)", () => {
    const p = plan("5000", "20:00", "90");
    expect(p.rows.map((r) => r.distanceMeters)).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(p.targetSeconds).toBeCloseTo(1333.3333333333333, 9);
    expect(p.rows.map((r) => formatTenths(r.cumulativeSeconds))).toEqual(["4:26.7", "8:53.3", "13:20.0", "17:46.7", "22:13.3"]);
    expect(p.rows.every((r) => Math.abs(r.splitSeconds - 266.6666666666667) < 1e-9)).toBe(true);
  });

  it("10 km: 10 rows; half marathon and marathon use 5 km rows (no excessive tables)", () => {
    expect(rowDistances(10000)).toHaveLength(10);
    expect(rowDistances(21097.5)).toEqual([5000, 10000, 15000, 20000, 21097.5]);
    expect(rowDistances(42195)).toEqual([5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000, 42195]);
  });

  it("the marathon example from exact fractions: 2:30:00 best at 90% is 10000 s", () => {
    const p = plan("42195", "2:30:00", "90");
    expect(p.targetSeconds).toBeCloseTo(10000, 9);
    expect(p.rows[0]!.cumulativeSeconds).toBeCloseTo(1184.9745230477545, 9);
    expect(p.rows[7]!.cumulativeSeconds).toBeCloseTo(9479.796184382036, 9);
    expect(p.rows[8]!.splitSeconds).toBeCloseTo(520.2038156179642, 9);
    expect(formatTenths(p.targetSeconds)).toBe("2:46:40.0");
  });

  it("the row spacing by distance", () => {
    expect([100, 1600, 1600.1, 3200, 3200.1, 10000, 10000.1, 100000].map(intervalForDistance)).toEqual([200, 200, 400, 400, 1000, 1000, 5000, 5000]);
  });
});

describe("custom distances, including ones that do not divide evenly", () => {
  it("1200 m: 200 m rows to the finish", () => {
    expect(rowDistances(1200)).toEqual([200, 400, 600, 800, 1000, 1200]);
  });

  it("1500 m: the finish is added after the last whole 200 m row (100 m stretch)", () => {
    const rows = rowDistances(1500);
    expect(rows).toEqual([200, 400, 600, 800, 1000, 1200, 1400, 1500]);
    const p = plan("1500", "4:00.0", "100");
    expect(p.rows[7]!.splitSeconds).toBeCloseTo(16, 9); // 100 m of 1500 m of 240 s
    expect(p.rows[7]!.isFinish).toBe(true);
  });

  it("750 m: finish after 600 m", () => {
    expect(rowDistances(750)).toEqual([200, 400, 600, 750]);
  });

  it("3000 m: every 400 m, finish after 2800 m", () => {
    expect(rowDistances(3000)).toEqual([400, 800, 1200, 1600, 2000, 2400, 2800, 3000]);
  });

  it("a marker within a tenth of a row of the finish is left out, so the finish isn't listed twice", () => {
    expect(rowDistances(1609)).toEqual([400, 800, 1200, 1609]); // not ..., 1600, 1609
    expect(rowDistances(410)).toEqual([200, 410]); // 400 is 10 m short of the finish
    expect(rowDistances(1609.344)).toEqual([400, 800, 1200, 1609.344]);
    expect(rowDistances(5000.5)).toEqual([1000, 2000, 3000, 4000, 5000.5]);
  });

  it("a distance shorter than the first row has just the finish", () => {
    expect(rowDistances(100)).toEqual([100]);
    const p = plan("100", "0:12.5", "100");
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ isFinish: true, cumulativeSeconds: 12.5, splitSeconds: 12.5 });
  });

  it("accepts decimal meters", () => {
    expect(plan("1609.344", "5:00", "100").rows.at(-1)!.label).toBe("1 mile");
    expect(plan("1000.5", "3:00", "100").rows.at(-1)!.distanceMeters).toBe(1000.5);
  });

  it("always ends at the race distance and is strictly increasing, for many distances", () => {
    for (let d = 50; d <= 60000; d += 137.3) {
      const rows = rowDistances(d);
      expect(rows[rows.length - 1]).toBe(d);
      for (let i = 1; i < rows.length; i++) expect(rows[i]!).toBeGreaterThan(rows[i - 1]!);
      expect(rows.length).toBeLessThanOrEqual(51);
    }
  });
});

describe("decimal-second personal bests", () => {
  it("4:30.5 (270.5 s) for 1200 m at 95% is 284.7368... s; the checked rows match exact fractions", () => {
    const p = plan("1200", "4:30.5", "95");
    expect(p.personalBestSeconds).toBe(270.5);
    expect(p.targetSeconds).toBeCloseTo(284.7368421052632, 9);
    expect(p.rows[0]!.cumulativeSeconds).toBeCloseTo(47.45614035087719, 9);
    expect(p.rows[1]!.cumulativeSeconds).toBeCloseTo(94.91228070175438, 9);
    expect(p.rows.map((r) => formatTenths(r.cumulativeSeconds))).toEqual(["0:47.5", "1:34.9", "2:22.4", "3:09.8", "3:57.3", "4:44.7"]);
  });

  it("parses 4:30.0, 4:30.25 and 4:30 as 270, 270.25 and 270", () => {
    expect(parsePersonalBest("4:30.0")).toEqual({ ok: true, value: 270 });
    expect(parsePersonalBest("4:30.25")).toEqual({ ok: true, value: 270.25 });
    expect(parsePersonalBest(" 4:30 ")).toEqual({ ok: true, value: 270 });
  });
});

describe("rounding and time formatting", () => {
  it("rounds .x5 up once, on the total: 84.375 -> 1:24.4 and 168.75 -> 2:48.8", () => {
    expect(formatTenths(84.375)).toBe("1:24.4");
    expect(formatTenths(168.75)).toBe("2:48.8");
  });

  it("never prints 60 seconds: 119.96 s is 2:00.0 and 59.96 s is 1:00.0", () => {
    expect(formatTenths(119.96)).toBe("2:00.0");
    expect(formatTenths(59.96)).toBe("1:00.0");
    expect(formatTenths(59.94)).toBe("0:59.9");
  });

  it("switches to hours at one hour", () => {
    expect(formatTenths(3599.96)).toBe("1:00:00.0");
    expect(formatTenths(3725.5)).toBe("1:02:05.5");
  });

  it("an in-between time such as 42.1875 s shows as 0:42.2", () => {
    expect(formatTenths(42.1875)).toBe("0:42.2");
  });
});

describe("invalid or missing inputs", () => {
  it("effort: accepts 80, 80%, ' 80 % ' and 82.5; rejects everything else with a reason", () => {
    expect(parseEffortPercent("80")).toEqual({ ok: true, value: 80 });
    expect(parseEffortPercent("80%")).toEqual({ ok: true, value: 80 });
    expect(parseEffortPercent(" 80 % ")).toEqual({ ok: true, value: 80 });
    expect(parseEffortPercent("82.5")).toEqual({ ok: true, value: 82.5 });
    expect(parseEffortPercent("10")).toEqual({ ok: true, value: 10 });
    expect(parseEffortPercent("100")).toEqual({ ok: true, value: 100 });

    const message = (text: string) => {
      const r = parseEffortPercent(text);
      if (r.ok) throw new Error(`"${text}" should be rejected`);
      return r.message;
    };
    expect(message("")).toMatch(/Enter the effort/);
    expect(message("   ")).toMatch(/Enter the effort/);
    expect(message("eighty")).toMatch(/is not a percentage/);
    expect(message("8 0")).toMatch(/is not a percentage/);
    expect(message("-5")).toMatch(/is not a percentage/);
    expect(message("80%%")).toMatch(/is not a percentage/);
    expect(message("0")).toMatch(/at least 10%/);
    expect(message("9.9")).toMatch(/at least 10%/);
    expect(message("100.1")).toMatch(/at most 100%.*faster than the personal best/);
    expect(message("120")).toMatch(/at most 100%/);
  });

  it("distance: a positive number of meters up to 250,000", () => {
    expect(parseRaceMeters("1600")).toEqual({ ok: true, value: 1600 });
    expect(parseRaceMeters(" 1609.344 ")).toEqual({ ok: true, value: 1609.344 });
    expect(parseRaceMeters("250000")).toEqual({ ok: true, value: 250000 });
    const message = (text: string) => {
      const r = parseRaceMeters(text);
      if (r.ok) throw new Error(`"${text}" should be rejected`);
      return r.message;
    };
    expect(message("")).toMatch(/Enter the race distance in meters/);
    expect(message("abc")).toMatch(/is not a distance/);
    expect(message("1,600")).toMatch(/is not a distance/);
    expect(message("1600m")).toMatch(/is not a distance/);
    expect(message("1e3")).toMatch(/is not a distance/);
    expect(message("-400")).toMatch(/is not a distance/);
    expect(message("0")).toMatch(/greater than 0/);
    expect(message("0.0")).toMatch(/greater than 0/);
    expect(message("250001")).toMatch(/250,000 meters/);
  });

  it("personal best: a positive time as MM:SS, MM:SS.s or H:MM:SS", () => {
    const message = (text: string) => {
      const r = parsePersonalBest(text);
      if (r.ok) throw new Error(`"${text}" should be rejected`);
      return r.message;
    };
    expect(message("")).toMatch(/Enter the personal best/);
    expect(message("abc")).toMatch(/MM:SS/);
    expect(message("4")).toMatch(/MM:SS/);
    expect(message("4:5")).toMatch(/two digits/);
    expect(message("4:60")).toMatch(/less than 60/);
    expect(message("-4:30")).toMatch(/must be a whole number/);
    expect(message("0:00")).toMatch(/greater than 0:00/);
    expect(message("0:00.0")).toMatch(/greater than 0:00/);
  });

  it("reports every problem at once, and none when all three are fine", () => {
    const bad = calculateEffort({ distanceText: "", personalBestText: "4:60", effortText: "150" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["distance", "effort", "personalBest"]);

    const onlyPb = calculateEffort({ distanceText: "1600", personalBestText: "", effortText: "80" });
    expect(onlyPb.ok).toBe(false);
    if (!onlyPb.ok) expect(Object.keys(onlyPb.errors)).toEqual(["personalBest"]);

    expect(calculateEffort({ distanceText: "1600", personalBestText: "4:30.0", effortText: "80" }).ok).toBe(true);
  });

  it("the low-level functions refuse nonsense rather than returning Infinity or NaN", () => {
    expect(() => targetSecondsForEffort(0, 80)).toThrow(RangeError);
    expect(() => targetSecondsForEffort(270, 0)).toThrow(RangeError);
    expect(() => targetSecondsForEffort(270, Number.NaN)).toThrow(RangeError);
    expect(() => buildEffortPlan(0, 270, 80)).toThrow(RangeError);
    expect(() => buildEffortPlan(Number.POSITIVE_INFINITY, 270, 80)).toThrow(RangeError);
  });
});
