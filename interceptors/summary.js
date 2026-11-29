import { generateText as defaultGenerateText } from "ai";
import { createGroq } from "@ai-sdk/groq";

function toPlainHeaders(headers) {
  if (!headers) return {};
  const entries =
    typeof headers.entries === "function"
      ? Array.from(headers.entries())
      : Object.entries(headers);
  const plain = {};
  for (const [key, value] of entries) {
    const lower = key.toLowerCase();
    if (lower === "content-encoding" || lower === "content-length") continue;
    plain[key] = value;
  }
  return plain;
}

class SummaryInterceptor {
  #test = (request) => {
    const url = new URL(request.url());
    return url.hostname === "paul.kinlan.me" && url.pathname === "/";
  };
  #requestHandler = null;
  #generateText;
  #model;
  #responseHandler = async (request, response) => {
    const headers = toPlainHeaders(response.headers);
    const status = response.status;
    const model =
      this.#model ??
      createGroq({ apiKey: process.env.GROQ_API_KEY })("openai/gpt-oss-120b");

    const result = await this.#generateText({
      model,
      system: `You are a world class expert in summarizing web pages. You take the content of a web page and distill it down to the most important points. You return the summary in markdown format. You return HTML only.`,
      prompt: await response.text(),
    });

    return {
      headers,
      status,
      contentType: "text/html; charset=utf-8",
      body: result.text,
    };
  };

  constructor(test, options = {}) {
    this.name = "SummaryInterceptor";
    if (typeof test === "function") {
      this.#test = test;
    }
    this.#generateText = options.generateText ?? defaultGenerateText;
    this.#model = options.model ?? null;
  }

  get test() {
    return this.#test;
  }

  get requestHandler() {
    return this.#requestHandler;
  }

  get responseHandler() {
    return this.#responseHandler;
  }
}

export { SummaryInterceptor };
