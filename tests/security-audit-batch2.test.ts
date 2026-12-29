import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { verifyAvighnaLinkWebhookSignature } from "@/lib/avighnalink";
import { createSupabaseAdmin } from "@/lib/supabase";
import {
  createVaultLink,
  createVaultOrder,
  getOrderReceiptBundle,
  updateOrderSessionId,
  updateVaultOrderStatus,
} from "@/lib/db";
import { POST as webhookPost } from "@/app/api/webhooks/avighnalink/route";
import { GET as unlockGet } from "@/app/api/orders/[orderCode]/unlock/route";
import { POST as simulatePost } from "@/app/api/orders/[orderCode]/simulate/route";

const DEV_STORE_PATH = path.join(process.cwd(), ".vaultlink-dev.json");
const ORIG_ENV = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIG_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIG_ENV);
}

function cleanDevStore() {
  if (fs.existsSync(DEV_STORE_PATH)) {
    fs.unlinkSync(DEV_STORE_PATH);
  }
}

async function run() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    restoreEnv();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  try {
    cleanDevStore();

    // 1. Webhook HMAC fail-closed tests
    await test("verifyAvighnaLinkWebhookSignature fails closed when secret missing even with DEV_FALLBACK=true", () => {
      delete process.env.AVIGHNALINK_WEBHOOK_SECRET;
      (process.env as Record<string, string | undefined>).NODE_ENV = "development";
      process.env.AVIGHNALINK_DEV_FALLBACK = "true";

      const result = verifyAvighnaLinkWebhookSignature('{"event":"payment.captured"}', "anything");
      assert.equal(result.valid, false);
      assert.match(result.reason || "", /not configured/i);
    });

    await test("verifyAvighnaLinkWebhookSignature accepts valid HMAC and rejects invalid/truncated", () => {
      const secret = "whsec_batch2_test_secret";
      process.env.AVIGHNALINK_WEBHOOK_SECRET = secret;
      const rawBody = JSON.stringify({ event: "payment.captured", order_id: "ord_123" });
      const validSig = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

      assert.equal(verifyAvighnaLinkWebhookSignature(rawBody, validSig).valid, true);
      assert.equal(verifyAvighnaLinkWebhookSignature(rawBody, `sha256=${validSig}`).valid, true);
      assert.equal(verifyAvighnaLinkWebhookSignature(rawBody, validSig.slice(0, 16)).valid, false);
      assert.equal(verifyAvighnaLinkWebhookSignature(rawBody, "0".repeat(64)).valid, false);
      assert.equal(verifyAvighnaLinkWebhookSignature(rawBody, null).valid, false);
    });

    await test("POST /api/webhooks/avighnalink returns 401 when secret missing or signature invalid", async () => {
      const rawBody = JSON.stringify({ event: "payment.captured", order_id: "ord_missing" });
      delete process.env.AVIGHNALINK_WEBHOOK_SECRET;

      const noSecretReq = new NextRequest("http://localhost:3001/api/webhooks/avighnalink", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: rawBody,
      });
      assert.equal((await webhookPost(noSecretReq)).status, 401);

      process.env.AVIGHNALINK_WEBHOOK_SECRET = "whsec_batch2_route_secret";
      const badSigReq = new NextRequest("http://localhost:3001/api/webhooks/avighnalink", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-avighnalink-signature": "deadbeef",
        },
        body: rawBody,
      });
      assert.equal((await webhookPost(badSigReq)).status, 401);
    });

    // 2. Unpaid link leak protection
    await test("Unpaid orders (PENDING, EXPIRED, REJECTED, FAILED) never leak target_url", async () => {
      const secretUrl = "https://example.com/super-secret-asset-9988";
      const link = await createVaultLink({
        title: "Secret Test Kit",
        description: "Test",
        target_url: secretUrl,
        price_paise: 10000,
        buyer_fee_enabled: false,
        seller_avighnalink_id: "seller@okaxis",
      });

      const statuses = ["PENDING", "EXPIRED", "REJECTED", "FAILED"] as const;
      for (const st of statuses) {
        const order = await createVaultOrder({
          link_id: link.id,
          amount_paise: 10000,
          buyer_fee_paise: 0,
          total_paid_paise: 10000,
          avighnalink_session_id: null,
        });
        if (st !== "PENDING") {
          await updateVaultOrderStatus({ orderCode: order.order_code, status: st });
        }

        const bundle = await getOrderReceiptBundle(order.order_code);
        assert.ok(bundle);
        assert.equal(bundle.target_url, null);

        const req = new NextRequest(`http://localhost:3001/api/orders/${order.order_code}/unlock`);
        const res = await unlockGet(req, { params: Promise.resolve({ orderCode: order.order_code }) });
        assert.equal(res.status, 403);
        const text = await res.text();
        assert.equal(text.includes(secretUrl), false);
      }
    });

    // 3. Simulate blocked in production
    await test("POST /api/orders/[orderCode]/simulate returns 403 in production", async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.AVIGHNALINK_DEV_FALLBACK = "true";

      const req = new NextRequest("http://localhost:3001/api/orders/VL-TEST/simulate", {
        method: "POST",
      });
      const res = await simulatePost(req, { params: Promise.resolve({ orderCode: "VL-TEST" }) });
      assert.equal(res.status, 403);
    });

    // 4. Production fails closed without Supabase env vars
    await test("createSupabaseAdmin throws in production when Supabase credentials are missing", () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      assert.throws(() => createSupabaseAdmin(), /SUPABASE_SERVICE_ROLE_KEY/);
    });

    // 5. Idempotency, duplicate UTR, and terminal state guards
    await test("Replayed webhooks do not double-increment sales, duplicate UTR cannot unlock second order, and EXPIRED/REJECTED cannot re-unlock", async () => {
      const secret = "whsec_replay_test_secret";
      process.env.AVIGHNALINK_WEBHOOK_SECRET = secret;

      const link = await createVaultLink({
        title: "Replay Test Kit",
        description: "Test",
        target_url: "https://example.com/replay-asset",
        price_paise: 5000,
        buyer_fee_enabled: false,
        seller_avighnalink_id: "seller@okaxis",
      });

      const order1 = await createVaultOrder({
        link_id: link.id,
        amount_paise: 5000,
        buyer_fee_paise: 0,
        total_paid_paise: 5000,
        avighnalink_session_id: null,
      });
      await updateOrderSessionId(order1.order_code, "avl_ord_replay_1");

      const sendWebhook = async (payloadObj: Record<string, unknown>) => {
        const raw = JSON.stringify(payloadObj);
        const sig = crypto.createHmac("sha256", secret).update(raw, "utf8").digest("hex");
        const req = new NextRequest("http://localhost:3001/api/webhooks/avighnalink", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-avighnalink-signature": sig,
          },
          body: raw,
        });
        return webhookPost(req);
      };

      const sharedUtr = "112233445566";
      assert.equal(
        (await sendWebhook({ event: "payment.captured", order_id: "avl_ord_replay_1", utr: sharedUtr })).status,
        200
      );
      // Replay same webhook
      assert.equal(
        (await sendWebhook({ event: "payment.captured", order_id: "avl_ord_replay_1", utr: sharedUtr })).status,
        200
      );

      const bundle1 = await getOrderReceiptBundle(order1.order_code);
      assert.equal(bundle1?.order.status, "PAID");
      assert.equal(bundle1?.link.verified_sales_count, 1);

      // Duplicate UTR on a second PENDING order must NOT mark order2 PAID
      const order2 = await createVaultOrder({
        link_id: link.id,
        amount_paise: 5000,
        buyer_fee_paise: 0,
        total_paid_paise: 5000,
        avighnalink_session_id: null,
      });
      await updateOrderSessionId(order2.order_code, "avl_ord_replay_2");
      await sendWebhook({ event: "payment.captured", order_id: "avl_ord_replay_2", utr: sharedUtr });

      const bundle2 = await getOrderReceiptBundle(order2.order_code);
      assert.equal(bundle2?.order.status, "PENDING");
      assert.equal(bundle2?.target_url, null);

      // EXPIRED order must NOT transition back to PAID on late webhook
      const order3 = await createVaultOrder({
        link_id: link.id,
        amount_paise: 5000,
        buyer_fee_paise: 0,
        total_paid_paise: 5000,
        avighnalink_session_id: null,
      });
      await updateOrderSessionId(order3.order_code, "avl_ord_expired_3");
      await updateVaultOrderStatus({ orderCode: order3.order_code, status: "EXPIRED" });
      await sendWebhook({ event: "payment.captured", order_id: "avl_ord_expired_3", utr: "665544332211" });

      const bundle3 = await getOrderReceiptBundle(order3.order_code);
      assert.equal(bundle3?.order.status, "EXPIRED");
      assert.equal(bundle3?.target_url, null);
    });

    console.log(`\nALL ${passed} VAULTLINK BATCH 2 SECURITY TESTS PASSED`);
  } finally {
    restoreEnv();
    cleanDevStore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
