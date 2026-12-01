// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import "./setup";

vi.mock("../../src/components/CourseMap", () => ({ CourseMap: () => <div data-testid="map-stub" /> }));

async function openConverter() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
  await user.click(screen.getByRole("radio", { name: "Same-pace converter" }));
  return user;
}

const original = () => screen.getByLabelText("Original distance");
const newDistance = () => screen.getByLabelText("New distance");
const timeField = () => screen.getByLabelText("Original time");
const equivalent = () => screen.getByTestId("equivalent-time");
const rows = () =>
  within(screen.getByTestId("converter-table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll("th, td")).map((c) => c.textContent));

describe("the Same-Pace Distance Converter, inside the Effort Calculator section", () => {
  it("is a second tab in the Effort Calculator; the percentage calculator is still the first and the default", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
    const tabs = screen.getByRole("group", { name: "Calculator" });
    expect(within(tabs).getAllByRole("radio").map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      "Effort percentage",
      "Same-pace converter",
    ]);
    expect(within(tabs).getByRole("radio", { name: "Effort percentage" })).toBeChecked();
    expect(screen.getByRole("heading", { name: "Target times for a percentage effort" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "The same pace over a different distance" })).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole("radio", { name: "Same-pace converter" }));
    expect(screen.getByRole("heading", { name: "The same pace over a different distance" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Target times for a percentage effort" })).not.toBeInTheDocument();
  });

  it("starts with 800 m to 400 m and an empty time, and says what is still needed", async () => {
    await openConverter();
    expect(original()).toHaveValue("800");
    expect(newDistance()).toHaveValue("400");
    expect(timeField()).toHaveValue("");
    expect(screen.getByTestId("converter-waiting")).toHaveTextContent("Still needed to show the equivalent time: the original time.");
    expect(timeField()).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByTestId("equivalent-time")).not.toBeInTheDocument();
  });

  it("the coach's example: 800 m in 2:45.0 as 600 m is 2:03.8, pace 3:26.3 /km and 5:31.9 /mi", async () => {
    const user = await openConverter();
    await user.selectOptions(newDistance(), "600");
    await user.type(timeField(), "2:45.0");
    expect(equivalent()).toHaveTextContent("2:03.8");
    expect(screen.getByTestId("pace-km")).toHaveTextContent("3:26.3 /km");
    expect(screen.getByTestId("pace-mile")).toHaveTextContent("5:31.9 /mi");
    expect(screen.getByTestId("converter-from")).toHaveTextContent("From 800 m in 2:45.0.");
    expect(rows()).toEqual([
      ["200 m", "0:41.3", "0:41.3"],
      ["400 m", "0:41.3", "1:22.5"],
      ["600 mFinish", "0:41.3", "2:03.8"],
    ]);
  });

  it("the equivalent time is the most prominent thing on the result card", async () => {
    const user = await openConverter();
    await user.selectOptions(newDistance(), "600");
    await user.type(timeField(), "2:45.0");
    expect(equivalent().tagName).toBe("P");
    expect(equivalent().className).toBe("equivalent-time");
    expect(screen.getByText("600 m at the same pace")).toBeInTheDocument();
  });

  it("recalculates as soon as anything changes, with no Calculate button", async () => {
    const user = await openConverter();
    expect(screen.queryByRole("button", { name: "Calculate" })).not.toBeInTheDocument();
    await user.type(timeField(), "2:45.0");
    expect(equivalent()).toHaveTextContent("1:22.5"); // 800 m to 400 m
    await user.selectOptions(newDistance(), "1600");
    expect(equivalent()).toHaveTextContent("5:30.0");
    await user.selectOptions(newDistance(), "5000");
    expect(equivalent()).toHaveTextContent("17:11.3");
    await user.selectOptions(original(), "1600"); // now 2:45.0 is the 1600 m time
    expect(equivalent()).toHaveTextContent("8:35.6"); // 165 * 5000 / 1600 = 515.625 s
    await user.clear(timeField());
    await user.type(timeField(), "2:45.37");
    expect(equivalent()).toHaveTextContent("8:36.8"); // 165.37 * 5000 / 1600 = 516.78125 s
  });

  it("a longer and a shorter distance both work from the same time", async () => {
    const user = await openConverter();
    await user.type(timeField(), "2:45.0");
    await user.selectOptions(newDistance(), "200");
    expect(equivalent()).toHaveTextContent("0:41.3");
    await user.selectOptions(newDistance(), "3200");
    expect(equivalent()).toHaveTextContent("11:00.0");
  });

  it("the same distance on both sides returns the original time, and says so", async () => {
    const user = await openConverter();
    await user.type(timeField(), "2:45.0");
    await user.selectOptions(newDistance(), "800");
    expect(equivalent()).toHaveTextContent("2:45.0");
    expect(screen.getByTestId("converter-from")).toHaveTextContent("The same distance as the original, so the time is unchanged (2:45.0).");
    expect(screen.getByTestId("pace-km")).toHaveTextContent("3:26.3 /km");
  });

  it("custom distances: 1200 m in 4:12.3 as 1500 m is 5:15.4 (finish 100 m after the last row)", async () => {
    const user = await openConverter();
    await user.selectOptions(original(), "1200");
    await user.selectOptions(newDistance(), "custom");
    const custom = screen.getByLabelText("New distance in meters");
    await user.clear(custom);
    await user.type(custom, "1500");
    await user.type(timeField(), "4:12.3");
    expect(equivalent()).toHaveTextContent("5:15.4");
    expect(screen.getByTestId("pace-km")).toHaveTextContent("3:30.3 /km");
    expect(screen.getByTestId("pace-mile")).toHaveTextContent("5:38.4 /mi");
    expect(rows().at(-1)).toEqual(["1500 mFinish", "0:21.0", "5:15.4"]);
  });

  it("a custom original distance works too, and choosing Custom keeps the distance that was selected", async () => {
    const user = await openConverter();
    await user.selectOptions(original(), "custom");
    expect(screen.getByLabelText("Original distance in meters")).toHaveValue("800");
    const custom = screen.getByLabelText("Original distance in meters");
    await user.clear(custom);
    await user.type(custom, "1000");
    await user.type(timeField(), "3:20.0");
    expect(equivalent()).toHaveTextContent("1:20.0"); // 200 s * 400 / 1000
    await user.selectOptions(original(), "800");
    expect(screen.queryByLabelText("Original distance in meters")).not.toBeInTheDocument();
    expect(equivalent()).toHaveTextContent("1:40.0");
  });

  it("is labelled as a same-pace mathematical conversion, not a prediction", async () => {
    const user = await openConverter();
    await user.type(timeField(), "2:45.0");
    expect(screen.getByText("Same pace")).toBeInTheDocument();
    expect(screen.getByText(/not a prediction of how the athlete would actually race the new distance/)).toBeInTheDocument();
    expect(screen.getByText(/does not account for fatigue, acceleration or race strategy/)).toBeInTheDocument();
  });

  it("shows a clear message under each invalid field, and brings the result back when they are fixed", async () => {
    const user = await openConverter();
    await user.type(timeField(), "2:75.0");
    expect(timeField()).toHaveAttribute("aria-invalid", "true");
    expect(timeField()).toHaveAccessibleDescription(/Seconds must be less than 60/);
    expect(screen.getByTestId("converter-waiting")).toHaveTextContent("the original time");
    expect(screen.queryByTestId("equivalent-time")).not.toBeInTheDocument();

    await user.selectOptions(newDistance(), "custom");
    const custom = screen.getByLabelText("New distance in meters");
    await user.clear(custom);
    await user.type(custom, "-5");
    expect(custom).toHaveAccessibleDescription(/is not a distance/);
    await user.clear(custom);
    await user.type(custom, "0");
    expect(custom).toHaveAccessibleDescription(/The new distance must be greater than 0 meters/);
    expect(screen.getByTestId("converter-waiting")).toHaveTextContent("the original time, the new distance");

    await user.clear(custom);
    await user.type(custom, "600");
    await user.clear(timeField());
    await user.type(timeField(), "2:45.0");
    expect(equivalent()).toHaveTextContent("2:03.8");
    expect(timeField()).not.toHaveAttribute("aria-invalid");
  });

  it("a zero time is an error, an emptied field is only 'still needed'", async () => {
    const user = await openConverter();
    await user.type(timeField(), "0:00.0");
    expect(timeField()).toHaveAccessibleDescription(/must be greater than 0:00/);
    await user.clear(timeField());
    expect(timeField()).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("converter-waiting")).toBeInTheDocument();
  });

  it("Reset puts everything back: 800 m, an empty time, 400 m", async () => {
    const user = await openConverter();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
    await user.selectOptions(original(), "1600");
    await user.selectOptions(newDistance(), "custom");
    await user.type(timeField(), "5:30.0");
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(original()).toHaveValue("800");
    expect(newDistance()).toHaveValue("400");
    expect(timeField()).toHaveValue("");
    expect(screen.queryByLabelText("New distance in meters")).not.toBeInTheDocument();
  });

  it("is independent of the effort calculator: neither one's inputs, results or Reset affect the other", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
    await user.type(screen.getByLabelText("Personal best for this distance"), "4:30.0");
    expect(screen.getByTestId("effort-target")).toHaveTextContent("5:37.5");

    await user.click(screen.getByRole("radio", { name: "Same-pace converter" }));
    await user.selectOptions(newDistance(), "600");
    await user.type(timeField(), "2:45.0");
    expect(equivalent()).toHaveTextContent("2:03.8");
    await user.click(screen.getByRole("button", { name: "Reset" })); // resets only the converter

    await user.click(screen.getByRole("radio", { name: "Effort percentage" }));
    expect(screen.getByLabelText("Personal best for this distance")).toHaveValue("4:30.0");
    expect(screen.getByTestId("effort-target")).toHaveTextContent("5:37.5");

    await user.click(screen.getByRole("radio", { name: "Same-pace converter" }));
    await user.selectOptions(newDistance(), "600");
    await user.type(timeField(), "2:45.0");
    await user.click(screen.getByRole("radio", { name: "Effort percentage" }));
    await user.click(screen.getByRole("button", { name: "Reset" })); // resets only the effort calculator
    expect(screen.getByLabelText("Personal best for this distance")).toHaveValue("");
    await user.click(screen.getByRole("radio", { name: "Same-pace converter" }));
    expect(timeField()).toHaveValue("2:45.0");
    expect(equivalent()).toHaveTextContent("2:03.8");
  });

  it("keeps what was typed, and the tab, when you switch sections and come back", async () => {
    const user = await openConverter();
    await user.selectOptions(newDistance(), "600");
    await user.type(timeField(), "2:45.0");
    await user.click(screen.getByRole("button", { name: "Explore a Course" }));
    await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
    expect(screen.getByRole("radio", { name: "Same-pace converter" })).toBeChecked();
    expect(timeField()).toHaveValue("2:45.0");
    expect(equivalent()).toHaveTextContent("2:03.8");
  });

  it("saves nothing: no storage is written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const user = await openConverter();
    await user.type(timeField(), "2:45.0");
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
