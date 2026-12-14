// Run against a disposable local GymConnect database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const gym = randomUUID();
async function request(path, token, body, status = 200) {
  const res = await fetch("http://127.0.0.1:5218/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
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
