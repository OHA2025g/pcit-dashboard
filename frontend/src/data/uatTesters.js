/** Fixed UAT tester roster — each has a separate portal login. */

export const UAT_TESTERS = [
  { id: "nikita", name: "Nikita", email: "nikita@pcit.uat" },
  { id: "vishal", name: "Vishal", email: "vishal@pcit.uat" },
  { id: "abhijan", name: "Abhijan", email: "abhijan@pcit.uat" },
  { id: "priya", name: "Priya", email: "priya@pcit.uat" },
  { id: "rohan", name: "Rohan", email: "rohan@pcit.uat" },
  { id: "sneha", name: "Sneha", email: "sneha@pcit.uat" },
];

export function testerById(id) {
  return UAT_TESTERS.find((t) => t.id === id) || null;
}

export function testerName(id) {
  return testerById(id)?.name || id || "—";
}

export function testerFromMe(me) {
  const id = me?.uat_tester_id;
  return id ? testerById(id) : null;
}
