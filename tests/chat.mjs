// Run against a disposable local GymConnect database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const gym = randomUUID();
async function request(path, token, body, status = 200) {
  const res = await fetch(
    (process.env.API_URL ?? "http://127.0.0.1:5218") + "/api/" + path,
    {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  assert.equal(res.status, status, path);
  if (res.ok) return res.json();
}
async function account(firstName, city, name = gym) {
  const credentials = {
    email: firstName + gym + "@example.com",
    password: randomUUID(),
  };
  await request("auth/register", null, {
    firstName,
    lastName: "Test",
    ...credentials,
    gym: { name, city, country: "Sverige" },
  });
  const { accessToken: token } = await request("auth/login", null, credentials);
  return { token, ...(await request("user/me", token)) };
}
await request("user/GetAllUsers", null, null, 401);
const a = await account("Anna", "Umeå");
const b = await account("Bo", "umeå", " " + gym.toUpperCase());
const c = await account("Carl", "Lund");
assert.deepEqual(
  (await request("user/Search?query=bo", a.token)).map((u) => u.id),
  [b.id],
);
assert.deepEqual(await request("user/GetAllUsers", c.token), []);
const send = "message/SendMessage";
const read = "message/GetConversation?otherUserId=" + b.id;
await request(
  send,
  c.token,
  { senderId: a.id, receiverId: b.id, content: "hej" },
  403,
);
await request(read + "&userId=" + a.id, c.token, null, 403);
await request(send, a.token, { receiverId: b.id, content: "  " }, 400);
const message = await request(send, a.token, {
  senderId: c.id,
  receiverId: b.id,
  content: "Hej!",
});
assert.equal(message.sender.id, a.id);
assert.equal((await request(read, a.token))[0].id, message.id);
assert.equal(
  (await request("message/GetConversation?otherUserId=" + a.id, b.token))[0].id,
  message.id,
);
console.log("Chat checks passed");
const inbox = (user) => request("user/GetAllUsers", user.token);
const mark = "message/read";
const payload = { senderId: a.id, messageIds: [message.id] };
assert.equal((await inbox(b))[0].unreadCount, 1);
assert.equal((await inbox(a))[0].unreadCount, 0);
await request(mark, c.token, payload, 403);
assert.deepEqual(
  await request(mark, a.token, { ...payload, senderId: b.id }),
  [],
);
assert.equal((await request(read, a.token))[0].readAt, null);
const [receipt] = await request(mark, b.token, payload);
assert.ok(Date.parse(receipt.readAt));
assert.equal((await request(mark, b.token, payload))[0].readAt, receipt.readAt);
assert.equal((await request(read, a.token))[0].readAt, receipt.readAt);
assert.equal((await inbox(b))[0].unreadCount, 0);
const d = await account("Zara", "Umeå");
await request(send, d.token, { receiverId: b.id, content: "Senast" });
const list = await inbox(b);
assert.equal(list[0].id, d.id);
assert.equal(list[0].lastMessage.content, "Senast");
assert.equal(list[1].lastMessage.readAt, receipt.readAt);
console.log("Read receipts, access controls and sorting passed");
