import { afterReferredStep } from "../referralJourney";

it("the step after Referred follows the reported stage", () => {
  const at = (checkInStage: string | null) =>
    afterReferredStep({ status: "REFERRED", checkInStage });
  expect(at(null)).toMatchObject({ label: "Hiring team review", state: "active" });
  expect(at("HM Interview")).toMatchObject({ label: "HM Interview", state: "active" });
  expect(at("Hired")).toEqual({ label: "Hired", state: "done" });
  expect(at("Didn't move forward")).toEqual({ label: "Didn't move forward", state: "done" });
});
