import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import type { Job } from "@/types/jobs";
import { JobCard } from "../JobCard";
import { SponsoredJobCard } from "../SponsoredJobCard";
import { RoleCardSkeleton } from "../RoleCardSkeleton";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

const job = {
  id: "j1",
  title: "Senior Product Designer",
  company: "Capital One",
  location: "McLean, VA",
  salary: "$150–180K",
  image: "",
  applicants: 12,
  pendingApplicants: 2,
} as unknown as Job;

describe("role cards (My Roles)", () => {
  it("sponsoring card: sentence-case footer, outlined new count, serif applicant figure", () => {
    const onApplicants = jest.fn();
    const { getByText, queryByText } = render(
      <SponsoredJobCard job={job} onApplicantPress={onApplicants} />,
    );
    expect(getByText("12")).toBeTruthy();
    expect(getByText("applicants")).toBeTruthy();
    expect(getByText("2 new")).toBeTruthy();
    expect(queryByText("VIEW APPLICANTS")).toBeNull();
    fireEvent.press(getByText("View applicants"), { stopPropagation: jest.fn() });
    expect(onApplicants).toHaveBeenCalled();
  });

  it("a role nobody has liked yet reads quiet", () => {
    const { getByText } = render(
      <SponsoredJobCard job={{ ...job, applicants: 0, pendingApplicants: 0 } as Job} />,
    );
    expect(getByText("quiet")).toBeTruthy();
  });

  it("browse card offers an outlined Sponsor, then a quiet ✓ Sponsoring", () => {
    const onSponsor = jest.fn();
    const { getByText, rerender } = render(<JobCard job={job} onSponsor={onSponsor} />);
    fireEvent.press(getByText("Sponsor"), { stopPropagation: jest.fn() });
    expect(onSponsor).toHaveBeenCalled();
    rerender(<JobCard job={job} isSponsored />);
    expect(getByText("✓ Sponsoring")).toBeTruthy();
  });

  it("loading draws card-shaped placeholders, announced as loading", () => {
    const { getByLabelText } = render(<RoleCardSkeleton count={2} />);
    expect(getByLabelText("Loading roles")).toBeTruthy();
  });
});
