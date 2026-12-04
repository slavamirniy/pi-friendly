import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_IMAGE_MAX_BASE64,
  DEFAULT_IMAGE_MAX_WIDTH,
  DUPLICATE_IMAGE_PLACEHOLDER,
  DEFAULT_IMAGE_PLACEHOLDER,
  dropImageEntries,
  imageChars,
  imageEntries,
  imageKey,
  imagePressSettings,
  pressImages,
} from "./image-history.mjs";

const image = (seed, size = 12) => ({ type: "image", data: String(seed).padEnd(size, "x"), mimeType: "image/png" });
const text = (value) => ({ type: "text", text: value });

// Deterministic stand-in for pi's resizer: the encoded length is exactly what the fake encoder
// was allowed to produce, which is what the size guard in pressImages checks.
function fakeResize(calls) {
  return async (bytes, mimeType, options) => {
    calls?.push({ bytes: bytes.length, mimeType, options });
    const length = Math.max(1, options.maxBytes);
    return { data: "s".repeat(Math.min(length, options.maxBytes)), mimeType: "image/jpeg", width: 1024, height: 768, wasResized: true };
  };
}

test("an oversized image is re-encoded once and then left alone", async () => {
  const calls = [];
  const messages = [{ role: "user", content: [text("Скриншот"), image("png-bytes", 5_000)] }];
  const pressed = await pressImages(messages, { maxChars: 1_000, maxWidth: 1024, resize: fakeResize(calls) });
  assert.equal(calls.length, 1);
  assert.equal(pressed[0].content[1].type, "image");
  assert.equal(pressed[0].content[1].mimeType, "image/jpeg");
  assert.ok(pressed[0].content[1].data.length <= 1_000);

  // Pressing the result again must not change a single byte: the cache relies on it.
  const again = await pressImages(pressed, { maxChars: 1_000, maxWidth: 1024, resize: fakeResize(calls) });
  assert.equal(again, pressed);
  assert.equal(JSON.stringify(again), JSON.stringify(pressed));
});

test("an image already inside the limit never reaches the resizer", async () => {
  const calls = [];
  const messages = [{ role: "user", content: [image("small", 500)] }];
  const pressed = await pressImages(messages, { maxChars: 1_000, resize: fakeResize(calls) });
  assert.equal(calls.length, 0);
  assert.equal(pressed, messages);
});

test("when the resizer is unavailable the image stays as it is", async () => {
  const messages = [{ role: "user", content: [image("big", 5_000)] }];
  assert.equal(await pressImages(messages, { maxChars: 1_000 }), messages);
  assert.equal(await pressImages(messages, { maxChars: 1_000, resize: async () => null }), messages);
});

test("the same image is attached only once", async () => {
  const shared = image("same-bytes", 400);
  const messages = [
    { role: "user", content: [shared] },
    { role: "assistant", content: [text("Вижу")] },
    { role: "user", content: [text("Повтори"), { ...shared }] },
  ];
  const pressed = await pressImages(messages);
  assert.deepEqual(pressed[0].content[0], shared);
  assert.deepEqual(pressed[2].content[1], { type: "text", text: DUPLICATE_IMAGE_PLACEHOLDER });
});

test("resized images are reused from the cache instead of being encoded again", async () => {
  let encoded = 0;
  const cache = new Map();
  const options = {
    maxChars: 1_000,
    resize: async (_bytes, _mime, opts) => {
      encoded += 1;
      return { data: "s".repeat(opts.maxBytes), mimeType: "image/jpeg" };
    },
    cache: { get: (key) => cache.get(key), set: (key, value) => cache.set(key, value) },
  };
  const first = [{ role: "user", content: [image("one", 5_000)] }];
  await pressImages(first, options);
  await pressImages(first, options);
  assert.equal(encoded, 1);
});

test("image entries are listed oldest first and can be dropped", () => {
  const messages = [
    { role: "user", content: [image("a", 100)] },
    { role: "assistant", content: [text("ok")] },
    { role: "toolResult", toolCallId: "1", toolName: "read", content: [text("файл"), image("b", 300)] },
    { role: "toolResult", toolCallId: "2", toolName: "read", content: [text("файл"), image("c", 200)] },
  ];
  const entries = imageEntries(messages);
  assert.deepEqual(entries.map((entry) => entry.chars), [100, 300, 200]);
  assert.equal(imageChars(messages), 600);

  const dropped = dropImageEntries(messages, entries.slice(0, 2));
  assert.deepEqual(dropped[0].content[0], { type: "text", text: DEFAULT_IMAGE_PLACEHOLDER });
  assert.deepEqual(dropped[2].content[1], { type: "text", text: DEFAULT_IMAGE_PLACEHOLDER });
  assert.deepEqual(dropped[3].content[1], image("c", 200));
  assert.deepEqual(messages[2].content[1], image("b", 300));
});

test("plain text and missing content are untouched", async () => {
  const messages = [
    { role: "user", content: "Просто текст" },
    { role: "assistant", content: [text("Ответ")] },
    { role: "compactionSummary", summary: "Кратко", tokensBefore: 100, timestamp: 1 },
  ];
  assert.equal(await pressImages(messages), messages);
  assert.equal(await pressImages(undefined), undefined);
  assert.equal(imageChars(undefined), 0);
});

test("the fingerprint ignores the middle of the payload but not its length", () => {
  const head = "A".repeat(2048);
  const tail = "B".repeat(2048);
  assert.equal(imageKey(head + "one" + tail), imageKey(head + "two" + tail));
  assert.notEqual(imageKey(head + "one" + tail), imageKey(head + "one" + tail + "C"));
});

test("sizes come from the environment and preferences", () => {
  const saved = { max: process.env.PI_FRIENDLY_IMAGE_MAX, width: process.env.PI_FRIENDLY_IMAGE_WIDTH };
  delete process.env.PI_FRIENDLY_IMAGE_MAX;
  delete process.env.PI_FRIENDLY_IMAGE_WIDTH;
  assert.deepEqual(imagePressSettings({}), { maxChars: DEFAULT_IMAGE_MAX_BASE64, maxWidth: DEFAULT_IMAGE_MAX_WIDTH });
  assert.deepEqual(imagePressSettings({ imageMaxBase64: 200_000, imageWidth: 768 }), { maxChars: 200_000, maxWidth: 768 });
  process.env.PI_FRIENDLY_IMAGE_MAX = "150000";
  process.env.PI_FRIENDLY_IMAGE_WIDTH = "640";
  assert.deepEqual(imagePressSettings({ imageMaxBase64: 200_000, imageWidth: 768 }), { maxChars: 150_000, maxWidth: 640 });
  if (saved.max === undefined) delete process.env.PI_FRIENDLY_IMAGE_MAX;
  else process.env.PI_FRIENDLY_IMAGE_MAX = saved.max;
  if (saved.width === undefined) delete process.env.PI_FRIENDLY_IMAGE_WIDTH;
  else process.env.PI_FRIENDLY_IMAGE_WIDTH = saved.width;
});