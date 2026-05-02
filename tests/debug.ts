import axios from "axios";

const BASE = "http://localhost:4000";
const c = (token?: string) =>
  axios.create({
    baseURL: BASE,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    validateStatus: () => true,
  });

async function login(email: string, pw: string) {
  const r = await c().post("/api/auth/login", { email, password: pw });
  return r.data.data.token;
}

const aliceToken = await login("alice@example.com", "attendee123");
const bobToken = await login("bob@example.com", "attendee123");
const carolToken = await login("carol@example.com", "attendee123");

// Get Chef's Table event
const events = await c().get("/api/events");
const chef = events.data.data.find((e: any) => e.name.includes("Chef"));
console.log("Chef's Table soldCount (initial):", chef.soldCount, "capacity:", chef.capacity);

// Get Alice's bookings
const aliceB = await c(aliceToken).get("/api/bookings");
const aliceChef = aliceB.data.data.filter((b: any) => b.eventId === chef.id);
console.log(
  "Alice's Chef bookings:",
  aliceChef.map((b: any) => ({ id: b.id.slice(0, 8), status: b.status })),
);

// Get Bob's bookings
const bobB = await c(bobToken).get("/api/bookings");
const bobChef = bobB.data.data.filter((b: any) => b.eventId === chef.id);
console.log(
  "Bob's Chef bookings:",
  bobChef.map((b: any) => ({ id: b.id.slice(0, 8), status: b.status })),
);

// Get Carol's bookings
const carolB = await c(carolToken).get("/api/bookings");
const carolChef = carolB.data.data.filter((b: any) => b.eventId === chef.id);
console.log(
  "Carol's Chef bookings:",
  carolChef.map((b: any) => ({ id: b.id.slice(0, 8), status: b.status, waitlistPosition: b.waitlistPosition })),
);

// Now simulate what the test does: transfer Alice's first confirmed booking
const aliceFirst = aliceB.data.data.find((b: any) => b.status === "CONFIRMED");
console.log("\nAlice's first confirmed booking:", aliceFirst?.event?.name, aliceFirst?.id?.slice(0, 8));

// Transfer it to Bob
const transferRes = await c(aliceToken).post(`/api/bookings/${aliceFirst.id}/transfer`, {
  recipientEmail: "bob@example.com",
});
console.log("Transfer result:", transferRes.status, transferRes.data.success);

// Check soldCount after transfer
const events2 = await c().get("/api/events");
const chef2 = events2.data.data.find((e: any) => e.name.includes("Chef"));
console.log("Chef's Table soldCount (after transfer):", chef2.soldCount);

// Now cancel a Chef's Table booking
const aliceB2 = await c(aliceToken).get("/api/bookings");
const bobB2 = await c(bobToken).get("/api/bookings");
const aliceChef2 = aliceB2.data.data.find((b: any) => b.eventId === chef.id && b.status === "CONFIRMED");
const bobChef2 = bobB2.data.data.find((b: any) => b.eventId === chef.id && b.status === "CONFIRMED");
console.log("\nAlice confirmed Chef:", aliceChef2?.id?.slice(0, 8));
console.log("Bob confirmed Chef:", bobChef2?.id?.slice(0, 8));

const toCancel = aliceChef2 || bobChef2;
const holderToken = aliceChef2 ? aliceToken : bobToken;
console.log("Cancelling:", toCancel?.id?.slice(0, 8));

const cancelRes = await c(holderToken).delete(`/api/bookings/${toCancel.id}`);
console.log("Cancel result:", cancelRes.status);

const events3 = await c().get("/api/events");
const chef3 = events3.data.data.find((e: any) => e.name.includes("Chef"));
console.log("Chef's Table soldCount (after cancel+promote):", chef3.soldCount);
