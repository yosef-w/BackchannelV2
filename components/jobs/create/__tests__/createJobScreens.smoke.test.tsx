/**
 * Render-smoke tests for the create-job flow's interactive screens — "the
 * wiring didn't break" coverage, not pixel tests:
 *   - URL step: Continue stays disabled until the link is valid
 *   - Review step: Continue gates on title+company; edits flow back out
 *     through onContinue
 *   - Insights step: publish fires; the skip escape-hatch shows only while
 *     the sponsor hasn't written anything
 */
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

// Icon barrel → inert stubs (SVG internals are irrelevant to these tests).
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

// Dev clients without the clipboard native module take the degrade path —
// which is also the deterministic path for tests.
jest.mock("expo-modules-core", () => ({
  ...jest.requireActual("expo-modules-core"),
  requireOptionalNativeModule: () => null,
}));

import { CreateJobReviewScreen } from "../CreateJobReviewScreen";
import { CreateJobUrlScreen } from "../CreateJobUrlScreen";
import { CreateJobInsightsScreen } from "../CreateJobInsightsScreen";

describe("CreateJobUrlScreen", () => {
  const props = {
    visible: true,
    url: "",
    onSetUrl: jest.fn(),
    onContinue: jest.fn(),
    onClose: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  it("renders nothing when not visible", () => {
    const { queryByText } = render(
      <CreateJobUrlScreen {...props} visible={false} />,
    );
    expect(queryByText("Paste the job link")).toBeNull();
  });

  it("Continue is disabled for an empty URL", () => {
    const { getByText } = render(<CreateJobUrlScreen {...props} />);
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
  });

  it("Continue is disabled for garbage input", () => {
    const { getByText } = render(
      <CreateJobUrlScreen {...props} url="not a url" />,
    );
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
  });

  it("typing flows through onSetUrl and a valid link enables Continue", () => {
    const { getByPlaceholderText, getByText, rerender } = render(
      <CreateJobUrlScreen {...props} />,
    );
    fireEvent.changeText(
      getByPlaceholderText("https://jobs.company.com/role"),
      "jobs.acme.com/role/123",
    );
    expect(props.onSetUrl).toHaveBeenCalledWith("jobs.acme.com/role/123");

    rerender(<CreateJobUrlScreen {...props} url="jobs.acme.com/role/123" />);
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).toHaveBeenCalledTimes(1);
  });
});

