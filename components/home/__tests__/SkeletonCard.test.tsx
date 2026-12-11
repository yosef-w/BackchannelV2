/**
 * SkeletonCard — the Home loading card renders for both sides as one
 * "Loading" progress element (its blocks are decoration).
 */

import { render } from "@testing-library/react-native";
import React from "react";
import { SkeletonCard } from "../SkeletonCard";

describe("SkeletonCard", () => {
  it.each(["sponsor", "applicant"] as const)("renders the %s loading card", (variant) => {
    const r = render(<SkeletonCard variant={variant} />);
    expect(r.getByLabelText("Loading")).toBeTruthy();
    expect(r.getByRole("progressbar")).toBeTruthy();
  });
});
