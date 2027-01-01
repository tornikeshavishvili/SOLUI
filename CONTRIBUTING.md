# Contributing to SOLUI

For a bug report, include the SOLUI commit or CLI version, operating system, Node version, browser, the smallest example that reproduces the issue, and the expected and observed behavior. Use synthetic data in examples and remove credentials and personal data from attachments.

Start with [AI onboarding](docs/16_AI_ONBOARDING.md) and [AGENTS.md](AGENTS.md). Change the authored SOLUI source or the tool that generates the output. Run the smallest check that reproduces the issue, then run the relevant browser checks.

```sh
npm ci
npm test
npx playwright install chromium firefox webkit
npm run test:browser
```

Use the [release verification instructions](docs/12_RELEASE_REVIEW.md#local-verification) for package, integration, and local HTTPS checks. For benchmark changes, record the exact input cohort and keep failed runs in the published results. [Benchmark protocol](benchmark/README.md)

See [SECURITY.md](SECURITY.md) for private vulnerability reporting.