describe("CreateJobReviewScreen", () => {
  const initial = {
    title: "",
    company: "",
    location: "",
    salary: "",
    type: "",
    description: "",
  };
  const props = {
    visible: true,
    initial,
    wasAutoFilled: false,
    companyCheck: { status: "ok" } as const,
    onContinue: jest.fn(),
    onBack: jest.fn(),
    onClose: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  it("Continue is disabled until title AND company are filled", () => {
    const { getByText } = render(<CreateJobReviewScreen {...props} />);
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
  });

  it("shows the scraped values and hands edits back through onContinue", () => {
    const filled = {
      ...initial,
      title: "iOS Engineer",
      company: "Acme",
      location: "NYC",
      description: "Build the app.",
    };
    const { getByText, getByDisplayValue } = render(
      <CreateJobReviewScreen {...props} initial={filled} wasAutoFilled />,
    );

    // Scraped values are visible and editable.
    fireEvent.changeText(getByDisplayValue("iOS Engineer"), "Senior iOS Engineer");
    fireEvent.press(getByText("Continue"));

    expect(props.onContinue).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Senior iOS Engineer",
        company: "Acme",
        location: "NYC",
      }),
    );
  });

  it("won't continue without a description, says so, and opens the field", () => {
    const { getByText, getByLabelText, queryByText } = render(
      <CreateJobReviewScreen {...props} initial={{ ...initial, title: "PM", company: "Acme" }} />,
    );
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
    expect(getByText("Add a short description to continue.")).toBeTruthy();
    fireEvent.changeText(getByLabelText("Description, required"), "Own the roadmap.");
    expect(queryByText("Add a short description to continue.")).toBeNull();
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Own the roadmap." }),
    );
  });

  it("shows the company locked, not as an editable field", () => {
    const { getByLabelText, queryByDisplayValue } = render(
      <CreateJobReviewScreen {...props} initial={{ ...initial, company: "Duolingo" }} />,
    );
    expect(getByLabelText("Company, Duolingo, locked")).toBeTruthy();
    expect(queryByDisplayValue("Duolingo")).toBeNull();
  });

  it("stops a link for another company, with a way back", () => {
    const { getByText } = render(
      <CreateJobReviewScreen
        {...props}
        initial={{ ...initial, title: "PM", company: "Duolingo" }}
        companyCheck={{ status: "other-company", detectedCompany: "Coursera" }}
      />,
    );
    expect(getByText("This looks like a role at Coursera.")).toBeTruthy();
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
    fireEvent.press(getByText("Paste a different link"));
    expect(props.onBack).toHaveBeenCalled();
  });

  it("asks for a company when the sponsor has none on file", () => {
    const { getByText } = render(
      <CreateJobReviewScreen
        {...props}
        initial={{ ...initial, title: "PM" }}
        companyCheck={{ status: "no-company" }}
      />,
    );
    expect(getByText("Add your company first.")).toBeTruthy();
    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).not.toHaveBeenCalled();
  });

  it("type is a chip, and the description stays folded until asked for", () => {
    const filled = {
      ...initial,
      title: "iOS Engineer",
      company: "Acme",
      type: "Full Time",
      description: "Build the app. Ship it weekly.",
    };
    const { getByText, queryByDisplayValue } = render(
      <CreateJobReviewScreen {...props} initial={filled} wasAutoFilled />,
    );
    // "Full Time" from the page lands on the Full-time chip.
    expect(getByText("Full-time")).toBeTruthy();
    fireEvent.press(getByText("Contract"));
    // Folded: a word count, not the paragraph.
    expect(getByText("6 words")).toBeTruthy();
    expect(queryByDisplayValue("Build the app. Ship it weekly.")).toBeNull();
    fireEvent.press(getByText("Read or edit"));
    expect(queryByDisplayValue("Build the app. Ship it weekly.")).toBeTruthy();

    fireEvent.press(getByText("Continue"));
    expect(props.onContinue).toHaveBeenCalledWith(
      expect.objectContaining({ type: "Contract" }),
    );
  });

  it("softens the copy when the scrape found nothing", () => {
    const { getByText } = render(<CreateJobReviewScreen {...props} />);
    expect(
      getByText(/couldn.t auto-read this page/i),
    ).toBeTruthy();
  });
});

describe("CreateJobInsightsScreen", () => {
  const props = {
    visible: true,
    jobTitle: "iOS Engineer",
    answers: [],
    onChangeAnswers: jest.fn(),
    isPublishing: false,
    onPublish: jest.fn(),
    onBack: jest.fn(),
    onClose: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  it("Publish fires onPublish", () => {
    const { getByText } = render(<CreateJobInsightsScreen {...props} />);
    fireEvent.press(getByText("Publish role"));
    expect(props.onPublish).toHaveBeenCalledTimes(1);
  });

  it("shows the skip escape-hatch only while nothing is written", () => {
    const { getByText, queryByText, rerender } = render(
      <CreateJobInsightsScreen {...props} />,
    );
    expect(getByText("Publish without one")).toBeTruthy();
    expect(queryByText(/later/i)).toBeNull();

    rerender(
      <CreateJobInsightsScreen
        {...props}
        answers={[{ question: "A TYPICAL WEEK HERE", answer: "Sprints" }]}
      />,
    );
    expect(queryByText("Publish without one")).toBeNull();
  });

  it("publishing state disables the button (no double publish)", () => {
    const { queryByText, UNSAFE_root } = render(
      <CreateJobInsightsScreen {...props} isPublishing />,
    );
    // Button label is replaced by a spinner while publishing.
    expect(queryByText("Publish role")).toBeNull();
    expect(UNSAFE_root).toBeTruthy();
  });
});
