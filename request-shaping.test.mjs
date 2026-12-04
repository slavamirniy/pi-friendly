import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REQUEST_BUDGET_CHARS,
  DEFAULT_REQUEST_TARGET_CHARS,
  createRequestShaper,
  evictOversize,
  messageChars,
  requestSizeSettings,
} from "./request-shaping.mjs";

const text = (value) => ({ type: "text", text: value });
const image = (seed, size) => ({ type: "image", data: String(seed).padEnd(size, "x"), mimeType: "image/png" });
const long = (marker, size) => marker + " " + "т".repeat(size);

// Deterministic stand-in for pi's resizer: every oversized image becomes a fixed short payload.
const shrinkTo = (chars) => async () => ({ data: "s".repeat(chars), mimeType: "image/jpeg" });

const settings = (overrides = {}) => () => ({
  textCap: 400,
  reasoningKeep: 0,
  imageMaxChars: 1000,
  imageMaxWidth: 1024,
  requestBudget: DEFAULT_REQUEST_BUDGET_CHARS,
  requestTarget: DEFAULT_REQUEST_TARGET_CHARS,
  ...overrides,
});

function turn(index, { tools = 2, toolChars = 300, images = 2, imageChars = 600 } = {}) {
  const messages = [{ role: "user", content: [text(`Запрос ${index}`), ...Array.from({ length: images }, (_, k) => image(`${index}-${k}`, imageChars))] }];
  for (let k = 0; k < tools; k += 1) {
    messages.push({
      role: "assistant",
      content: [
        { type: "thinking", thinking: `размышление ${index}-${k}` },
        { type: "toolCall", id: `call-${index}-${k}`, name: "read", arguments: { path: `src/file-${index}-${k}.js` } },
      ],
    });
    messages.push({
      role: "toolResult",
      toolCallId: `call-${index}-${k}`,
      toolName: "read",
      content: [text(long(`ФАЙЛ-${index}-${k}`, toolChars))],
    });
  }
  return messages;
}

const json = (messages) => messages.map((message) => JSON.stringify(message));

test("a growing conversation repeats every already sent message byte for byte", async () => {
  const shaper = createRequestShaper({ settings: settings(), resize: shrinkTo(800) });
  const history = [];
  let previous = null;
  for (let index = 1; index <= 6; index += 1) {
    const fresh = turn(index);
    for (let step = 0; step < fresh.length; step += 1) {
      history.push(fresh[step]);
      const shaped = await shaper.shape(history, { cwd: process.cwd() });
      if (previous) {
        for (let line = 0; line < previous.length; line += 1) {
          assert.equal(JSON.stringify(shaped[line]), previous[line], `сообщение ${line} изменилось на ходе ${index}`);
        }
      }
      previous = json(shaped);
    }
  }
});

test("shaping twice gives exactly the same request", async () => {
  const shaper = createRequestShaper({ settings: settings({ requestBudget: 4000, requestTarget: 1500 }), resize: shrinkTo(800) });
  const history = [...turn(1), ...turn(2), ...turn(3)];
  const once = await shaper.shape(history, { cwd: process.cwd() });
  const twice = await shaper.shape(once, { cwd: process.cwd() });
  assert.equal(JSON.stringify(twice), JSON.stringify(once));
});

test("images are shrunk before their first send and reasoning travels unchanged", async () => {
  const shaper = createRequestShaper({ settings: settings(), resize: shrinkTo(800) });
  const history = turn(1, { images: 2, imageChars: 5000 });
  const shaped = await shaper.shape(history, { cwd: process.cwd() });
  const blocks = shaped.flatMap((message) => message.content || []);
  // Reasoning is the model's own train of thought: it goes to the provider as it came back.
  assert.equal(blocks.filter((block) => block.type === "thinking").length, 2);
  assert.deepEqual(
    blocks.filter((block) => block.type === "image").map((block) => block.data.length),
    [800, 800],
  );
});

test("a request over the budget is cleaned up once and then stays put", async () => {
  const shaper = createRequestShaper({ settings: settings({ requestBudget: 4000, requestTarget: 1500 }), resize: shrinkTo(800) });
  const history = [...turn(1), ...turn(2), ...turn(3)];
  assert.ok(messageChars(history) > 4000);

  const cleaned = await shaper.shape(history, { cwd: process.cwd() });
  assert.ok(messageChars(cleaned) < messageChars(history), `после уборки ${messageChars(cleaned)} против ${messageChars(history)}`);
  assert.equal(JSON.stringify(await shaper.shape(history, { cwd: process.cwd() })), JSON.stringify(cleaned));
});

