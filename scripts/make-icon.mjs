// 앱 아이콘(build/icon.png, 512×512)을 HTML로 그려 Playwright로 캡처한다.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const out = path.join(process.cwd(), "build", "icon.png");
fs.mkdirSync(path.dirname(out), { recursive: true });

const html = `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:512px;height:512px;display:grid;place-items:center">
  <div style="width:448px;height:448px;border-radius:104px;background:linear-gradient(145deg,#7255e0,#4a2bb0);
              display:grid;place-items:center;box-shadow:inset 0 -10px 0 rgba(0,0,0,.12);position:relative">
    <div style="font:900 190px/1 'Segoe UI',Arial,sans-serif;color:#fff;letter-spacing:-8px;margin-top:-20px">QA</div>
    <div style="position:absolute;bottom:78px;display:flex;gap:18px">
      <span style="width:34px;height:34px;border-radius:50%;background:#4ade80"></span>
      <span style="width:34px;height:34px;border-radius:50%;background:#f87171"></span>
      <span style="width:34px;height:34px;border-radius:50%;background:#fbbf24"></span>
    </div>
  </div>
</div></body></html>`;

const browser = await chromium.launch({ channel: "msedge" }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.setContent(html);
await page.screenshot({ path: out, omitBackground: true });
await browser.close();
console.log("✓", out);
