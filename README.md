# Interceptium

Control every request in Chrome via Puppeteer.

This is a proof of concept to see where I can integrate an LLM into the request / response cycle..

Not affiliated with any employer or product.

## Quick Start

Run with default settings (Google/Gemini for text and images):

```bash
npx interceptium
```

Recommended: open DevTools

```bash
npx interceptium --devtools
```

## Requirements

- Node.js
- API keys for the providers you intend to use (see Environment Variables below)

## Environment Variables

Place in a `.env` file at project root or export via your shell:

```
npx interceptium --devtools
```

## Requirements

- Node.js
- API keys for the providers you intend to use (see Environment Variables below)

## Environment Variables

Place in a `.env` file at project root or export via your shell:

- GEMINI_API_KEY or GOOGLE_API_KEY — for Google text and images
- OPENAI_API_KEY — for OpenAI text
- ANTHROPIC_API_KEY — for Anthropic text
- GROQ_API_KEY — for Groq text

The CLI automatically resolves keys from the environment. You can override with flags (`--api-key`, `--image-api-key`).

Example `.env`:

```
GEMINI_API_KEY=your_gemini_key
OPENAI_API_KEY=your_openai_key
ANTHROPIC_API_KEY=your_anthropic_key
GROQ_API_KEY=your_groq_key
```

## CLI Usage

Default command (no subcommand) uses Google/Gemini text and Google/Gemini images.

```
npx fauxmium [options]
```

Provider commands for text:

```
npx fauxmium gemini   [options]
npx fauxmium google   [options]   # alias of gemini
npx fauxmium openai   [options]
npx fauxmium anthropic [options]
npx fauxmium groq     [options]
```

Common options:

- --hostname, -H Default: 127.0.0.1
- --port, -p Default: 3001
- --devtools Open DevTools on launch (default: false)
- --model, -m Text model (provider-specific defaults/choices)
- --api-key Explicit API key for text provider (overrides env)

s

## How It Works

High-level flow:

1. Interceptium launches headful Chrome via Puppeteer.
2. It installs a bundled MV3 extension at runtime and configures it with the proxy host/port.
3. All page navigations and image requests are intercepted.
4. Intercepted requests that match a certain pattern are handled by your code, and you can do what you want with them (e.g., generate HTML or images via AI).
5. The browser renders the returned content.

## License

Apache‑2.0 — see `LICENCE`.

## Contributing

Issues and PRs are welcome. Please describe changes clearly and include repro steps where relevant.
