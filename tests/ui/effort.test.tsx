// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import "./setup";

vi.mock("../../src/components/CourseMap", () => ({ CourseMap: () => <div data-testid="map-stub" /> }));

async function openEffort() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
  return user;
}

const distanceGroup = () => screen.getByRole("group", { name: "Race distance" });
const effortGroup = () => screen.getByRole("group", { name: "Effort percentage" });
const pbField = () => screen.getByLabelText("Personal best for this distance");
const target = () => screen.getByTestId("effort-target");
const tableRows = () =>
  within(screen.getByTestId("effort-table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll("th, td")).map((c) => c.textContent));

describe("the Effort Calculator section", () => {
  it("is a fourth section next to the others, and the other sections are still there", async () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Race Pacer",
      "Explore a Course",
      "Compare Courses",
      "Effort Calculator",
    ]);
    const user = userEvent.setup();
    await user.click(within(nav).getByRole("button", { name: "Effort Calculator" }));
    expect(within(nav).getByRole("button", { name: "Effort Calculator" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { name: "Target times for a percentage effort" })).toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: "Race Pacer" }));
    expect(screen.getByRole("form", { name: "Race calculator" })).toBeInTheDocument();
  });

  it("starts on 1600 m and 80% with the personal best empty, and says what is still needed", async () => {
    await openEffort();
    expect(screen.getByRole("radio", { name: "1600 m" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "80%" })).toBeChecked();
    expect(pbField()).toHaveValue("");
    expect(screen.getByTestId("effort-waiting")).toHaveTextContent("Still needed to show the target times: the personal best.");
    expect(pbField()).not.toHaveAttribute("aria-invalid"); // nothing typed yet, so no error
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("the coach's example: 1600 m, 4:30.0, 80% gives 5:37.5 with 1:24.4 at 400 m and 2:48.8 at 800 m", async () => {
    const user = await openEffort();
    await user.type(pbField(), "4:30.0");
    expect(target()).toHaveTextContent("5:37.5");
    expect(tableRows()).toEqual([
      ["200 m", "0:42.2", "0:42.2"],
      ["400 m", "0:42.2", "1:24.4"],
      ["600 m", "0:42.2", "2:06.6"],
      ["800 m", "0:42.2", "2:48.8"],
      ["1000 m", "0:42.2", "3:30.9"],
      ["1200 m", "0:42.2", "4:13.1"],
      ["1400 m", "0:42.2", "4:55.3"],
      ["1600 mFinish", "0:42.2", "5:37.5"],
    ]);
  });

  it("is labelled an estimate and explains the rule in plain words", async () => {
    const user = await openEffort();
    await user.type(pbField(), "4:30.0");
    expect(screen.getByText("Estimate")).toBeInTheDocument();
    expect(screen.getByTestId("effort-explain")).toHaveTextContent("Personal best 4:30.0. 80% of personal-best speed is a time 25% slower than the personal best.");
    expect(screen.getByText(/not a measure of how hard/)).toBeInTheDocument();
  });

  it("recalculates as soon as anything changes, with no Calculate button", async () => {
    const user = await openEffort();
    expect(screen.queryByRole("button", { name: "Calculate" })).not.toBeInTheDocument();
    await user.type(pbField(), "4:30.0");
    await user.click(screen.getByRole("radio", { name: "90%" }));
    expect(target()).toHaveTextContent("5:00.0"); // 270 / 0.9
    await user.click(screen.getByRole("radio", { name: "95%" }));
    expect(target()).toHaveTextContent("4:44.2"); // 284.2105 s
    await user.clear(pbField());
    await user.type(pbField(), "4:00.0");
    expect(target()).toHaveTextContent("4:12.6"); // 240 / 0.95 = 252.63
  });

  it("another distance changes the rows: 5000 m has a row every 1000 m", async () => {
    const user = await openEffort();
    await user.type(pbField(), "20:00");
    await user.click(screen.getByRole("radio", { name: "5000 m" }));
    await user.click(screen.getByRole("radio", { name: "90%" }));
    expect(target()).toHaveTextContent("22:13.3");
    expect(tableRows().map((r) => r[0])).toEqual(["1000 m", "2000 m", "3000 m", "4000 m", "5000 mFinish"]);
    expect(tableRows().map((r) => r[2])).toEqual(["4:26.7", "8:53.3", "13:20.0", "17:46.7", "22:13.3"]);
  });

  it("a custom distance that does not divide evenly still ends at the finish", async () => {
    const user = await openEffort();
    await user.type(pbField(), "4:00.0");
    await user.click(within(distanceGroup()).getByRole("radio", { name: "Custom" }));
    const field = screen.getByLabelText("Distance in meters");
    await user.clear(field);
    await user.type(field, "1500");
    await user.click(within(effortGroup()).getByRole("radio", { name: "95%" }));
    // 240 s / 0.95 = 252.63 s; the last stretch is 100 m of 1500 m = 16.8 s.
    expect(target()).toHaveTextContent("4:12.6");
    expect(tableRows().map((r) => r[0])).toEqual(["200 m", "400 m", "600 m", "800 m", "1000 m", "1200 m", "1400 m", "1500 mFinish"]);
    expect(tableRows()[7]).toEqual(["1500 mFinish", "0:16.8", "4:12.6"]);
  });

  it("choosing Custom keeps the distance that was selected, and a one-tap choice replaces what was typed", async () => {
    const user = await openEffort();
    await user.click(within(distanceGroup()).getByRole("radio", { name: "Custom" }));
    expect(screen.getByLabelText("Distance in meters")).toHaveValue("1600");
    await user.type(screen.getByLabelText("Distance in meters"), "5");
    await user.click(within(distanceGroup()).getByRole("radio", { name: "800 m" }));
    expect(screen.queryByLabelText("Distance in meters")).not.toBeInTheDocument();
    await user.type(pbField(), "2:00.0");
    expect(tableRows()).toHaveLength(4); // 800 m: rows at 200, 400, 600, 800
  });

  it("a custom effort: 82.5, 82.5% and 100 (the same as the personal best)", async () => {
    const user = await openEffort();
    await user.type(pbField(), "4:30.0");
    await user.click(within(effortGroup()).getByRole("radio", { name: "Custom" }));
    const field = screen.getByLabelText("Effort (% of personal-best speed)");
    await user.clear(field);
    await user.type(field, "82.5%");
    expect(target()).toHaveTextContent("5:27.3"); // 270 / 0.825 = 327.27
    await user.clear(field);
    await user.type(field, "100");
    expect(target()).toHaveTextContent("4:30.0");
    expect(screen.getByTestId("effort-explain")).toHaveTextContent("a time the same as the personal best");
  });

  it("shows a clear message under each field that has an invalid value, and no table", async () => {
    const user = await openEffort();
    await user.type(pbField(), "4:75");
    expect(pbField()).toHaveAttribute("aria-invalid", "true");
    expect(pbField()).toHaveAccessibleDescription(/Seconds must be less than 60/);
    expect(screen.getByTestId("effort-waiting")).toHaveTextContent("the personal best");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    await user.click(within(effortGroup()).getByRole("radio", { name: "Custom" }));
    const effort = screen.getByLabelText("Effort (% of personal-best speed)");
    await user.clear(effort);
    await user.type(effort, "120");
    expect(effort).toHaveAccessibleDescription(/at most 100%/);

    await user.click(within(distanceGroup()).getByRole("radio", { name: "Custom" }));
    const distance = screen.getByLabelText("Distance in meters");
    await user.clear(distance);
    await user.type(distance, "abc");
    expect(distance).toHaveAccessibleDescription(/is not a distance/);
    expect(screen.getByTestId("effort-waiting")).toHaveTextContent("the race distance, the personal best, the effort");

    // Fixing them all brings the table back.
    await user.clear(distance);
    await user.type(distance, "800");
    await user.clear(effort);
    await user.type(effort, "80");
    await user.clear(pbField());
    await user.type(pbField(), "2:00.0");
    expect(target()).toHaveTextContent("2:30.0");
    expect(pbField()).not.toHaveAttribute("aria-invalid");
  });

  it("an emptied field is 'still needed', not an error", async () => {
    const user = await openEffort();
    await user.click(within(effortGroup()).getByRole("radio", { name: "Custom" }));
    const effort = screen.getByLabelText("Effort (% of personal-best speed)");
    await user.clear(effort);
    expect(effort).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("effort-waiting")).toHaveTextContent("the personal best, the effort");
  });

  it("Reset puts everything back: 1600 m, 80%, an empty personal best", async () => {
    const user = await openEffort();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled(); // nothing to reset yet
    await user.type(pbField(), "4:30.0");
    await user.click(within(distanceGroup()).getByRole("radio", { name: "3200 m" }));
    await user.click(within(effortGroup()).getByRole("radio", { name: "90%" }));
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(within(distanceGroup()).getByRole("radio", { name: "1600 m" })).toBeChecked();
    expect(within(effortGroup()).getByRole("radio", { name: "80%" })).toBeChecked();
    expect(pbField()).toHaveValue("");
    expect(screen.getByTestId("effort-waiting")).toBeInTheDocument();
  });

  it("keeps what was typed when you switch sections and come back, without touching the Race Pacer", async () => {
    const user = userEvent.setup();
    render(<App />);
    // Set up a race in the Race Pacer first.
    await user.type(screen.getByLabelText("Distance", { exact: true }), "5");
    await user.click(screen.getByRole("radio", { name: "Kilometers" }));
    await user.type(screen.getByLabelText("Expected completion time"), "20:00");
    await user.click(screen.getByRole("button", { name: "Calculate" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    const rowsBefore = within(screen.getByRole("table")).getAllByRole("row").map((r) => r.textContent);

    await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
    await user.type(pbField(), "4:30.0");
    await user.click(screen.getByRole("button", { name: "Explore a Course" }));
    await user.click(screen.getByRole("button", { name: "Effort Calculator" }));
    expect(pbField()).toHaveValue("4:30.0");
    expect(target()).toHaveTextContent("5:37.5");

    await user.click(screen.getByRole("button", { name: "Race Pacer" }));
    expect(within(screen.getByRole("table")).getAllByRole("row").map((r) => r.textContent)).toEqual(rowsBefore);
    expect(screen.getByLabelText("Expected completion time")).toHaveValue("20:00");
  });

  it("keeps nothing outside the page: no storage is written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const user = await openEffort();
    await user.type(pbField(), "4:30.0");
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
