import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DEPLOY_ENV_PATH = path.join(ROOT, ".env.deploy.local");
const LOCAL_ENV_PATH = path.join(ROOT, ".env.local");
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const env = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = cleaned.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = cleaned.slice(0, eqIdx).trim();
    let val = cleaned.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function requireDeployEnv() {
  const env = parseEnvFile(DEPLOY_ENV_PATH);
  if (!env) {
    console.error(
      "[bootstrap] Missing .env.deploy.local. Copy .env.deploy.local.example to .env.deploy.local first."
    );
    process.exit(1);
  }
  return env;
}

async function fetchSupabaseApiKeys(projectRef, accessToken) {
  const url = `https://api.supabase.com/v1/projects/${encodeURIComponent(
    projectRef
  )}/api-keys`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Supabase Management API api-keys failed (${res.status}): ${text.slice(0, 300)}`
    );
  }

  const keys = await res.json();
  if (!Array.isArray(keys)) {
    throw new Error("Unexpected response from Supabase api-keys endpoint");
  }

  const anonObj =
    keys.find((k) => k.name === "anon") ||
    keys.find((k) => k.type === "anon") ||
    keys.find((k) => k.name === "publishable") ||
    keys.find((k) => k.type === "publishable");
  const serviceObj =
    keys.find((k) => k.name === "service_role") ||
    keys.find((k) => k.type === "service_role") ||
    keys.find((k) => k.name === "secret") ||
    keys.find((k) => k.type === "secret");

  return {
    anonKey: anonObj?.api_key || "",
    serviceRoleKey: serviceObj?.api_key || "",
  };
}

async function runEnvSync() {
  const deployEnv = requireDeployEnv();
  const existingLocalEnv = parseEnvFile(LOCAL_ENV_PATH) || {};

  const projectRef = (deployEnv.SUPABASE_PROJECT_REF || "").trim();
  const accessToken = (deployEnv.SUPABASE_ACCESS_TOKEN || "").trim();

  let supabaseUrl = (deployEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  if (!supabaseUrl && projectRef) {
    supabaseUrl = `https://${projectRef}.supabase.co`;
  }

  let anonKey = (deployEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  let serviceKey = (deployEnv.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (projectRef && accessToken && (!anonKey || !serviceKey)) {
    console.log(
      `[env:sync] Fetching missing Supabase API keys for project '${projectRef}'...`
    );
    const fetched = await fetchSupabaseApiKeys(projectRef, accessToken);
    if (!anonKey) anonKey = fetched.anonKey;
    if (!serviceKey) serviceKey = fetched.serviceRoleKey;
  }

  const deployMode = (deployEnv.AVIGHNALINK_MODE || "").trim().toLowerCase();
  const existingUrl = (existingLocalEnv.AVIGHNALINK_URL || "").trim();
  const existingPublicUrl = (
    existingLocalEnv.NEXT_PUBLIC_AVIGHNALINK_URL || ""
  ).trim();
  const cloudDefaultUrl =
    (deployEnv.AVIGHNALINK_PROD_URL || "").trim() ||
    "https://avighnalink.netlify.app";
  const localDefaultUrl =
    (deployEnv.AVIGHNALINK_LOCAL_URL || "").trim() || "http://localhost:2500";

  let avighnaUrl;
  if (deployMode === "cloud") {
    avighnaUrl =
      existingUrl && !existingUrl.includes("localhost")
        ? existingUrl
        : cloudDefaultUrl;
  } else if (deployMode === "local") {
    avighnaUrl =
      existingUrl && existingUrl !== cloudDefaultUrl
        ? existingUrl
        : localDefaultUrl;
  } else {
    // Preserve any user-edited AVIGHNALINK_URL in .env.local rather than wiping it
    avighnaUrl =
      existingUrl ||
      (deployEnv.AVIGHNALINK_PROD_URL || "").trim() ||
      localDefaultUrl;
  }

  const nextPublicAvighnaUrl =
    deployMode === "cloud" && existingPublicUrl.includes("localhost")
      ? avighnaUrl
      : existingPublicUrl || avighnaUrl;

  const deployFallback = (deployEnv.AVIGHNALINK_DEV_FALLBACK || "")
    .trim()
    .toLowerCase();
  const existingFallback = (existingLocalEnv.AVIGHNALINK_DEV_FALLBACK || "")
    .trim()
    .toLowerCase();

  let avighnaDevFallback = "true";
  if (deployFallback === "false") {
    avighnaDevFallback = "false";
  } else if (existingFallback === "false" && deployFallback !== "true") {
    // Preserve explicit AVIGHNALINK_DEV_FALLBACK=false in .env.local
    avighnaDevFallback = "false";
  } else if (deployFallback === "true") {
    avighnaDevFallback = "true";
  } else if (deployMode === "cloud") {
    avighnaDevFallback = "false";
  } else if (existingFallback) {
    avighnaDevFallback = existingFallback;
  }

  const avighnaApiKey = (deployEnv.AVIGHNALINK_API_KEY || "").trim();
  const avighnaWebhookSecret = (
    deployEnv.AVIGHNALINK_WEBHOOK_SECRET || ""
  ).trim();

  const lines = [
    "# Auto-generated by `npm run env:sync` from .env.deploy.local",
    "# Locked local ports: Frontend :3001 | Backend API :8001 | AvighnaLink :2500 (or Cloud)",
    "",
    `NEXT_PUBLIC_APP_URL=${(existingLocalEnv.NEXT_PUBLIC_APP_URL || "http://localhost:3001").trim()}`,
    `BACKEND_URL=${(existingLocalEnv.BACKEND_URL || "http://localhost:8001").trim()}`,
    `PORT=${(existingLocalEnv.PORT || "8001").trim()}`,
    "",
    `NEXT_PUBLIC_SUPABASE_URL=${supabaseUrl}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anonKey}`,
    `SUPABASE_SERVICE_ROLE_KEY=${serviceKey}`,
    "",
    ...(deployMode ? [`AVIGHNALINK_MODE=${deployMode}`] : []),
    `NEXT_PUBLIC_AVIGHNALINK_URL=${nextPublicAvighnaUrl}`,
    `AVIGHNALINK_URL=${avighnaUrl}`,
    `AVIGHNALINK_API_KEY=${avighnaApiKey}`,
    `AVIGHNALINK_WEBHOOK_SECRET=${avighnaWebhookSecret}`,
    `AVIGHNALINK_DEV_FALLBACK=${avighnaDevFallback}`,
    "",
  ];

  fs.writeFileSync(LOCAL_ENV_PATH, lines.join("\n"), "utf8");
  console.log(
    `[env:sync] Wrote .env.local (Frontend :3001, Backend :8001, AvighnaLink ${avighnaUrl}, dev_fallback=${avighnaDevFallback}).`
  );
}

async function runDbMigrate() {
  const deployEnv = requireDeployEnv();
  const projectRef = (deployEnv.SUPABASE_PROJECT_REF || "").trim();
  const accessToken = (deployEnv.SUPABASE_ACCESS_TOKEN || "").trim();

  if (!projectRef || !accessToken) {
    console.error(
      "[db:migrate] SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN are required in .env.deploy.local."
    );
    process.exit(1);
  }

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.log("[db:migrate] No supabase/migrations directory found; skipping.");
    return;
  }

  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  if (sqlFiles.length === 0) {
    console.log("[db:migrate] No .sql migration files found.");
    return;
  }

  const endpoint = `https://api.supabase.com/v1/projects/${encodeURIComponent(
    projectRef
  )}/database/query`;

  for (const file of sqlFiles) {
    const fullPath = path.join(MIGRATIONS_DIR, file);
    const sql = fs.readFileSync(fullPath, "utf8");
    console.log(`[db:migrate] Executing ${file} against ${projectRef}...`);

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Migration '${file}' failed (${res.status}): ${errBody.slice(0, 500)}`
      );
    }

    console.log(`[db:migrate] Applied ${file} successfully.`);
  }
}

async function runDeployEnv() {
  const deployEnv = requireDeployEnv();
  const token = (deployEnv.NETLIFY_AUTH_TOKEN || "").trim();
  const siteId = (deployEnv.NETLIFY_SITE_ID || "").trim();

  if (!token || !siteId) {
    console.log(
      "[deploy:env] NETLIFY_AUTH_TOKEN or NETLIFY_SITE_ID is blank — skipping Netlify sync."
    );
    return;
  }

  const siteRes = await fetch(
    `https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }
  );
  if (!siteRes.ok) {
    const errText = await siteRes.text().catch(() => "");
    throw new Error(
      `Failed to fetch Netlify site '${siteId}' (${siteRes.status}): ${errText.slice(
        0,
        300
      )}`
    );
  }

  const site = await siteRes.json();
  const accountId = site.account_id || site.account_slug;
  if (!accountId) {
    throw new Error("Could not resolve Netlify account_id from site metadata");
  }

  const prodAppUrl =
    (deployEnv.PROD_APP_URL || "").trim() || "https://vaultlink.in";
  const avighnaProdUrl =
    (deployEnv.AVIGHNALINK_PROD_URL || "").trim() ||
    "https://avighnalink.netlify.app";
  const deployFallbackFlag = (deployEnv.AVIGHNALINK_DEV_FALLBACK || "")
    .trim()
    .toLowerCase();
  const supabaseUrl =
    (deployEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim() ||
    (deployEnv.SUPABASE_PROJECT_REF
      ? `https://${deployEnv.SUPABASE_PROJECT_REF.trim()}.supabase.co`
      : "");

  const varsToSync = {
    PROD_APP_URL: prodAppUrl,
    NEXT_PUBLIC_APP_URL: prodAppUrl,
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: (
      deployEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
    ).trim(),
    SUPABASE_SERVICE_ROLE_KEY: (
      deployEnv.SUPABASE_SERVICE_ROLE_KEY || ""
    ).trim(),
    NEXT_PUBLIC_AVIGHNALINK_URL: avighnaProdUrl,
    AVIGHNALINK_URL: avighnaProdUrl,
    AVIGHNALINK_API_KEY: (deployEnv.AVIGHNALINK_API_KEY || "").trim(),
    AVIGHNALINK_WEBHOOK_SECRET: (
      deployEnv.AVIGHNALINK_WEBHOOK_SECRET || ""
    ).trim(),
    AVIGHNALINK_DEV_FALLBACK:
      deployFallbackFlag === "false"
        ? "false"
        : deployFallbackFlag === "true"
        ? "true"
        : avighnaProdUrl && deployEnv.AVIGHNALINK_API_KEY
        ? "false"
        : "true",
  };

  const listUrl = `https://api.netlify.com/api/v1/accounts/${encodeURIComponent(
    accountId
  )}/env?site_id=${encodeURIComponent(siteId)}`;
  const existingRes = await fetch(listUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  const existingVars = existingRes.ok ? await existingRes.json() : [];
  const existingKeys = new Set(
    Array.isArray(existingVars) ? existingVars.map((v) => v.key) : []
  );

  for (const [key, value] of Object.entries(varsToSync)) {
    if (!value) continue;
    const isSecret =
      key.includes("KEY") ||
      key.includes("SECRET") ||
      key.includes("TOKEN");

    if (existingKeys.has(key)) {
      const patchUrl = `https://api.netlify.com/api/v1/accounts/${encodeURIComponent(
        accountId
      )}/env/${encodeURIComponent(key)}?site_id=${encodeURIComponent(siteId)}`;
      const res = await fetch(patchUrl, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          key,
          is_secret: isSecret,
          scopes: ["builds", "functions", "runtime", "post_processing"],
          values: [{ value, context: "all" }],
        }),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => "");
        throw new Error(`Netlify PATCH ${key} failed (${res.status}): ${msg}`);
      }
    } else {
      const res = await fetch(listUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          {
            key,
            is_secret: isSecret,
            scopes: ["builds", "functions", "runtime", "post_processing"],
            values: [{ value, context: "all" }],
          },
        ]),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => "");
        throw new Error(`Netlify POST ${key} failed (${res.status}): ${msg}`);
      }
    }
    console.log(`[deploy:env] Synced ${key} to Netlify site ${siteId}.`);
  }
}

async function main() {
  const cmd = process.argv[2];
  try {
    if (cmd === "env:sync") {
      await runEnvSync();
    } else if (cmd === "db:migrate") {
      await runDbMigrate();
    } else if (cmd === "deploy:env") {
      await runDeployEnv();
    } else if (cmd === "setup") {
      await runEnvSync();
      await runDbMigrate();
    } else {
      console.error(
        "Usage: node scripts/bootstrap.mjs <env:sync|db:migrate|deploy:env|setup>"
      );
      process.exit(1);
    }
  } catch (err) {
    console.error(`[bootstrap:${cmd}] Error:`, err.message || err);
    process.exit(1);
  }
}

main();
