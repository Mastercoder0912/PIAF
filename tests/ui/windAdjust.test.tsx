// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import "./setup";

type User = ReturnType<typeof userEvent.setup>;

vi.mock("../../src/components/CourseMap", () => ({ CourseMap: () => <div data-testid="map-stub" /> }));

const fetchMock = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new TypeError("no network in this test"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const hour = (time: string, mph: number, degree: number, dir: string, gust: number | null = null) => ({
  time, tempC: 5, tempF: 41, humidity: 70, condition: "Partly cloudy", windMph: mph, windKph: mph * 1.609, windDegree: degree, windDir: dir,
  gustMph: gust, gustKph: gust === null ? null : gust * 1.609,
});
const FORECAST = (gust: number | null = null) => ({
  place: "Nashville, Tennessee",
  date: "2026-12-07",
  hours: ["06:00", "07:00", "08:00", "09:00", "10:00"].map((t) => hour(t, 10, 90, "E", gust)),
});

async function typeInto(user: User, box: HTMLElement, text: string) {
  await user.clear(box);
  if (text) await user.type(box, text);
}

async function calculate5K(user: User) {
  await typeInto(user, screen.getByLabelText("Distance"), "5");
  await typeInto(user, screen.getByLabelText("Expected completion time"), "20:00");
  await user.click(screen.getByRole("button", { name: "Calculate" }));
}

const card = () => screen.getByRole("region", { name: /Weather-adjusted pacing/ });
const racePacerTable = () => screen.getAllByRole("table")[0]!;

async function start(): Promise<User> {
  render(<App />);
  const user = userEvent.setup();
  await calculate5K(user);
  return user;
}

async function switchOn(user: User) {
  await user.click(within(card()).getByRole("checkbox", { name: "Adjust for wind" }));
}

async function manualEast(user: User, speed = "10", from = "E") {
  await user.click(within(card()).getByRole("radio", { name: "Enter manually" }));
  await typeInto(user, within(card()).getByLabelText("Wind speed (mph)"), speed);
  await typeInto(user, within(card()).getByLabelText("Wind coming from"), from);
}

async function chooseDirection(user: User, option: RegExp | string, bearing?: string) {
  await user.selectOptions(within(card()).getByLabelText("Course direction"), within(card()).getByRole("option", { name: option }));
  if (bearing !== undefined) await typeInto(user, within(card()).getByLabelText(/Direction the athlete runs|Outbound direction/), bearing);
}

async function loadForecast(user: User, over: { place?: string; date?: string; start?: string } = {}) {
  await typeInto(user, within(card()).getByLabelText("Race place"), over.place ?? "Nashville");
  fireEvent.change(within(card()).getByLabelText("Race date"), { target: { value: over.date ?? "2026-12-07" } });
  await typeInto(user, within(card()).getByLabelText("Start time"), over.start ?? "7:00 AM");
  await user.click(within(card()).getByRole("button", { name: /Get forecast|Update forecast/ }));
}

describe("off by default", () => {
  it("is switched off, shows no estimate, and makes no request", async () => {
    await start();
    const checkbox = within(card()).getByRole("checkbox", { name: "Adjust for wind" });
    expect(checkbox).not.toBeChecked();
    expect(within(card()).queryByRole("table")).not.toBeInTheDocument();
    expect(within(card()).queryByLabelText("Race place")).not.toBeInTheDocument();
    expect(card()).toHaveTextContent(/never change/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the Race Pacer results are identical with the feature off, on, and off again", async () => {
    const user = await start();
    const before = racePacerTable().textContent;
    const resultsBefore = racePacerTable().closest("section")!.textContent;
    await switchOn(user);
    await manualEast(user);
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getByTestId("wind-effect")).toHaveTextContent("Headwind");
    expect(racePacerTable().textContent).toBe(before);
    expect(racePacerTable().closest("section")!.textContent).toBe(resultsBefore);
    await switchOn(user); // off again
    expect(racePacerTable().textContent).toBe(before);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(racePacerTable().closest("section")!.textContent).toBe(resultsBefore);
  });
});

describe("manual weather", () => {
  it("shows original and adjusted side by side, labelled as entered by the coach", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user);
    await chooseDirection(user, /One direction/, "90");

    const c = within(card());
    expect(c.getByTestId("wind-basis")).toHaveTextContent("Based on weather you entered");
    expect(c.getByTestId("wind-effect")).toHaveTextContent("Headwind");
    expect(c.getByTestId("wind-original-pace")).toHaveTextContent("6:26 /mi");
    // 5 km in 20:00, 10 mph from the east, running east: +51.4 s (independent Python reference: 51.43).
    expect(c.getByTestId("wind-impact")).toHaveTextContent(/^\+51\.4 s/);
    expect(c.getByTestId("wind-summary")).toHaveTextContent("Entered by you");
    expect(c.getByTestId("wind-summary")).toHaveTextContent("10 mph from E (90°), blowing toward W");
    expect(c.getByTestId("wind-range")).toHaveTextContent(/Plausible range: about \d+ seconds to 1 min \d+ s slower/);
    const table = c.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(5); // header + miles 1, 2, 3 + finish
    // The original target column equals the Race Pacer's own times.
    const originals = within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);
    const racePacerRows = within(racePacerTable()).getAllByRole("row").slice(1);
    expect(originals).toEqual(["6:26.2", "12:52.5", "19:18.7", "20:00.0"]);
    originals.forEach((time, i) => expect(racePacerRows[i]!.textContent).toContain(time!));
  });

  it("a tailwind is faster and says so in plain words", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user, "10", "W");
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getByTestId("wind-effect")).toHaveTextContent("Tailwind");
    expect(within(card()).getByTestId("wind-impact")).toHaveTextContent(/^-\d+\.\d s · About \d+ seconds faster/);
  });

  it("a crosswind is reported as a crosswind", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user, "10", "N");
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getByTestId("wind-effect")).toHaveTextContent("Crosswind");
  });

  it("an out-and-back is mixed, with a head leg and a tail leg", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user);
    await chooseDirection(user, /Out and back/, "90");
    expect(within(card()).getByTestId("wind-effect")).toHaveTextContent("Mixed");
    const effects = within(card()).getAllByTestId("effect-cell").map((c) => c.textContent);
    expect(effects[0]).toBe("Headwind");
    expect(effects[effects.length - 1]).toBe("Tailwind");
  });

  it("gusts appear as a separate worst-case line, not in the estimate", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user);
    await typeInto(user, within(card()).getByLabelText("Gusts (mph, optional)"), "20");
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getByTestId("wind-gust")).toHaveTextContent(/gust speed the whole way/);
    expect(within(card()).getByTestId("wind-impact")).toHaveTextContent(/^\+51\.4 s/);
  });

  it("bad entries are flagged on their fields and nothing is estimated", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user, "windy", "up");
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getAllByRole("alert").length).toBeGreaterThanOrEqual(2);
    expect(within(card()).queryByTestId("wind-impact")).not.toBeInTheDocument();
    expect(within(card()).getByTestId("wind-unavailable")).toHaveTextContent(/highlighted/);
  });
});

