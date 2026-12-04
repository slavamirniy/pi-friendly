import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { DEFAULT_TEXT_CAP_CHARS, capToolTexts, textCapChars } from "./text-history.mjs";

const long = (marker) => marker + " " + "строка текста ".repeat(400);
const toolCall = (id, name, args) => ({ role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] });
const toolResult = (id, name, text) => ({ role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text }] });

test("a long result from a finished turn is shortened once and keeps its head plus a note", () => {
  const messages = [toolCall("call-1", "read", { path: "src/app.js" }), toolResult("call-1", "read", long("ФАЙЛ"))];
  const capped = capToolTexts(messages, { capChars: 1000, cwd: process.cwd() });
  const text = capped[1].content[0].text;
  assert.ok(text.length < long("ФАЙЛ").length);
  assert.ok(text.startsWith(Array.from(long("ФАЙЛ")).slice(0, 1000).join("").trimEnd()));
  assert.match(text, new RegExp(`выдача была сокращена, был прочитан файл ${resolve(process.cwd(), "src/app.js").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));

  // The note is the marker: the same result is never shortened twice, so the request stays stable.
  assert.equal(capToolTexts(capped, { capChars: 1000, cwd: process.cwd() }), capped);
});

test("short results and results of the running turn are left alone", () => {
  const messages = [
    toolResult("short", "write", "Wrote 12 bytes"),
    { role: "user", content: [{ type: "text", text: "Продолжай" }] },
    toolCall("fresh", "read", { path: "fresh.js" }),
    toolResult("fresh", "read", long("СВЕЖИЙ")),
  ];
  const capped = capToolTexts(messages, { capChars: 1000, cwd: process.cwd(), limitIndex: 1 });
  assert.equal(capped[0], messages[0]);
  assert.equal(capped[3], messages[3]);
  assert.equal(capped[3].content[0].text, long("СВЕЖИЙ"));
});

test("console output keeps the command in the note", () => {
  const messages = [
    toolCall("bash-1", "bash", { command: "npm test\n  --silent" }),
    toolResult("bash-1", "bash", long("ВЫВОД")),
  ];
  const capped = capToolTexts(messages, { capChars: 200, cwd: process.cwd() });
  assert.match(capped[1].content[0].text, /выдача была сокращена, консольная команда: npm test --silent/);
});

test("bashExecution messages shorten their output field", () => {
  const messages = [
    { role: "bashExecution", command: "dir", output: long("СТАРОЕ"), timestamp: 1 },
    { role: "bashExecution", command: "pwd", output: "коротко", timestamp: 2 },
  ];
  const capped = capToolTexts(messages, { capChars: 200 });
  assert.match(capped[0].output, /выдача была сокращена, консольная команда: dir/);
  assert.equal(capped[1], messages[1]);
});

test("images inside a tool result survive the shortening", () => {
  const messages = [
    {
      role: "toolResult",
      toolCallId: "scan-1",
      toolName: "read",
      content: [{ type: "text", text: long("ОПИСАНИЕ") }, { type: "image", data: "AAAA", mimeType: "image/png" }],
    },
  ];
  const capped = capToolTexts(messages, { capChars: 200 });
  assert.equal(capped[0].content.length, 2);
  assert.equal(capped[0].content[0].type, "text");
  assert.equal(capped[0].content[1].type, "image");
});

test("the original messages are not mutated", () => {
  const messages = [
    toolCall("call-1", "read", { path: "a.js" }),
    toolResult("call-1", "read", long("ФАЙЛ")),
  ];
  const snapshot = JSON.stringify(messages);
  capToolTexts(messages, { capChars: 100, cwd: process.cwd() });
  assert.equal(JSON.stringify(messages), snapshot);
  assert.equal(capToolTexts(undefined, { capChars: 100 }), undefined);
  assert.equal(capToolTexts(null, { capChars: 100 }), null);
});

test("the cap comes from the environment and preferences", () => {
  const saved = process.env.PI_FRIENDLY_TEXT_CAP;
  delete process.env.PI_FRIENDLY_TEXT_CAP;
  assert.equal(textCapChars({}), DEFAULT_TEXT_CAP_CHARS);
  assert.equal(textCapChars({ textCap: 8000 }), 8000);
  assert.equal(textCapChars({ textCap: 50 }), DEFAULT_TEXT_CAP_CHARS);
  assert.equal(textCapChars({ textCap: 500_000 }), DEFAULT_TEXT_CAP_CHARS);
  process.env.PI_FRIENDLY_TEXT_CAP = "2500";
  assert.equal(textCapChars({ textCap: 8000 }), 2500);
  if (saved === undefined) delete process.env.PI_FRIENDLY_TEXT_CAP;
  else process.env.PI_FRIENDLY_TEXT_CAP = saved;
});