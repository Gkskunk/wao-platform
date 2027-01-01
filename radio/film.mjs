// Offline QA and optional silent review print. No external media or browser profile.
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const render = process.argv.includes("--render");
const dir = mkdtempSync(join(tmpdir(), "radio-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  for (const width of [375, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 375 ? 812 : 1000 },
      reducedMotion: "reduce",
      offline: true,
    });
    await page.goto(new URL("./station.html", import.meta.url).href);
    assert.equal(await page.locator("#tabs button").count(), 8);
    await page.getByRole("button", { name: "Verse2 placeholder" }).click();
    assert.match(await page.locator("#credit").innerText(), /Not authored/);
    await page.locator("summary").click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator("#play").click();
    await page.locator("#pause").click();
    const count = await page.locator("#meter i").count();
    assert.equal(count, 14);
    for (let i = 0; i < count; i++) {
      assert.ok(
        await page
          .locator(".slide")
          .evaluate(
            (s) =>
              s.scrollHeight <= s.clientHeight + 1 &&
              s.scrollWidth <= s.clientWidth + 1,
          ),
        String(i),
      );
      if (render && width === 1440)
        await page
          .locator(".slide")
          .screenshot({ path: join(dir, i + ".png") });
      await page.locator("#next").click();
    }
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("dialog").isVisible(), false);
    console.log(width, count, "scenes OK");
    await page.close();
  }
} finally {
  await browser.close();
}
if (render) {
  const run = spawnSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-n",
      "-framerate",
      "1/8",
      "-i",
      join(dir, "%d.png"),
      "-vf",
      "scale=1280:720,fps=24,fade=in:d=0.25,fade=out:st=111:d=1",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "WAO-Agent-Radio-Dec31.mp4",
    ],
    { stdio: "inherit" },
  );
  assert.equal(run.status, 0);
}
