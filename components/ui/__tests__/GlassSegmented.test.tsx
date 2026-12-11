import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { GlassSegmented } from "../GlassSegmented";

jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
}));

describe("GlassSegmented", () => {
  const options = [
    { key: "browse", label: "Browse", count: 12 },
    { key: "sponsored", label: "Sponsoring", count: 3 },
  ] as const;

  it("labels each tab with its count and marks the chosen one selected", () => {
    const { getByRole, getAllByRole } = render(
      <GlassSegmented options={options} value="sponsored" onChange={jest.fn()} />,
    );
    expect(getAllByRole("tab")).toHaveLength(2);
    expect(getByRole("tab", { name: "Sponsoring, 3" }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(getByRole("tab", { name: "Browse, 12" }).props.accessibilityState).toEqual({
      selected: false,
    });
  });

  it("switches on a tap, and ignores a tap on the tab already chosen", () => {
    const onChange = jest.fn();
    const { getByRole } = render(
      <GlassSegmented options={options} value="browse" onChange={onChange} />,
    );
    fireEvent.press(getByRole("tab", { name: "Browse, 12" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.press(getByRole("tab", { name: "Sponsoring, 3" }));
    expect(onChange).toHaveBeenCalledWith("sponsored");
  });
});
