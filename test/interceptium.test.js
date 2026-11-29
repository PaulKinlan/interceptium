import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  handleInterceptedRequest,
  normalizeHeaders,
  setupRequestInterception,
} from "../browser.js";
import { SummaryInterceptor } from "../interceptors/summary.js";
import { interpolate } from "../lib/interpolate.js";
import { processChunks } from "../lib/processChunks.js";
import { generatePrompt } from "../lib/prompts.js";
import { streamCodeBlocks } from "../lib/streamCodeBlocks.js";

function createMockRequest({
  url = "https://example.com/",
  method = "GET",
  headers = {},
  resourceType = "document",
  postData = undefined,
} = {}) {
  const calls = { responded: null, continued: false };
  return {
    calls,
    url: () => url,
    method: () => method,
    headers: () => headers,
    resourceType: () => resourceType,
    postData: () => postData,
    respond: async (payload) => {
      calls.responded = payload;
    },
    continue: async () => {
      calls.continued = true;
    },
  };
}

test("interpolate replaces single, multiple, and repeated placeholders", () => {
  assert.equal(
    interpolate("Hello ###name###! Welcome to ###place###, ###name###.", {
      name: "Ada",
      place: "Interceptium",
    }),
    "Hello Ada! Welcome to Interceptium, Ada."
  );
  assert.equal(interpolate("unchanged", {}), "unchanged");
  assert.equal(interpolate("count=###n###", { n: 42 }), "count=42");
});

test("streamCodeBlocks extracts fenced blocks across split chunks and handles END cleanly", async () => {
  const processor = streamCodeBlocks("html");
  const chunks = [
    { text: "Intro ```ht" },
    { text: "ml\n<h1>Hi</h1>\n`" },
    { text: "`` trailing text" },
    { END: true },
  ];

  let collected = "";
  for (const chunk of chunks) {
    for await (const out of processor(chunk)) {
      collected += out;
    }
  }

  assert.equal(collected, "\n<h1>Hi</h1>\n");
});

test("streamCodeBlocks flushes unclosed fence on END without emitting undefined", async () => {
  const processor = streamCodeBlocks("js");
  const chunks = [{ text: "```js\nconst x = 1;" }, { END: true }];

  let collected = "";
  for (const chunk of chunks) {
    for await (const out of processor(chunk)) {
      collected += out;
    }
  }

  assert.equal(collected, "\nconst x = 1;");
});

test("processChunks runs processors in order, yields generated chunks, and flushes END", async () => {
  const seen = [];
  const p1 = async (c) => seen.push(["p1", c]);
  const p2 = async (c) => seen.push(["p2", c]);
  const codeGen = streamCodeBlocks("html");

  async function* source() {
    yield { text: "before ```html<p>ok</p>``` after" };
  }

  const output = [];
  for await (const piece of processChunks([p1, p2], codeGen, source())) {
    output.push(piece);
  }

  assert.equal(output.join(""), "<p>ok</p>");
  assert.deepEqual(seen, [
    ["p1", { text: "before ```html<p>ok</p>``` after" }],
    ["p2", { text: "before ```html<p>ok</p>``` after" }],
    ["p1", { END: true }],
    ["p2", { END: true }],
  ]);
});

