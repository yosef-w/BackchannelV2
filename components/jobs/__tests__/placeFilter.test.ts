import { placeFilter } from "../placeFilter";

it("asks for remote roles by flag, keeping any place typed with it", () => {
  expect(placeFilter("remote")).toEqual({ remote: true });
  expect(placeFilter("Remote, Austin")).toEqual({ remote: true, location: "Austin" });
  expect(placeFilter(" Austin ")).toEqual({ location: "Austin" });
  expect(placeFilter("")).toEqual({});
});
