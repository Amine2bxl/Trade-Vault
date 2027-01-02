import { afterEach, expect, test } from "bun:test";
import { isPushServiceEndpoint, sendWebPush } from "../src/backend/push-crypto.server";

const realFetch = globalThis.fetch;
const realKey = process.env.VAPID_PRIVATE_KEY;
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.VAPID_PRIVATE_KEY;
  else process.env.VAPID_PRIVATE_KEY = realKey;
});

test("les services de notification des navigateurs sont acceptés", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/abc",
  ]) {
    expect(isPushServiceEndpoint(url)).toBe(true);
  }
});

test("toute autre adresse est refusée", () => {
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/abc",
    "https://user:pass@fcm.googleapis.com/abc",
    "https://fcm.googleapis.com.example.org/abc",
    "https://evilpush.apple.com/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/abc",
    "file:///etc/passwd",
    "pas une adresse",
  ]) {
    expect(isPushServiceEndpoint(url)).toBe(false);
  }
});

test("un abonnement vers une adresse inconnue est retiré sans être contacté", async () => {
  process.env.VAPID_PRIVATE_KEY = "test";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(null, { status: 201 });
  }) as unknown as typeof fetch;
  const gone: string[] = [];
  const result = await sendWebPush(
    [{ id: "s1", endpoint: "https://127.0.0.1/hook", p256dh: "a", auth: "b" }],
    { title: "t", body: "b", url: "/", icon: "/i.png" },
    async (id) => {
      gone.push(id);
    },
  );
  expect(result).toEqual({ sent: 0, total: 1 });
  expect(calls).toBe(0);
  expect(gone).toEqual(["s1"]);
});
