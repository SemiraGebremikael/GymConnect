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
async function account(firstName, city, name = gym, branch = "Centrum") {
  const credentials = {
    email: firstName + gym + "@example.com",
    password: randomUUID(),
  };
  await request("auth/register", null, {
    firstName,
    lastName: "Test",
    ...credentials,
    gym: { name, branch, city, country: "Sverige" },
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

const change = "user/gym";
const nextGym = randomUUID();
const target = await account("Eva", "Umeå", nextGym);
const confirmed = {
  name: nextGym,
  city: "umeå",
  branch: "Centrum",
  confirmed: true,
};
await request(change, null, confirmed, 401);
await request(change, b.token, { name: nextGym }, 400);
await request(change, b.token, { ...confirmed, name: " " }, 400);
await request(change, b.token, { ...confirmed, name: gym.toUpperCase() }, 400);
const race = await Promise.all(
  [0, 1].map(() =>
    fetch((process.env.API_URL ?? "http://127.0.0.1:5218") + "/api/user/gym", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + b.token,
      },
      body: JSON.stringify(confirmed),
    }),
  ),
);
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
const changed = await request("user/me", b.token);
assert.equal(changed.gym, nextGym);
assert.equal(changed.city, b.city);
assert.equal((await request("user/me", a.token)).gym, gym);
const days = (Date.parse(changed.nextGymChangeAt) - Date.now()) / 86400000;
assert.ok(days > 88 && days <= 92);
await request(change, b.token, { ...confirmed, name: gym }, 409);
await request(read, a.token, null, 403);
assert.deepEqual(
  (await inbox(b)).map((u) => u.id),
  [target.id],
);
console.log("Gym changes, confirmation, isolation and concurrency passed");
const newBranch = randomUUID();
const created = await request(change, target.token, {
  name: newBranch,
  city: "Umeå",
  branch: "Centrum",
  confirmed: true,
});
assert.equal(created.gym, newBranch);
assert.equal((await request("user/me", target.token)).gym, newBranch);
assert.deepEqual(await inbox(target), []);
console.log("New gym creation passed");
const chain = randomUUID();
const sigma = await account("Alex", "Upplands Väsby", chain, "Sigma");
const neighbor = await account("Mia", "UPPLANDS   VÄSBY", chain, " sigma ");
const street = await account("Eli", "Upplands Väsby", chain, "Kyrkvägen");
const otherCity = await account("Theo", "Solna", chain, "Sigma");
assert.deepEqual(
  (await inbox(sigma)).map((u) => u.id),
  [neighbor.id],
);
assert.deepEqual(await inbox(street), []);
await request(
  send,
  sigma.token,
  { receiverId: street.id, content: "test" },
  403,
);
await request(
  "message/GetConversation?otherUserId=" + street.id,
  sigma.token,
  null,
  403,
);
const same = {
  name: chain,
  branch: "Sigma",
  city: "Upplands Väsby",
  confirmed: true,
};
await request(change, sigma.token, { ...same, city: " " }, 400);
await request(change, sigma.token, { ...same, branch: " " }, 400);
await request(change, sigma.token, { ...same, branch: " sigma " }, 400);
const moved = await request(change, otherCity.token, same);
assert.equal(moved.city, "Upplands Väsby");
assert.equal((await inbox(otherCity)).length, 2);
await request(change, otherCity.token, { ...same, branch: "Kyrkvägen" }, 409);
const switched = await request(change, sigma.token, {
  ...same,
  branch: "Kyrkvägen",
});
assert.equal(switched.branch, "Kyrkvägen");
assert.deepEqual(
  (await inbox(sigma)).map((u) => u.id),
  [street.id],
);
await request(change, sigma.token, { ...same, city: "Solna" }, 409);
console.log("City, branch, isolation and shared cooldown passed");
