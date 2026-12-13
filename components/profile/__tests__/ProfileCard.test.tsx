import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ProfileCardHero } from "../ProfileCardHero";
import { ProfileNextStep } from "../ProfileNextStep";
import { ProfileSection, PromptItem, SectionGap } from "../ProfileSections";
import { stepCopy } from "../profileSteps";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  GOOGLE_PLACES_API_KEY: "",
}));
jest.mock("../PhotoFramingGuide", () => ({ PhotoFramingGuide: () => null }));
jest.mock("../../ui/PlacesAutocomplete", () => ({ PlacesAutocomplete: () => null }));

const hero = {
  name: "Maya Chen",
  photoUrl: null,
  roleLine: "Product designer",
  location: "",
  bio: "",
  chips: [],
  audience: "sponsors" as const,
  progress: { done: 5, total: 11 },
  onPhoto: jest.fn(),
  onBasics: jest.fn(),
  onLocation: jest.fn(),
  onBio: jest.fn(),
  onChips: jest.fn(),
  onPreview: jest.fn(),
};

describe("ProfileCardHero", () => {
  it("shows gaps as tappable invitations and one progress figure", () => {
    const { getByText } = render(<ProfileCardHero {...hero} />);
    expect(getByText("5 of 11 done")).toBeTruthy();
    fireEvent.press(getByText(/Add where you're based/));
    expect(hero.onLocation).toHaveBeenCalled();
    fireEvent.press(getByText(/Add a two-line bio/));
    expect(hero.onBio).toHaveBeenCalled();
  });

  it("shows the bio in the quote box, and taps through to edit it", () => {
    const { getByText } = render(<ProfileCardHero {...hero} bio="I refer people I'd hire." />);
    fireEvent.press(getByText("\u201CI refer people I'd hire.\u201D"));
    expect(hero.onBio).toHaveBeenCalled();
  });

  it("drops the progress bar once every part is filled", () => {
    const { getByText, getByLabelText, queryByText, queryByRole } = render(
      <ProfileCardHero
        {...hero}
        location="Brooklyn, NY"
        bio="Designer."
        chips={["Figma"]}
        progress={{ done: 11, total: 11 }}
      />,
    );
    expect(getByLabelText(/see this card\.$/)).toBeTruthy();
    expect(getByText("Ready")).toBeTruthy();
    expect(queryByRole("progressbar")).toBeNull();
    expect(queryByText(/Add where/)).toBeNull();
  });
});

describe("ProfileSections", () => {
  it("shows what's there, with one Edit, and a dashed gap for what's missing", () => {
    const onEdit = jest.fn();
    const onGap = jest.fn();
    const { getByText, getByLabelText } = render(
      <ProfileSection title="Prompts" meta="1 of 3" metaMissing onEdit={onEdit}>
        <PromptItem question="What I look for" answer="People who explain why." onPress={onEdit} />
        <SectionGap text="+ Answer two prompts." onPress={onGap} />
      </ProfileSection>,
    );
    expect(getByText("1 of 3")).toBeTruthy();
    expect(getByText("\u201CPeople who explain why.\u201D")).toBeTruthy();
    fireEvent.press(getByLabelText("Edit prompts"));
    expect(onEdit).toHaveBeenCalled();
    fireEvent.press(getByText("+ Answer two prompts."));
    expect(onGap).toHaveBeenCalled();
  });
});

const step = {
  role: "applicant" as const,
  remaining: 3,
  onAction: jest.fn(),
  onSaveBio: jest.fn(() => Promise.resolve()),
  onSaveCity: jest.fn(() => Promise.resolve()),
  onNotNow: jest.fn(),
};

describe("ProfileNextStep", () => {
  it("finishes the bio in place with the editable starter", async () => {
    const { getByLabelText, getByText } = render(
      <ProfileNextStep {...step} kind="bio" copy={stepCopy("bio", "applicant")} bioDraft="Designer." />,
    );
    fireEvent.changeText(getByLabelText("Bio"), "Designer at Stripe.");
    await act(async () => {
      fireEvent.press(getByText("Save bio"));
    });
    expect(step.onSaveBio).toHaveBeenCalledWith("Designer at Stripe.");
  });

  it("saves a typed city when Places isn't available", async () => {
    const { getByLabelText, getByText } = render(
      <ProfileNextStep {...step} kind="city" copy={stepCopy("city", "applicant")} />,
    );
    fireEvent.changeText(getByLabelText("City"), "Austin, TX");
    await act(async () => {
      fireEvent.press(getByText("Save"));
    });
    expect(step.onSaveCity).toHaveBeenCalledWith("Austin, TX");
  });

  it("offers Not now only when another step is waiting", () => {
    const copy = stepCopy("prompts", "applicant");
    const { getByText, rerender, queryByText } = render(
      <ProfileNextStep {...step} kind="prompts" copy={copy} />,
    );
    fireEvent.press(getByText("Not now"));
    expect(step.onNotNow).toHaveBeenCalled();
    rerender(<ProfileNextStep {...step} remaining={1} kind="prompts" copy={copy} />);
    expect(queryByText("Not now")).toBeNull();
  });

  it("the freshness check confirms in one tap", () => {
    const { getByText } = render(
      <ProfileNextStep
        {...step}
        role="sponsor"
        kind="fresh-role"
        remaining={1}
        copy={{ eyebrow: "", headline: "Still Design Lead at Capital One?", facts: "", explain: "" }}
      />,
    );
    expect(getByText("Keep it fresh")).toBeTruthy();
    fireEvent.press(getByText("Yes, still there"));
    expect(step.onAction).toHaveBeenCalledWith("freshConfirm");
  });
});