test("a cleanup shortens output of finished turns and drops the oldest images first", () => {
  const history = [...turn(1), ...turn(2)];
  const cleaned = evictOversize(history, { budget: 3200, target: 2000, capChars: 100, cwd: process.cwd() });
  const results = cleaned.filter((message) => message.role === "toolResult");
  assert.match(results[0].content[0].text, /выдача была сокращена/);
  // The newest images survive, the oldest ones become a note.
  const images = cleaned.flatMap((message) => message.content || []).filter((block) => block.type === "image");
  assert.ok(images.length >= 1);
  assert.ok(cleaned[0].content.filter((block) => block.type === "image").length < 2);
});

test("the running turn keeps its tool output during a cleanup", () => {
  const history = [...turn(1), ...turn(2), ...turn(3)];
  const turnStart = history.map((message) => message.role).lastIndexOf("user");
  const cleaned = evictOversize(history, { budget: 2000, target: 900, capChars: 100, cwd: process.cwd() });
  for (let index = turnStart; index < cleaned.length; index += 1) {
    const message = cleaned[index];
    if (message.role !== "toolResult" && message.role !== "assistant") continue;
    assert.equal(JSON.stringify(message), JSON.stringify(history[index]), `сообщение ${index} текущего хода изменилось`);
  }
});

test("a small request is never touched", () => {
  const history = turn(1, { tools: 1, toolChars: 50, images: 1, imageChars: 100 });
  assert.equal(evictOversize(history, { budget: 1_000_000, target: 500_000, capChars: 400 }), history);
});

test("signed thinking blocks of Anthropic models are left alone", async () => {
  const shaper = createRequestShaper({ settings: settings(), resize: shrinkTo(800) });
  const history = turn(1);
  const shaped = await shaper.shape(history, { cwd: process.cwd(), strictSignatures: true });
  const thinking = shaped.flatMap((message) => message.content || []).filter((block) => block.type === "thinking");
  assert.equal(thinking.length, 2);
});

test("an unavailable resizer degrades to the cleanup instead of failing", async () => {
  const shaper = createRequestShaper({ settings: settings({ requestBudget: 4000, requestTarget: 1500 }) });
  const history = [...turn(1), ...turn(2), ...turn(3)];
  const shaped = await shaper.shape(history, { cwd: process.cwd() });
  assert.ok(Array.isArray(shaped));
  assert.equal(JSON.stringify(await shaper.shape(history, { cwd: process.cwd() })), JSON.stringify(shaped));
});

test("shaping ignores missing input", async () => {
  const shaper = createRequestShaper({ settings: settings() });
  assert.equal(await shaper.shape(undefined), undefined);
  assert.deepEqual(await shaper.shape([]), []);
});

test("budget and target come from the environment and preferences", () => {
  const saved = { budget: process.env.PI_FRIENDLY_REQUEST_BUDGET, target: process.env.PI_FRIENDLY_REQUEST_TARGET };
  delete process.env.PI_FRIENDLY_REQUEST_BUDGET;
  delete process.env.PI_FRIENDLY_REQUEST_TARGET;
  assert.deepEqual(requestSizeSettings({}), { budget: DEFAULT_REQUEST_BUDGET_CHARS, target: DEFAULT_REQUEST_TARGET_CHARS });
  assert.deepEqual(requestSizeSettings({ requestBudgetMb: 6, requestTargetMb: 2 }), { budget: 6_000_000, target: 2_000_000 });
  assert.deepEqual(requestSizeSettings({ requestBudgetMb: 2, requestTargetMb: 5 }), { budget: 2_000_000, target: 2_000_000 });
  process.env.PI_FRIENDLY_REQUEST_BUDGET = "1.5";
  assert.equal(requestSizeSettings({ requestBudgetMb: 6 }).budget, 1_500_000);
  if (saved.budget === undefined) delete process.env.PI_FRIENDLY_REQUEST_BUDGET;
  else process.env.PI_FRIENDLY_REQUEST_BUDGET = saved.budget;
  if (saved.target === undefined) delete process.env.PI_FRIENDLY_REQUEST_TARGET;
  else process.env.PI_FRIENDLY_REQUEST_TARGET = saved.target;
});