/** Leaving the city field with typed text saves it instead of dropping it. */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { PlacesAutocomplete } from "../PlacesAutocomplete";

const field = (ui: ReturnType<typeof render>) => ui.getByPlaceholderText("City");
const suggestion = {
  suggestions: [
    {
      placePrediction: {
        placeId: "p1",
        structuredFormat: { mainText: { text: "Austin" }, secondaryText: { text: "TX, USA" } },
      },
    },
  ],
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("commits typed text on blur, once, and nothing when unchanged", () => {
  const onCommitText = jest.fn();
  const ui = render(
    <PlacesAutocomplete mode="city" placeholder="City" initialValue="Austin, TX" onSelect={jest.fn()} onCommitText={onCommitText} />,
  );
  fireEvent(field(ui), "blur");
  expect(onCommitText).not.toHaveBeenCalled();
  fireEvent.changeText(field(ui), "Denver ");
  fireEvent(field(ui), "blur");
  fireEvent(field(ui), "blur");
  expect(onCommitText.mock.calls).toEqual([["Denver"]]);
});

it("puts the saved city back when the field is left empty", () => {
  const onCommitText = jest.fn();
  const ui = render(
    <PlacesAutocomplete mode="city" placeholder="City" initialValue="Austin, TX" onSelect={jest.fn()} onCommitText={onCommitText} />,
  );
  fireEvent.changeText(field(ui), "");
  fireEvent(field(ui), "blur");
  expect(onCommitText).toHaveBeenCalledWith("");
  expect(field(ui).props.value).toBe("Austin, TX");
});

it("a tapped suggestion wins over the half-typed text, even if its details fail", async () => {
  const onCommitText = jest.fn();
  const onSelect = jest.fn();
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => suggestion })
    .mockResolvedValueOnce({ ok: false, status: 500, text: async () => "" }) as never;
  const ui = render(
    <PlacesAutocomplete mode="city" placeholder="City" onSelect={onSelect} onCommitText={onCommitText} />,
  );
  fireEvent.changeText(field(ui), "Aus");
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });
  await act(async () => {
    fireEvent.press(ui.getByText("Austin"));
    fireEvent(field(ui), "blur"); // the keyboard going away
  });
  expect(onSelect).not.toHaveBeenCalled();
  expect(onCommitText.mock.calls).toEqual([["Austin, TX, USA"]]);
});

it("leaving the field again repeats a save that failed, and only then", async () => {
  const onCommitText = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const ui = render(
    <PlacesAutocomplete mode="city" placeholder="City" initialValue="Austin, TX" onSelect={jest.fn()} onCommitText={onCommitText} />,
  );
  fireEvent.changeText(field(ui), "Denver");
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      fireEvent(field(ui), "blur");
    });
  }
  expect(onCommitText.mock.calls).toEqual([["Denver"], ["Denver"]]);
});
