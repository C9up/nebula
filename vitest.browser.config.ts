import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Real-browser layer: what needs a layout engine — scrolling, ResizeObserver,
// measured sizes, the browser's own scroll anchoring — runs in Chromium, which
// jsdom does not lay out at all. Point at a chromium binary via
// NEBULA_CHROMIUM locally; otherwise `playwright install chromium` provides it.
const executablePath = process.env.NEBULA_CHROMIUM;

export default defineConfig({
	test: {
		include: ["tests/browser/**/*.test.ts"],
		browser: {
			enabled: true,
			headless: true,
			provider: playwright({
				launchOptions: executablePath ? { executablePath } : {},
			}),
			instances: [{ browser: "chromium" }],
		},
	},
});