describe("direction unknown", () => {
  it("shows the wind but applies no adjustment, and explains", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user);
    const c = within(card());
    expect(c.getByTestId("wind-summary")).toHaveTextContent("10 mph from E");
    expect(c.queryByTestId("wind-impact")).not.toBeInTheDocument();
    expect(c.queryByRole("table")).not.toBeInTheDocument();
    expect(c.getByTestId("wind-unavailable")).toHaveTextContent(/no adjustment is made/);
  });

  it("an unreadable typed direction is flagged, never guessed", async () => {
    const user = await start();
    await switchOn(user);
    await manualEast(user);
    await chooseDirection(user, /One direction/, "sideways");
    expect(within(card()).getByRole("alert")).toHaveTextContent(/compass point/);
    expect(within(card()).queryByTestId("wind-impact")).not.toBeInTheDocument();
  });
});

describe("no race calculated yet", () => {
  it("asks for one first", async () => {
    render(<App />);
    const user = userEvent.setup();
    await switchOn(user);
    expect(within(card()).getByTestId("wind-unavailable")).toBeInTheDocument();
    await manualEast(user);
    expect(within(card()).getByTestId("wind-unavailable")).toHaveTextContent(/Calculate a race first/);
  });
});

describe("forecast weather", () => {
  it("asks our own endpoint for the race date's forecast and labels the result as forecast data", async () => {
    fetchMock.mockResolvedValue(json(FORECAST(18)));
    const user = await start();
    await switchOn(user);
    await loadForecast(user);
    await chooseDirection(user, /One direction/, "90");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("/api/forecast?q=nashville&date=2026-12-07");
    const c = within(card());
    expect(await c.findByTestId("wind-summary")).toHaveTextContent("Forecast data");
    expect(c.getByTestId("wind-summary")).toHaveTextContent("Nashville, Tennessee, 2026-12-07");
    expect(c.getByTestId("wind-summary")).toHaveTextContent("41 °F · 70% humidity · Partly cloudy");
    expect(c.getByTestId("wind-basis")).toHaveTextContent("Based on forecast data");
    expect(c.getByTestId("wind-effect")).toHaveTextContent("Headwind");
    expect(c.getByTestId("wind-gust")).toBeInTheDocument();
    // Never the current-weather endpoint.
    for (const call of fetchMock.mock.calls) expect(String(call[0])).not.toMatch(/api\/weather/);
  });

  it("explains an unavailable forecast, keeps the original targets, and does not use any other weather", async () => {
    fetchMock.mockResolvedValue(json({ error: "out_of_range" }, 422));
    const user = await start();
    const before = racePacerTable().textContent;
    await switchOn(user);
    await loadForecast(user, { date: "2026-12-19" });
    await chooseDirection(user, /One direction/, "90");
    const c = within(card());
    expect(await c.findByTestId("wind-weather-message")).toHaveTextContent(/isn't available for that date/);
    expect(c.getByTestId("wind-unavailable")).toBeInTheDocument();
    expect(c.queryByTestId("wind-summary")).not.toBeInTheDocument();
    expect(c.queryByRole("table")).not.toBeInTheDocument();
    expect(racePacerTable().textContent).toBe(before);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an offline or failed request is explained and can be retried with Refresh", async () => {
    const user = await start();
    await switchOn(user);
    await loadForecast(user); // network rejected by default
    expect(await within(card()).findByTestId("wind-weather-message")).toHaveTextContent(/couldn't be retrieved/);
    fetchMock.mockResolvedValue(json(FORECAST()));
    await user.click(within(card()).getByRole("button", { name: "Refresh" }));
    expect(await within(card()).findByTestId("wind-summary")).toHaveTextContent("Forecast data");
  });

  it("changing the date after loading drops the old forecast instead of silently reusing it", async () => {
    fetchMock.mockResolvedValue(json(FORECAST()));
    const user = await start();
    await switchOn(user);
    await loadForecast(user);
    expect(await within(card()).findByTestId("wind-summary")).toBeInTheDocument();
    fireEvent.change(within(card()).getByLabelText("Race date"), { target: { value: "2026-12-08" } });
    expect(within(card()).queryByTestId("wind-summary")).not.toBeInTheDocument();
    expect(within(card()).getByTestId("wind-weather-message")).toHaveTextContent(/changed/);
  });

  it("pressing Update forecast again reuses the recent answer; Refresh asks again", async () => {
    fetchMock.mockResolvedValue(json(FORECAST()));
    const user = await start();
    await switchOn(user);
    await loadForecast(user);
    await within(card()).findByTestId("wind-summary");
    await user.click(within(card()).getByRole("button", { name: "Update forecast" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.click(within(card()).getByRole("button", { name: "Refresh" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the button waits for a place and a date", async () => {
    const user = await start();
    await switchOn(user);
    expect(within(card()).getByRole("button", { name: "Get forecast" })).toBeDisabled();
    await typeInto(user, within(card()).getByLabelText("Race place"), "Nashville");
    expect(within(card()).getByRole("button", { name: "Get forecast" })).toBeDisabled();
    fireEvent.change(within(card()).getByLabelText("Race date"), { target: { value: "2026-12-07" } });
    expect(within(card()).getByRole("button", { name: "Get forecast" })).toBeEnabled();
  });

  it("switching to manual entry works when the forecast isn't available", async () => {
    fetchMock.mockResolvedValue(json({ error: "unavailable" }, 502));
    const user = await start();
    await switchOn(user);
    await loadForecast(user);
    await manualEast(user);
    await chooseDirection(user, /One direction/, "90");
    expect(within(card()).getByTestId("wind-basis")).toHaveTextContent("weather you entered");
  });
});

describe("the notes explain the model honestly", () => {
  it("states it is an estimate and lists what is not included", async () => {
    const user = await start();
    await switchOn(user);
    const notes = within(card()).getByTestId("wind-notes");
    expect(notes).toHaveTextContent(/Not included: heat and humidity/);
    expect(notes).toHaveTextContent(/FROM/);
    expect(card()).toHaveTextContent(/estimate, not a/);
  });
});
