import { formatPay } from "../pay";

describe("formatPay", () => {
  it.each([
    [150000, 180000, "USD", "$150k–$180k"],
    [150000, 150000, "USD", "$150k"],
    [150100, 149900, "USD", "$150k"],
    [140000, null, "USD", "$140k+"],
    [null, 170000, "USD", "Up to $170k"],
    [0, 170000, "USD", "Up to $170k"],
    [45, 60, "USD", "$45–$60/hr"],
    [17.5, 22.5, "USD", "$17.50–$22.50/hr"],
    [18, null, null, "$18+/hr"],
    [80000, 100000, "EUR", "€80k–€100k"],
    [80000, 100000, "gbp", "£80k–£100k"],
    [80000, 100000, "CAD", "CAD 80k–CAD 100k"],
    [999999, 1500000, "USD", "$1M–$1.5M"],
  ])("%p to %p %s reads %s", (min, max, currency, text) => {
    expect(formatPay(min, max, currency)).toBe(text);
  });

  it.each([
    [null, null],
    [0, 0],
    [undefined, NaN],
  ])("says nothing when there is no pay (%p, %p)", (min, max) => {
    expect(formatPay(min, max, "USD")).toBe("");
  });
});
