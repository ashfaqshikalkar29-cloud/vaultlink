import { spawn, spawnSync } from "node:child_process";

const TARGET_URL = "http://localhost:3001";
const TUNNEL_URL_REGEX = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

function copyToClipboard(text) {
  const result = spawnSync("clip", [], {
    input: text,
    encoding: "utf8",
    windowsHide: true,
  });
  return !result.error && result.status === 0;
}

function printBanner(tunnelUrl) {
  const webhookUrl = `${tunnelUrl}/api/webhooks/avighnalink`;
  const healthUrl = `${tunnelUrl}/api/health`;
  const copied = copyToClipboard(webhookUrl);

  const line = "=".repeat(78);
  console.log(`\n${line}`);
  console.log(
    copied
      ? "  WEBHOOK URL COPIED TO CLIPBOARD:"
      : "  WEBHOOK URL READY (copy below — clipboard utility unavailable):"
  );
  console.log(`  ${webhookUrl}`);
  console.log("");
  console.log(
    "  Paste directly into https://avighnalink.netlify.app/dashboard -> Webhook URL"
  );
  console.log(`  Health check: ${healthUrl}`);
  console.log(`${line}\n`);
}

function main() {
  console.log(`[tunnel] Starting cloudflared tunnel -> ${TARGET_URL} ...`);

  const child = spawn("cloudflared", ["tunnel", "--url", TARGET_URL], {
    stdio: ["inherit", "pipe", "pipe"],
    windowsHide: false,
  });

  let bannerShown = false;
  let scanBuffer = "";

  const handleOutput = (chunk, targetStream) => {
    const text = chunk.toString("utf8");
    targetStream.write(text);

    if (bannerShown) return;
    scanBuffer = (scanBuffer + text).slice(-8192);
    const match = scanBuffer.match(TUNNEL_URL_REGEX);
    if (match?.[0]) {
      bannerShown = true;
      printBanner(match[0].replace(/\/+$/, ""));
    }
  };

  child.stdout?.on("data", (chunk) => handleOutput(chunk, process.stdout));
  child.stderr?.on("data", (chunk) => handleOutput(chunk, process.stderr));

  child.on("error", (err) => {
    console.error(`[tunnel] Failed to start cloudflared: ${err.message}`);
    process.exit(1);
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code, signal) => {
    if (signal) {
      console.log(`\n[tunnel] cloudflared exited via signal ${signal}`);
      process.exit(0);
    }
    process.exit(code ?? 0);
  });
}

main();
