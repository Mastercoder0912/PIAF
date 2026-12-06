import { describe, expect, it } from "vitest";
import { describeImpact, describeRange, describeShares, formatDegrees, formatImpact, formatMph } from "../../src/wind/format";

describe("wind display formatting", () => {
  it("speeds: whole numbers from 10 up, one decimal below, no trailing zero", () => {
    expect(formatMph(12.4)).toBe("12 mph");
    expect(formatMph(9.96)).toBe("10 mph");
    expect(formatMph(7.5)).toBe("7.5 mph");
    expect(formatMph(3)).toBe("3 mph");
    expect(formatMph(0)).toBe("0 mph");
  });

  it("degrees never show 360", () => {
    expect(formatDegrees(315)).toBe("315°");
    expect(formatDegrees(359.6)).toBe("0°");
  });

  it("impact is signed with tenths", () => {
    expect(formatImpact(51.43)).toBe("+51.4 s");
    expect(formatImpact(-3.96)).toBe("-4.0 s");
    expect(formatImpact(0.04)).toBe("0.0 s");
    expect(formatImpact(-0.04)).toBe("0.0 s");
  });

  it("describes the impact in words, and calls under half a second no difference", () => {
    expect(describeImpact(51.43, 1200)).toBe("About 51 seconds slower than your target for the same effort (4.3%).");
    expect(describeImpact(-12, 600)).toBe("About 12 seconds faster than your target for the same effort (2.0%).");
    expect(describeImpact(0.3, 600)).toBe("The wind makes about no difference to your target.");
  });

  it("shares skip empty parts and round", () => {
    expect(describeShares({ head: 0.484, tail: 0.456, cross: 0.06, calm: 0, unadjusted: 0 })).toBe("Share of the distance: headwind 48%, tailwind 46%, crosswind 6%.");
    expect(describeShares({ head: 0, tail: 0, cross: 0, calm: 0, unadjusted: 0 })).toBe("");
    expect(describeShares({ head: 0.9, tail: 0, cross: 0, calm: 0, unadjusted: 0.1 })).toMatch(/direction unknown 10%/);
  });

  it("ranges read the same way at both ends", () => {
    expect(describeRange(14, 32)).toBe("about 14 seconds to 32 seconds slower");
    expect(describeRange(35, 68)).toBe("about 35 seconds to 1 min 8 s slower");
    expect(describeRange(-9, -3)).toBe("about 3 seconds to 9 seconds faster");
    expect(describeRange(-3, 5)).toBe("from 3 seconds faster to 5 seconds slower");
    expect(describeRange(20.2, 20.4)).toBe("about 20 seconds slower");
    expect(describeRange(0.1, 0.3)).toBe("no difference");
    expect(describeRange(32, 14)).toBe("about 14 seconds to 32 seconds slower"); // order doesn't matter
  });
});
