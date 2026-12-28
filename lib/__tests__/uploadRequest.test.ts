/**
 * Uploads against Expo's REAL fetch and FormData patch. The old tests mocked
 * fetch, so they stayed green while every photo and résumé upload failed.
 */
import { installFormDataPatch } from "expo/src/winter/FormData";
import { convertFormDataAsync } from "expo/src/winter/fetch/convertFormData";
import { sendRequest, toFriendlyNetworkError } from "../uploadRequest";

class FakeXhr {
  static last: FakeXhr;
  status = 0;
  responseText = "";
  headers: Record<string, string> = {};
  sent: unknown;
  method = "";
  onload: () => void = () => {};
  onerror: () => void = () => {};
  onabort: () => void = () => {};
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string) {
    this.method = method;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(body: unknown) {
    this.sent = body;
  }
  abort() {
    this.onabort();
  }
}

const RNFormData = jest.requireActual(
  "react-native/Libraries/Network/FormData",
).default;
const realForm = global.FormData;
const realXhr = global.XMLHttpRequest;
const realFetch = global.fetch;

const photoForm = () => {
  const form = new FormData();
  form.append("image", {
    uri: "file:///photo.jpg",
    name: "photo.jpg",
    type: "image/jpeg",
  } as unknown as Blob);
  return form;
};

beforeEach(() => {
  installFormDataPatch(RNFormData);
  global.FormData = RNFormData;
  global.XMLHttpRequest = FakeXhr as never;
  global.fetch = jest.fn();
});
afterEach(() => {
  global.FormData = realForm;
  global.XMLHttpRequest = realXhr;
  global.fetch = realFetch;
});

it("Expo's fetch still can't send a file part (why uploads avoid it)", async () => {
  const part = { uri: "file:///photo.jpg", name: "p.jpg", type: "image/jpeg" };
  const form = { entries: () => [["image", part]] } as unknown as FormData;
  await expect(convertFormDataAsync(form)).rejects.toThrow(
    "Unsupported FormDataPart",
  );
});

it("sends a photo through XMLHttpRequest, file part intact", async () => {
  const form = photoForm();
  const pending = sendRequest("https://x/api/upload/image/", {
    method: "POST",
    body: form,
    headers: { Authorization: "Bearer t" },
  });
  const xhr = FakeXhr.last;
  expect(global.fetch).not.toHaveBeenCalled();
  expect(xhr.method).toBe("POST");
  expect(xhr.headers).toEqual({ Authorization: "Bearer t" });
  // What React Native's networking reads to stream the file from disk.
  expect((xhr.sent as { getParts(): unknown[] }).getParts()).toEqual([
    expect.objectContaining({ uri: "file:///photo.jpg", fieldName: "image" }),
  ]);
  xhr.status = 200;
  xhr.responseText = '{"cdn_url":"u"}';
  xhr.onload();
  const res = await pending;
  expect(res.ok).toBe(true);
  expect(await res.json()).toEqual({ cdn_url: "u" });
});

it("reports a server rejection, a dropped connection and a cancel", async () => {
  const rejected = sendRequest("u", { method: "POST", body: photoForm() });
  FakeXhr.last.status = 413;
  FakeXhr.last.responseText = "too big";
  FakeXhr.last.onload();
  expect(await rejected).toMatchObject({ ok: false, status: 413 });

  const dropped = sendRequest("u", { method: "POST", body: photoForm() });
  FakeXhr.last.onerror();
  await expect(dropped).rejects.toThrow("Network request failed");

  const controller = new AbortController();
  const cancelled = sendRequest("u", {
    method: "POST",
    body: photoForm(),
    signal: controller.signal,
  });
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
});

it("JSON requests still use fetch", () => {
  sendRequest("u", { method: "POST", body: "{}" });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it("network errors read like sentences; a caller's cancel is untouched", () => {
  const raw = new TypeError("fetch failed: The Internet connection…");
  expect(toFriendlyNetworkError(raw, false)).toMatchObject({
    name: "NetworkError",
    cause: raw,
    message: expect.stringContaining("offline"),
  });
  const abort = Object.assign(new Error("Aborted"), { name: "AbortError" });
  expect(toFriendlyNetworkError(abort, false)).toBe(abort);
  expect(toFriendlyNetworkError(abort, true)).toMatchObject({
    message: expect.stringContaining("too long"),
  });
});