test("generatePrompt loads and interpolates a template file", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "interceptium-prompts-"));
  try {
    await fs.writeFile(
      path.join(dir, "greet.txt"),
      "Summarize ###url### in ###lang###.",
      "utf8"
    );
    const prompt = await generatePrompt(
      "greet",
      { url: "https://example.com", lang: "HTML" },
      dir
    );
    assert.equal(prompt, "Summarize https://example.com in HTML.");
    await assert.rejects(() => generatePrompt("missing", {}, dir), /ENOENT/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("SummaryInterceptor keeps default predicate when omitted and supports custom predicate", () => {
  const defaultInterceptor = new SummaryInterceptor();
  assert.equal(defaultInterceptor.name, "SummaryInterceptor");
  assert.equal(defaultInterceptor.requestHandler, null);
  assert.equal(
    defaultInterceptor.test(createMockRequest({ url: "https://paul.kinlan.me/" })),
    true
  );
  assert.equal(
    defaultInterceptor.test(
      createMockRequest({ url: "https://paul.kinlan.me/other" })
    ),
    false
  );

  const custom = new SummaryInterceptor((req) => req.url().endsWith("/blog"));
  assert.equal(
    custom.test(createMockRequest({ url: "https://example.com/blog" })),
    true
  );
});

test("SummaryInterceptor responseHandler summarizes HTML, strips length/encoding headers, and sets contentType", async () => {
  const captured = [];
  const interceptor = new SummaryInterceptor(undefined, {
    model: "mock-model",
    generateText: async (opts) => {
      captured.push(opts);
      return { text: "<article>Summary</article>" };
    },
  });

  const mockResponse = new Response("<html><body>Long article</body></html>", {
    status: 200,
    headers: {
      "content-type": "text/html",
      "content-encoding": "gzip",
      "content-length": "999",
      "x-custom": "keep-me",
    },
  });

  const result = await interceptor.responseHandler(
    createMockRequest({ url: "https://paul.kinlan.me/" }),
    mockResponse
  );

  assert.equal(captured.length, 1);
  assert.equal(captured[0].model, "mock-model");
  assert.equal(captured[0].prompt, "<html><body>Long article</body></html>");
  assert.equal(result.status, 200);
  assert.equal(result.contentType, "text/html; charset=utf-8");
  assert.equal(result.body, "<article>Summary</article>");
  assert.equal(result.headers["x-custom"], "keep-me");
  assert.equal("content-encoding" in result.headers, false);
  assert.equal("content-length" in result.headers, false);
});

test("normalizeHeaders converts Fetch Headers and plain objects", () => {
  assert.deepEqual(normalizeHeaders(new Headers({ "X-Test": "1" })), {
    "x-test": "1",
  });
  assert.deepEqual(normalizeHeaders({ "x-a": "b" }), { "x-a": "b" });
  assert.deepEqual(normalizeHeaders(null), {});
});

test("handleInterceptedRequest continues non-matching requests", async () => {
  const req = createMockRequest({ url: "https://example.com/unmatched" });
  await handleInterceptedRequest(req, [{ test: () => false }], () => {
    throw new Error("fetch should not be called");
  });
  assert.equal(req.calls.continued, true);
  assert.equal(req.calls.responded, null);
});

test("handleInterceptedRequest applies requestHandler overrides and responds with Buffer when no responseHandler", async () => {
  const fetchCalls = [];
  const mockFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return new Response("hello body", {
      status: 201,
      headers: { "content-type": "text/plain", "x-upstream": "yes" },
    });
  };

  const req = createMockRequest({
    url: "https://example.com/api",
    method: "POST",
    headers: { "x-orig": "1" },
    postData: "orig",
  });

  const route = {
    test: (r) => r.url() === "https://example.com/api",
    requestHandler: async () => ({
      url: "https://example.com/api-v2",
      headers: { "x-override": "2" },
      body: "overridden",
    }),
  };

  await handleInterceptedRequest(req, [route], mockFetch);

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "https://example.com/api-v2");
  assert.equal(fetchCalls[0].init.method, "POST");
  assert.deepEqual(fetchCalls[0].init.headers, { "x-override": "2" });
  assert.equal(fetchCalls[0].init.body, "overridden");

  assert.equal(req.calls.continued, false);
  assert.equal(req.calls.responded.status, 201);
  assert.equal(req.calls.responded.contentType, "text/plain");
  assert.equal(req.calls.responded.headers["x-upstream"], "yes");
  assert.equal(Buffer.isBuffer(req.calls.responded.body), true);
  assert.equal(req.calls.responded.body.toString("utf8"), "hello body");
});

test("setupRequestInterception wires page request events to route responseHandler", async () => {
  let requestListener;
  const page = {
    timeout: null,
    interceptionEnabled: false,
    setDefaultNavigationTimeout(value) {
      this.timeout = value;
    },
    async setRequestInterception(value) {
      this.interceptionEnabled = value;
    },
    on(event, handler) {
      if (event === "request") requestListener = handler;
    },
  };

  const interceptor = new SummaryInterceptor(
    (r) => r.url() === "https://example.com/",
    {
      model: "mock",
      generateText: async () => ({ text: "<p>Summarized</p>" }),
    }
  );

  await setupRequestInterception(
    page,
    [interceptor],
    async () =>
      new Response("<p>Original</p>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
  );

  assert.equal(page.timeout, 0);
  assert.equal(page.interceptionEnabled, true);
  assert.equal(typeof requestListener, "function");

  const req = createMockRequest({ url: "https://example.com/" });
  await requestListener(req);
  assert.equal(req.calls.responded.status, 200);
  assert.equal(req.calls.responded.contentType, "text/html; charset=utf-8");
  assert.equal(req.calls.responded.body, "<p>Summarized</p>");
});
