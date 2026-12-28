import type { ThreadLike } from "../referralRows";
import { pickConversations } from "../useReferralsActionCount";

jest.mock("@/lib/api", () => ({}));
jest.mock("../../matches/matchesQueries", () => ({}));

const rows = (id: string) => [{ id }] as unknown as ThreadLike[];

describe("pickConversations", () => {
  it("trusts the inbox while its tab is on screen", () => {
    const inbox = { rows: rows("inbox"), updatedAt: 1, live: true };
    expect(pickConversations(inbox, rows("polled"), 2)[0].id).toBe("inbox");
  });
  it("takes the newer copy once the tab is left", () => {
    const inbox = { rows: rows("inbox"), updatedAt: 5, live: false };
    expect(pickConversations(inbox, rows("polled"), 9)[0].id).toBe("polled");
    expect(pickConversations(inbox, rows("polled"), 2)[0].id).toBe("inbox");
  });
  it("handles either one missing", () => {
    expect(pickConversations(null, undefined, 0)).toEqual([]);
    expect(pickConversations(null, rows("polled"), 1)[0].id).toBe("polled");
  });
});
