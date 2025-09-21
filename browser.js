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

function startBrowser(routes) {
  // Main function to launch Puppeteer and set up interception
  (async () => {
    const browser = await puppeteer.launch({
      headless: false,
      defaultViewport: null,
    });

    browser.on("disconnected", () => {
      console.log("Browser disconnected. Exiting...");
      process.exit(0);
    });

    browser.on("targetcreated", async (target) => {
      if (target.type() === "page") {
        const newPage = await target.page();
        await setupRequestInterception(newPage);
      }
    });

    const pages = await browser.pages();

    const warningHtml = await fs.readFile(
      path.join(__dirname, "pages", "warning.html"),
      "utf8"
    );

    for (const page of pages) {
      await setupRequestInterception(page);

      // Before the user starts to use the page, set up a warning to that they know it's not a real browser.
      page.setContent(warningHtml);
    }
  })();

  async function setupRequestInterception(page) {
    // Enable request interception
    page.setDefaultNavigationTimeout(0);
    await page.setRequestInterception(true);
    // Listen for 'request' events
    page.on("request", async (request) => {
      // Check if the request URL matches a specific pattern
      const resourceType = request.resourceType();
      const url = request.url();
      const method = request.method();
      const headers = request.headers();

      for (const route of routes) {
        if (route.test(request)) {
          //request HAS to get handled either in the requestHandler or responseHandler
          const requestHeaders = request.headers();
          const requestMethod = request.method();
          const requestUrl = request.url();
          const requestResourceType = request.resourceType();

          let requestOverride = {};
          if (route.requestHandler) {
            // Modify the request if needed.
            requestOverride = await route.requestHandler(request);
          }

          // We have to handle the request here... right now this means no streaming.
          const response = await fetch(requestUrl, {
            method: requestMethod,
            headers: requestHeaders,
            body:
              requestMethod === "POST" || requestMethod === "PUT"
                ? request.postData()
                : undefined,
          });
          let headers = response.headers;
          let status = response.status;
          let contentType = headers["content-type"] || "text/plain";
          let body = await response.body;

          if (route.responseHandler) {
            // How do we want to edit the response?
            ({ headers, status, contentType, body } =
              await route.responseHandler(request, response));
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
    });
  }
}

export { startBrowser };
