import assert from "node:assert/strict";
import test from "node:test";
import { CONVERSATIONS } from "../frontend/conversations.js";
import { LESSONS } from "../frontend/lessons.js";
import { createLocalTutor } from "../frontend/tutor.mjs";

const tutor = createLocalTutor(LESSONS, CONVERSATIONS);

test("retrieves a greeting from the guided conversation", () => {
  const answer = tutor.reply("How do I greet someone?");

  assert.equal(answer.id, "first-meeting-0");
  assert.match(answer.text, /Hello/);
});

test("retrieves conversation repair and help phrases", () => {
  assert.equal(tutor.reply("How do I ask them to repeat?").id, "again-repeat");
  assert.equal(tutor.reply("How do I ask for help?").id, "help");
});

test("answers exact alphabet and available number questions", () => {
  assert.equal(tutor.reply("letter A").id, "letter-a");
  assert.equal(tutor.reply("Show me 21").id, "number-21");
});

test("does not guess unsupported numbers or unrelated content", () => {
  assert.equal(tutor.reply("How do I say 22?").kind, "fallback");
  assert.equal(tutor.reply("Explain quantum physics").kind, "fallback");
});
