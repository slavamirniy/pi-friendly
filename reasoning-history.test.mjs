import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REASONING_KEEP_RECENT,
  DEFAULT_REASONING_TRIM,
  REASONING_NOTE,
  dropOldReasoning,
  pressReasoning,
  reasoningKeepRecent,
  reasoningTrimEnabled,
} from "./reasoning-history.mjs";

const thinking = (value) => ({ type: "thinking", thinking: value, thinkingSignature: "reasoning_content" });
const text = (value) => ({ type: "text", text: value });
const call = (value) => ({ type: "toolCall", id: value, name: "bash", arguments: {} });
const reasoning = (marker) => `${marker} ${"рассуждение ".repeat(50)}`;

function turns(count) {
  const messages = [];
  for (let index = 0; index < count; index += 1) {
    messages.push({ role: "user", content: [text(`Запрос ${index}`)] });
    messages.push({ role: "assistant", content: [thinking(reasoning(`Думаю ${index}`)), text(`Ответ ${index}`), call(`call-${index}`)] });
    messages.push({ role: "toolResult", toolCallId: `call-${index}`, content: [text("Готово")] });
  }
  return messages;
}

const kinds = (message) => message.content.map((block) => block.type);

test("trimming is off by default, so the model keeps its own reasoning", () => {
  assert.equal(DEFAULT_REASONING_TRIM, false);
  assert.equal(reasoningTrimEnabled({}), false);
  assert.equal(reasoningTrimEnabled({ reasoningTrim: false }), false);
});

test("when trimming is on, reasoning never reaches the request but the rest of the message stays", () => {
  const messages = turns(3);
  const pressed = pressReasoning(messages);
  const assistants = pressed.filter((message) => message.role === "assistant");
  assert.deepEqual(assistants.map(kinds), [["text", "toolCall"], ["text", "toolCall"], ["text", "toolCall"]]);
  assert.deepEqual(assistants.map((message) => message.content[0].text), ["Ответ 0", "Ответ 1", "Ответ 2"]);
  assert.equal(pressed.length, messages.length);
});

test("a message made only of reasoning keeps a short note instead of an empty body", () => {
  const messages = [
    { role: "user", content: [text("Запрос")] },
    { role: "assistant", content: [thinking(reasoning("Только размышление"))] },
  ];
  const pressed = pressReasoning(messages);
  assert.equal(pressed[1].content.length, 1);
  assert.equal(pressed[1].content[0].type, "text");
  assert.match(pressed[1].content[0].text, new RegExp(REASONING_NOTE.replace(/[[\]]/g, "\\$&")));
});

test("the newest messages can keep their reasoning for models that want it back", () => {
  const messages = turns(4);
  const pressed = pressReasoning(messages, { keepRecent: 2 });
  const assistants = pressed.filter((message) => message.role === "assistant");
  assert.deepEqual(assistants.map(kinds), [["text", "toolCall"], ["text", "toolCall"], ["thinking", "text", "toolCall"], ["thinking", "text", "toolCall"]]);
});

test("pressing twice changes nothing", () => {
  const messages = turns(2);
  const once = pressReasoning(messages);
  assert.equal(pressReasoning(once), once);
});

test("strict signature providers keep their reasoning untouched", () => {
  const messages = turns(3);
  assert.equal(pressReasoning(messages, { strictSignatures: true }), messages);
});

test("the cleanup drops reasoning of finished turns only, and stops when told", () => {
  const messages = turns(4);
  const limit = messages.map((message) => message.role).lastIndexOf("user");
  let calls = 0;
  const cleaned = dropOldReasoning(messages, { limitIndex: limit, enough: () => ++calls > 2 });
  const assistants = cleaned.filter((message) => message.role === "assistant");
  // Two of the three finished turns lost their reasoning, the running one never does.
  assert.deepEqual(assistants.map(kinds), [["text", "toolCall"], ["text", "toolCall"], ["thinking", "text", "toolCall"], ["thinking", "text", "toolCall"]]);
  assert.equal(JSON.stringify(cleaned.at(-2)), JSON.stringify(messages.at(-2)));
});

test("the cleanup keeps signed Anthropic reasoning", () => {
  const messages = turns(4);
  assert.equal(dropOldReasoning(messages, { strictSignatures: true, enough: () => false }), messages);
});

test("the original messages are not mutated", () => {
  const messages = turns(3);
  const snapshot = JSON.stringify(messages);
  pressReasoning(messages);
  dropOldReasoning(messages, { enough: () => false });
  assert.equal(JSON.stringify(messages), snapshot);
  assert.equal(pressReasoning(undefined), undefined);
  assert.equal(pressReasoning(null), null);
  assert.equal(pressReasoning([]).length, 0);
  assert.equal(dropOldReasoning(undefined), undefined);
});

test("the settings come from the environment and preferences", () => {
  const saved = { keep: process.env.PI_FRIENDLY_REASONING_KEEP, trim: process.env.PI_FRIENDLY_REASONING_TRIM };
  delete process.env.PI_FRIENDLY_REASONING_KEEP;
  delete process.env.PI_FRIENDLY_REASONING_TRIM;

  assert.equal(reasoningKeepRecent({}), DEFAULT_REASONING_KEEP_RECENT);
  assert.equal(reasoningKeepRecent({ reasoningKeep: 2 }), 2);
  assert.equal(reasoningKeepRecent({ reasoningKeep: -1 }), DEFAULT_REASONING_KEEP_RECENT);
  assert.equal(reasoningKeepRecent({ reasoningKeep: 500 }), DEFAULT_REASONING_KEEP_RECENT);

  assert.equal(reasoningTrimEnabled({ reasoningTrim: true }), true);
  process.env.PI_FRIENDLY_REASONING_TRIM = "1";
  assert.equal(reasoningTrimEnabled({ reasoningTrim: false }), true);
  process.env.PI_FRIENDLY_REASONING_TRIM = "0";
  assert.equal(reasoningTrimEnabled({ reasoningTrim: true }), false);

  process.env.PI_FRIENDLY_REASONING_KEEP = "3";
  assert.equal(reasoningKeepRecent({ reasoningKeep: 2 }), 3);

  if (saved.keep === undefined) delete process.env.PI_FRIENDLY_REASONING_KEEP;
  else process.env.PI_FRIENDLY_REASONING_KEEP = saved.keep;
  if (saved.trim === undefined) delete process.env.PI_FRIENDLY_REASONING_TRIM;
  else process.env.PI_FRIENDLY_REASONING_TRIM = saved.trim;
});