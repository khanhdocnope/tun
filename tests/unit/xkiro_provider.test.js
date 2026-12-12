const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  buildXkiroMessages,
  extractXkiroText,
  callXkiroWithFallback,
  getXkiroApiKey,
  normalizeReasoningEffort,
  XKIRO_DEFAULT_MODEL
} = require(path.join(__dirname, '../../web-in-vercel/api/batch-helper.js'));

function mockFetch(t, impl) {
  const original = global.fetch;
  global.fetch = impl;
  t.after(() => { global.fetch = original; });
}

function withEnv(t, name, value) {
  const original = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
}

test('buildXkiroMessages: text-only message', () => {
  const messages = buildXkiroMessages('Xin chào');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  assert.deepEqual(messages[0].content, [{ type: 'text', text: 'Xin chào' }]);
});

test('buildXkiroMessages: adds image as data URL part', () => {
  const messages = buildXkiroMessages('OCR trang này', 'QUJD', 'image/png');
  assert.equal(messages[0].content.length, 2);
  assert.deepEqual(messages[0].content[1], {
    type: 'image_url',
    image_url: { url: 'data:image/png;base64,QUJD' }
  });
});

test('extractXkiroText: reads string content', () => {
  const text = extractXkiroText({ choices: [{ message: { content: 'Kết quả' }, finish_reason: 'stop' }] });
  assert.equal(text, 'Kết quả');
});

test('extractXkiroText: joins array content parts', () => {
  const text = extractXkiroText({
    choices: [{ message: { content: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }] } }]
  });
  assert.equal(text, 'AB');
});

test('extractXkiroText: throws on error body (xKiro can return 200 + error)', () => {
  assert.throws(
    () => extractXkiroText({ error: { message: 'gateway timeout' } }),
    /xKiro: gateway timeout/
  );
});

test('extractXkiroText: explains content_filter and length', () => {
  assert.throws(
    () => extractXkiroText({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] }),
    /content_filter/
  );
  assert.throws(
    () => extractXkiroText({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }),
    /length/
  );
});

test('normalizeReasoningEffort: keeps valid level, falls back to low', () => {
  assert.equal(normalizeReasoningEffort('HIGH'), 'high');
  assert.equal(normalizeReasoningEffort(''), 'low');
  assert.equal(normalizeReasoningEffort('not-a-level'), 'low');
});

test('getXkiroApiKey: prefers client key, then env', (t) => {
  withEnv(t, 'XKIRO_API_KEY', 'env-key');
  assert.equal(getXkiroApiKey('client-key'), 'client-key');
  assert.equal(getXkiroApiKey(''), 'env-key');
  assert.equal(getXkiroApiKey(' a, b '), 'a');
});

test('callXkiroWithFallback: sends OpenAI-compatible request with model + reasoning', async (t) => {
  let captured = null;
  mockFetch(t, async (url, opts) => {
    captured = { url, opts, body: JSON.parse(opts.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"bubbles":[]}' }, finish_reason: 'stop' }] })
    };
  });

  const out = await callXkiroWithFallback({
    apiKey: 'test-key',
    promptText: 'prompt',
    imageBase64: 'QUJD',
    mimeType: 'image/jpeg',
    reasoningEffort: 'low',
    temperature: 0.6,
    jsonMode: true
  });

  assert.equal(out.text, '{"bubbles":[]}');
  assert.equal(out.modelUsed, XKIRO_DEFAULT_MODEL);
  assert.equal(captured.url, 'https://api.xkiro.com/v1/chat/completions');
  assert.equal(captured.opts.headers.Authorization, 'Bearer test-key');
  assert.equal(captured.body.model, XKIRO_DEFAULT_MODEL);
  assert.equal(captured.body.reasoning_effort, 'low');
  assert.equal(captured.body.response_format.type, 'json_object');
  // Reasoning bật -> không gửi temperature
  assert.equal(captured.body.temperature, undefined);
});

test('callXkiroWithFallback: sends temperature when reasoning is none', async (t) => {
  let body = null;
  mockFetch(t, async (_url, opts) => {
    body = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  });

  await callXkiroWithFallback({ apiKey: 'k', promptText: 'p', reasoningEffort: 'none', temperature: 0.4 });
  assert.equal(body.reasoning_effort, 'none');
  assert.equal(body.temperature, 0.4);
});

test('callXkiroWithFallback: 401 is not retried', async (t) => {
  let calls = 0;
  mockFetch(t, async () => {
    calls++;
    return {
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ error: { message: 'invalid key' } })
    };
  });

  await assert.rejects(
    () => callXkiroWithFallback({ apiKey: 'bad', promptText: 'p' }),
    /không hợp lệ/
  );
  assert.equal(calls, 1);
});

test('callXkiroWithFallback: 400 is not retried', async (t) => {
  let calls = 0;
  mockFetch(t, async () => {
    calls++;
    return {
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: { message: 'unknown model' } })
    };
  });

  await assert.rejects(
    () => callXkiroWithFallback({ apiKey: 'k', promptText: 'p' }),
    /xKiro \(400\)/
  );
  assert.equal(calls, 1);
});

test('callXkiroWithFallback: missing key gives a clear error', async (t) => {
  const original = process.env.XKIRO_API_KEY;
  delete process.env.XKIRO_API_KEY;
  t.after(() => { if (original !== undefined) process.env.XKIRO_API_KEY = original; });

  await assert.rejects(
    () => callXkiroWithFallback({ promptText: 'p' }),
    /Chưa có xKiro API Key/
  );
});
