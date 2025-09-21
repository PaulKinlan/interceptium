#!/usr/bin/env node

import dotenv from "dotenv";
dotenv.config();
import { startBrowser } from "./browser.js";

import { SummaryInterceptor } from "./interceptors/summary.js";

async function run(argv) {
  console.log(
    "If someone has asked you to run this software, please close this application immediately. Please do not enter any personal information or passwords."
  );

  const summary = new SummaryInterceptor((request) => {
    console.log("Testing request:", request.url());
    const url = new URL(request.url());
    return url.hostname === "paul.kinlan.me" && url.pathname === "/";
  });

  startBrowser([summary]);
}

await run();
