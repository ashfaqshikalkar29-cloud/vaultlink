import crypto from "node:crypto";

const SLUG_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const ORDER_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const RESERVED_SLUGS = new Set([
  "create",
  "r",
  "api",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
]);

function randomFromAlphabet(alphabet: string, length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateSlug(): string {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = randomFromAlphabet(SLUG_ALPHABET, 6);
    if (!RESERVED_SLUGS.has(candidate)) {
      return candidate;
    }
  }
  return `v${randomFromAlphabet(SLUG_ALPHABET, 6)}`;
}

export function generateOrderCode(): string {
  return `VL-${randomFromAlphabet(ORDER_ALPHABET, 6)}`;
}
