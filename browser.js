import fs from "fs/promises";
import path from "path";
import puppeteer from "puppeteer";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/*
 Routes definition:

  [{
    test: (request) => request.url.pathname === "/html",
    requestHandler: (request) => { ... },
    responseHandler: (request, response) => { ... }
}]

*/

function normalizeHeaders(headers) {
  if (!headers) return {};
  if (typeof headers.entries === "function") {
    return Object.fromEntries(headers.entries());
  }
  return { ...headers };
}

async function handleInterceptedRequest(request, routes, fetchImpl = fetch) {
  const resourceType = request.resourceType();
  const url = request.url();
  const method = request.method();

  for (const route of routes) {
    if (route.test(request)) {
      // Request HAS to get handled either in the requestHandler or responseHandler
      const requestHeaders = request.headers();
      const requestMethod = request.method();
      const requestUrl = request.url();

      let requestOverride = {};
      if (route.requestHandler) {
        // Modify the request if needed.
        requestOverride = (await route.requestHandler(request)) ?? {};
      }

      const fetchUrl = requestOverride.url ?? requestUrl;
      const fetchMethod = requestOverride.method ?? requestMethod;
      const fetchHeaders = requestOverride.headers ?? requestHeaders;
      const fetchBody =
        requestOverride.body !== undefined
          ? requestOverride.body
          : fetchMethod === "POST" || fetchMethod === "PUT"
            ? request.postData()
            : undefined;

      // We have to handle the request here... right now this means no streaming.
      const response = await fetchImpl(fetchUrl, {
        method: fetchMethod,
        headers: fetchHeaders,
        body: fetchBody,
      });

      let headers = normalizeHeaders(response.headers);
      let status = response.status;
      let contentType = headers["content-type"] || "text/plain";
      let body;

      if (route.responseHandler) {
        // How do we want to edit the response?
        const handled = await route.responseHandler(request, response);
        if (handled.headers !== undefined) {
          headers = normalizeHeaders(handled.headers);
        }
        if (handled.status !== undefined) {
          status = handled.status;
        }
        if (handled.contentType !== undefined) {
          contentType = handled.contentType;
        }
        body = handled.body;
      } else {
        body = Buffer.from(await response.arrayBuffer());
      }

      await request.respond({ headers, status, contentType, body });
      return;
    }
  }

  // If it doesn't match, continue the request unmodified
  console.log(
    `Continuing request to: ${url} [${method}] (${resourceType})`
  );
  return await request.continue();
}

async function setupRequestInterception(page, routes, fetchImpl = fetch) {
  // Enable request interception
  page.setDefaultNavigationTimeout(0);
  await page.setRequestInterception(true);
  // Listen for 'request' events
  page.on("request", async (request) => {
    await handleInterceptedRequest(request, routes, fetchImpl);
  });
}

async function startBrowser(routes) {
  // Main function to launch Puppeteer and set up interception
  const browser = await puppeteer.launch({
    headless: false,
    defaultViewport: null,
    args: ["--mute-audio"],
  });

  browser.on("disconnected", () => {
    console.log("Browser disconnected. Exiting...");
    process.exit(0);
  });

  browser.on("targetcreated", async (target) => {
    if (target.type() === "page") {
      const newPage = await target.page();
      await setupRequestInterception(newPage, routes);
    }
  });

  const pages = await browser.pages();

  const warningHtml = await fs.readFile(
    path.join(__dirname, "pages", "warning.html"),
    "utf8"
  );

  for (const page of pages) {
    await setupRequestInterception(page, routes);

    // Before the user starts to use the page, set up a warning so that they know it's not a real browser.
    await page.setContent(warningHtml);
  }

  return browser;
}

export {
  handleInterceptedRequest,
  normalizeHeaders,
  setupRequestInterception,
  startBrowser,
};
