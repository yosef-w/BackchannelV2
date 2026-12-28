import { ApiError } from "@/lib/apiError";

jest.mock("@/lib/api", () => ({ createJobFromUrl: jest.fn(), getMyJobs: jest.fn() }));
import { createJobFromUrl, getMyJobs } from "@/lib/api";
import { publishRole } from "../publishRole";

const create = createJobFromUrl as jest.Mock;
const mine = getMyJobs as jest.Mock;
const payload = (url: string) => ({
  url,
  structured: { title: "PM" },
  rawText: "",
  insights: { dayToDay: "", teamCulture: "", idealCandidate: "", insiderInsights: "" },
});
const row = (id: string, url: string, active = true) => ({ JOB_ID: id, URL: url, IS_ACTIVE: active });
const dropped = () => Object.assign(new Error("Can't reach the server"), { name: "NetworkError" });
const run = async <T,>(p: Promise<T>) => {
  p.catch(() => {});
  await jest.advanceTimersByTimeAsync(2000);
  return p;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
});
afterEach(() => jest.useRealTimers());

it("a lost answer for a role that was created counts as published", async () => {
  create.mockRejectedValue(dropped());
  mine.mockResolvedValue({ jobs: [row("old", "https://a.co/1"), row("new", "https://a.co/1")] });
  await expect(run(publishRole(payload("https://a.co/1"), new Set(["old"])))).resolves.toEqual({
    status: "published",
    jobId: "new",
  });
});

it("doesn't take a role they already had, or a stopped one, for the new one", async () => {
  create.mockRejectedValue(new ApiError("x", 504, true));
  mine.mockResolvedValue({ jobs: [row("old", "https://a.co/2"), row("off", "https://a.co/2", false)] });
  await expect(run(publishRole(payload("https://a.co/2"), new Set(["old"])))).resolves.toEqual({
    status: "unconfirmed",
  });
});

it("after an unknown outcome, the next try looks before it posts again", async () => {
  create.mockRejectedValueOnce(dropped());
  mine.mockRejectedValueOnce(dropped());
  const url = "https://a.co/3";
  expect(await run(publishRole(payload(url), new Set()))).toEqual({ status: "unconfirmed" });
  // The roles list has refreshed since, so the new role is "known" by now.
  mine.mockResolvedValue({ jobs: [row("new", url)] });
  expect(await run(publishRole(payload(url), new Set(["new"])))).toEqual({
    status: "published",
    jobId: "new",
  });
  expect(create).toHaveBeenCalledTimes(1);
});

it("posts again once it's known the first try never landed", async () => {
  const url = "https://a.co/4";
  create.mockRejectedValueOnce(dropped()).mockResolvedValueOnce({ job_id: "n", source: "structured" });
  mine.mockResolvedValue({ jobs: [] });
  expect(await run(publishRole(payload(url), new Set()))).toEqual({ status: "unconfirmed" });
  expect(await run(publishRole(payload(url), new Set()))).toMatchObject({ status: "published", jobId: "n" });
});

it("one link is never posted twice at once", async () => {
  const url = "https://a.co/5";
  let done: (v: unknown) => void = () => {};
  create.mockReturnValue(new Promise((r) => (done = r)));
  const first = publishRole(payload(url), new Set());
  expect(await publishRole(payload(url), new Set())).toEqual({ status: "busy" });
  done({ job_id: "n" });
  expect(await first).toMatchObject({ status: "published" });
  expect(create).toHaveBeenCalledTimes(1);
});

it("a refusal is a failure, with no second look", async () => {
  create.mockRejectedValue(new ApiError("You can only post at your own company", 403));
  await expect(run(publishRole(payload("https://a.co/6"), new Set()))).rejects.toThrow("your own company");
  expect(mine).not.toHaveBeenCalled();
});

it("with their roles not loaded, only a role newer than the try counts", async () => {
  create.mockRejectedValue(dropped());
  const old = { ...row("old", "https://a.co/9"), CREATED_AT: new Date(Date.now() - 86_400_000).toISOString() };
  mine.mockResolvedValue({ jobs: [old] });
  expect(await run(publishRole(payload("https://a.co/9"), null))).toEqual({ status: "unconfirmed" });
  const fresh = { ...row("new", "https://a.co/9"), CREATED_AT: new Date().toISOString() };
  mine.mockResolvedValue({ jobs: [old, fresh] });
  expect(await run(publishRole(payload("https://a.co/9"), null))).toEqual({ status: "published", jobId: "new" });
});
