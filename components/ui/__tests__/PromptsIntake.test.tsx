/** Backing out of "choose a different prompt" keeps the typed answer. */
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { PromptsIntake } from "../PromptsIntake";

jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));

it("returns to the editor with the answer still there", () => {
  const onChange = jest.fn();
  const ui = render(
    <PromptsIntake
      value={[]}
      onChange={onChange}
      min={1}
      categories={[{ title: "Work", prompts: ["Best team", "Proudest win"] }]}
    />,
  );
  fireEvent.press(ui.getByText("Answer a prompt"));
  fireEvent.press(ui.getByText("Best team"));
  fireEvent.changeText(ui.getByPlaceholderText("Share your answer…"), "The crew");
  fireEvent.press(ui.getByText("Choose a different prompt"));
  fireEvent.press(ui.getByLabelText("Close"));
  fireEvent.press(ui.getByText("Save answer"));
  expect(onChange).toHaveBeenCalledWith([{ question: "Best team", answer: "The crew" }]);
});
