/**
 * Render-smoke tests for the CheckInStack session engine: card flow, skip,
 * immediate-vs-accumulate submit modes, error handling (card stays open),
 * and the recap exit.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

import { CheckInStack, type StackCardItem } from "../CheckInStack";

// Selecting the terminal stage now confirms via Alert before submitting
// (see CheckInStack's handleSend) — auto-confirm so existing flows that
// pick a terminal stage still proceed past it.
jest.spyOn(Alert, "alert").mockImplementation((_title, _msg, buttons) => {
  const confirm = buttons?.find((b) => b.text === "Confirm");
  confirm?.onPress?.();
});

const STAGES = [
  "Referred",
  "Recruiter Screen",
  "HM Interview",
  "Final Round",
  "Offer",
  "Hired",
] as const;

const items: StackCardItem[] = [
  { id: "r1", heading: "Snowflake", subheading: "Backend Engineer", meta: "via Jordan · 12 days ago", stale: true },
  { id: "r2", heading: "Google", subheading: "iOS Engineer", meta: "via Sam · 3 days ago" },
];

const baseProps = {
  items,
  stages: STAGES,
  terminalLabel: "Didn't move forward",
  recapSubtitle: (n: number) => `${n} updates sent.`,
  onDone: jest.fn(),
};

beforeEach(() => jest.clearAllMocks());

describe("CheckInStack — immediate mode (applicant)", () => {
  it("walks the stack: select stage → send → next card → recap → done", async () => {
    const onSubmitCard = jest.fn().mockResolvedValue(undefined);
    const { getByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={onSubmitCard} />,
    );

    // Card 1 (stale-first ordering is the caller's job; engine renders order given).
    expect(getByText("Snowflake")).toBeTruthy();
    expect(getByText("Needs an update")).toBeTruthy();

    fireEvent.press(getByText("Offer"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });
    expect(onSubmitCard).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1" }),
      expect.objectContaining({ stageIndex: 4, terminal: false }),
    );

    // Card 2 appears after submit.
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
    fireEvent.press(getByText("Hired"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });

    // Recap: both updated, Done exits.
    await waitFor(() => expect(getByText("All caught up")).toBeTruthy());
    expect(getByText("2 updates sent.")).toBeTruthy();
    fireEvent.press(getByText("Done"));
    expect(baseProps.onDone).toHaveBeenCalled();
  });

  it("a failed submit keeps the card open (nothing lost)", async () => {
    const onSubmitCard = jest.fn().mockRejectedValue(new Error("network"));
    const { getByText, queryByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={onSubmitCard} />,
    );
    fireEvent.press(getByText("Offer"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });
    // Still on Snowflake; no recap.
    expect(getByText("Snowflake")).toBeTruthy();
    expect(queryByText("All caught up")).toBeNull();
  });

  it("Send is disabled until a stage is chosen", () => {
    const onSubmitCard = jest.fn();
    const { getByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={onSubmitCard} />,
    );
    fireEvent.press(getByText("Send update"));
    expect(onSubmitCard).not.toHaveBeenCalled();
  });

  it("skipping everything reaches the recap with the skip message", async () => {
    const { getByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={jest.fn()} />,
    );
    fireEvent.press(getByText("Skip"));
    fireEvent.press(getByText("Skip"));
    await waitFor(() => expect(getByText("Nothing updated")).toBeTruthy());
    fireEvent.press(getByText("Done"));
    expect(baseProps.onDone).toHaveBeenCalled();
  });
});

describe("CheckInStack — overview + bulk (scale features)", () => {
  it("overview lists all cards with status and jumps on tap", async () => {
    const { getByText, getByLabelText } = render(
      <CheckInStack {...baseProps} onSubmitCard={jest.fn()} />,
    );
    // Skip Snowflake → now on Google; open the overview.
    fireEvent.press(getByText("Skip"));
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
    fireEvent.press(getByLabelText("See all referrals"));

    expect(getByText("This pass")).toBeTruthy();
    expect(getByText("Skipped")).toBeTruthy(); // Snowflake's row
    expect(getByText("Pending")).toBeTruthy(); // Google's row

    // Jump back to Snowflake's card.
    fireEvent.press(getByText("Snowflake"));
    expect(getByText("Backend Engineer")).toBeTruthy();
  });

  it("bulk action submits every pending card (immediate mode) and reaches the recap", async () => {
    const onSubmitCard = jest.fn().mockResolvedValue(undefined);
    const { getByText, getByLabelText } = render(
      <CheckInStack
        {...baseProps}
        onSubmitCard={onSubmitCard}
        bulkAction={{
          label: (n) => `Mark ${n} remaining as still waiting`,
          stageIndex: 0,
        }}
      />,
    );
    fireEvent.press(getByLabelText("See all referrals"));
    await act(async () => {
      fireEvent.press(getByText("Mark 2 remaining as still waiting"));
    });

    expect(onSubmitCard).toHaveBeenCalledTimes(2);
    expect(onSubmitCard).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1" }),
      expect.objectContaining({ stageIndex: 0, terminal: false }),
    );
    await waitFor(() => expect(getByText("All caught up")).toBeTruthy());
    expect(getByText("2 updates sent.")).toBeTruthy();
  });

  it("skip never downgrades a card already updated this session", async () => {
    const { getByText, getByLabelText } = render(
      <CheckInStack {...baseProps} onSubmitCard={jest.fn().mockResolvedValue(undefined)} />,
    );
    // Update Snowflake to Offer.
    fireEvent.press(getByText("Offer"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
    // Jump back to the already-updated Snowflake and skip it.
    fireEvent.press(getByLabelText("See all referrals"));
    fireEvent.press(getByText("Snowflake"));
    fireEvent.press(getByText("Skip"));
    // Google still pending; finish it, then the recap must show Snowflake
    // as UPDATED (Offer), not skipped.
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
    fireEvent.press(getByText("Hired"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });
    await waitFor(() => expect(getByText("All caught up")).toBeTruthy());
    expect(getByText("Offer")).toBeTruthy();
    expect(getByText("2 updates sent.")).toBeTruthy();
  });
});

describe("CheckInStack — terminal-stage confirmation", () => {
  it("declining the confirmation leaves the card open and unsubmitted", async () => {
    (Alert.alert as jest.Mock).mockImplementationOnce(
      (_title, _msg, buttons) => {
        const cancel = buttons?.find((b: { text?: string }) => b.text === "Cancel");
        cancel?.onPress?.();
      },
    );
    const onSubmitCard = jest.fn().mockResolvedValue(undefined);
    const { getByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={onSubmitCard} />,
    );
    fireEvent.press(getByText("Didn't move forward"));
    fireEvent.press(getByText("Send update"));

    expect(Alert.alert).toHaveBeenCalledWith(
      expect.stringContaining("Didn't move forward"),
      expect.any(String),
      expect.any(Array),
    );
    expect(onSubmitCard).not.toHaveBeenCalled();
    // Still on the same card, selection intact.
    expect(getByText("Snowflake")).toBeTruthy();
  });

  it("confirming submits the terminal stage", async () => {
    const onSubmitCard = jest.fn().mockResolvedValue(undefined);
    const { getByText } = render(
      <CheckInStack {...baseProps} onSubmitCard={onSubmitCard} />,
    );
    fireEvent.press(getByText("Didn't move forward"));
    await act(async () => {
      fireEvent.press(getByText("Send update"));
    });
    // Module-level mock (beforeEach preserves it) auto-presses Confirm.
    expect(onSubmitCard).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1" }),
      expect.objectContaining({ terminal: true }),
    );
  });

  it("never confirms in accumulate mode — the recap is the review step", async () => {
    const onFinalize = jest.fn().mockResolvedValue(undefined);
    (Alert.alert as jest.Mock).mockClear();
    const { getByText } = render(
      <CheckInStack
        {...baseProps}
        terminalLabel="No Longer Active"
        onFinalize={onFinalize}
        finalizeLabel={(n) => `Send ${n} updates`}
      />,
    );
    fireEvent.press(getByText("No Longer Active"));
    fireEvent.press(getByText("Save answer"));

    // No dialog — sponsor mode just records the answer; nothing is
    // submitted until "Send N updates" on the recap.
    expect(Alert.alert).not.toHaveBeenCalled();
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
  });
});

describe("CheckInStack — accumulate mode (sponsor)", () => {
  it("collects answers and finalizes once from the recap", async () => {
    const onFinalize = jest.fn().mockResolvedValue(undefined);
    const { getByText } = render(
      <CheckInStack
        {...baseProps}
        terminalLabel="No Longer Active"
        onFinalize={onFinalize}
        finalizeLabel={(n) => `Send ${n} updates`}
      />,
    );

    fireEvent.press(getByText("Recruiter Screen"));
    await act(async () => {
      fireEvent.press(getByText("Save answer"));
    });
    await waitFor(() => expect(getByText("Google")).toBeTruthy());
    fireEvent.press(getByText("No Longer Active"));
    await act(async () => {
      fireEvent.press(getByText("Save answer"));
    });

    await waitFor(() => expect(getByText("Send 2 updates")).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByText("Send 2 updates"));
    });

    expect(onFinalize).toHaveBeenCalledWith([
      { id: "r1", stageIndex: 1, terminal: false },
      { id: "r2", stageIndex: -1, terminal: true },
    ]);
    expect(baseProps.onDone).toHaveBeenCalled();
  });

  it("a failed finalize stays on the recap", async () => {
    const onFinalize = jest.fn().mockRejectedValue(new Error("500"));
    const { getByText } = render(
      <CheckInStack
        {...baseProps}
        items={[items[0]]}
        onFinalize={onFinalize}
        finalizeLabel={(n) => `Send ${n} updates`}
      />,
    );
    fireEvent.press(getByText("Offer"));
    await act(async () => {
      fireEvent.press(getByText("Save answer"));
    });
    await waitFor(() => expect(getByText("Send 1 updates")).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByText("Send 1 updates"));
    });
    expect(baseProps.onDone).not.toHaveBeenCalled();
    // Still waiting to be sent, so never "All caught up".
    expect(getByText("Ready to send")).toBeTruthy();
  });
});

it("bulk keeps each card at the stage it's already reached", async () => {
  const onSubmitCard = jest.fn().mockResolvedValue(undefined);
  const { getByText, getByLabelText } = render(
    <CheckInStack
      {...baseProps}
      items={[{ ...items[0], currentStageIndex: 3 }, { ...items[1], currentStageIndex: 0 }]}
      onSubmitCard={onSubmitCard}
      bulkAction={{ label: (n) => `Mark ${n}`, stageIndex: 0 }}
    />,
  );
  expect(getByText("Last update: Final Round. Where are things now?")).toBeTruthy();
  fireEvent.press(getByLabelText("See all referrals"));
  await act(async () => {
    fireEvent.press(getByText("Mark 2"));
  });
  expect(onSubmitCard.mock.calls.map(([item, s]) => [item.id, s.stageIndex])).toEqual([
    ["r1", 3],
    ["r2", 0],
  ]);
});

it("a long recap scrolls, and its button stays outside the scroll", async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...items[0], id: `r${i}`, heading: `Co ${i}` }));
  const ui = render(<CheckInStack {...baseProps} items={many} onSubmitCard={jest.fn()} />);
  for (let i = 0; i < many.length; i++) fireEvent.press(ui.getByText("Skip"));
  await waitFor(() => ui.getByText("Nothing updated"));
  const { ScrollView } = jest.requireActual("react-native");
  const scroll = ui.UNSAFE_getByType(ScrollView);
  expect(within(scroll).getByText("Co 29")).toBeTruthy();
  expect(within(scroll).queryByText("Done")).toBeNull();
  expect(ui.getByText("Done")).toBeTruthy();
});

describe("CheckInStack — an interrupted pass", () => {
  it("carries on with the answers already given, and still sends them", async () => {
    const onFinalize = jest.fn().mockResolvedValue(undefined);
    let draft = {};
    const props = {
      ...baseProps,
      onFinalize,
      finalizeLabel: (n: number) => `Send ${n} updates`,
      onDraftChange: (r: object) => {
        draft = r;
      },
    };
    const first = render(<CheckInStack {...props} />);
    fireEvent.press(first.getByText("Offer"));
    await act(async () => {
      fireEvent.press(first.getByText("Save answer"));
    });
    // A tapped notification closes the sheet here.
    first.unmount();
    expect(onFinalize).not.toHaveBeenCalled();

    const again = render(<CheckInStack {...props} draft={draft} />);
    expect(again.getByText("Google")).toBeTruthy();
    fireEvent.press(again.getByText("Hired"));
    await act(async () => {
      fireEvent.press(again.getByText("Save answer"));
    });
    await act(async () => {
      fireEvent.press(again.getByText("Send 2 updates"));
    });
    expect(onFinalize).toHaveBeenCalledWith([
      expect.objectContaining({ id: "r1", stageIndex: 4 }),
      expect.objectContaining({ id: "r2", stageIndex: 5 }),
    ]);
  });
});
