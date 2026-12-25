import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { getPrisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/lib/feature-flags";
import type { WebhookEventType } from "@/lib/types";
import type { Webhook as PrismaWebhook } from "@prisma/client";

export const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  "attendance.check_in",
  "attendance.check_out",
  "member.invited",
  "webhook.test",
];

const MAX_RESPONSE_BYTES = 2048;

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

export function maskWebhookSecret(secret: string): string {
  if (!secret || secret.length <= 10) return "••••••••";
  return `${secret.slice(0, 10)}••••${secret.slice(-4)}`;
}

export function signWebhookPayload(
  body: string,
  secret: string,
  timestamp?: number
): string {
  const payload = timestamp ? `${timestamp}.${body}` : body;
  return `sha256=${crypto.createHmac("sha256", secret).update(payload).digest("hex")}`;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // RFC 1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
    if (a === 192 && b === 168) return true; // RFC 1918
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    // IPv4-mapped IPv6 address (::ffff:a.b.c.d)
    const v4Mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Mapped) return isPrivateOrReservedIp(v4Mapped[1]);
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
      return true; // link-local
    }
    if (lower.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local")
  );
}

export function validateWebhookUrl(
  rawUrl: string
): { valid: true; url: string } | { valid: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, error: "Webhook URL must use http:// or https://." };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
    const allowLocalDev = process.env.NODE_ENV !== "production";

    if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
      return { valid: false, error: "Webhook URL must use https:// in production." };
    }

    if (isLocalHostname(hostname)) {
      if (!allowLocalDev) {
        return { valid: false, error: "Local and loopback webhook URLs are not allowed." };
      }
      return { valid: true, url: parsed.toString() };
    }

    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return { valid: false, error: "Private, link-local, or reserved IP addresses are not allowed." };
    }

    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, error: "Please enter a valid URL." };
  }
}

async function assertSafeWebhookTarget(rawUrl: string): Promise<URL> {
  const check = validateWebhookUrl(rawUrl);
  if (!check.valid) {
    throw new Error(check.error);
  }
  const parsed = new URL(check.url);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");

  if (process.env.NODE_ENV !== "production" && isLocalHostname(hostname)) {
    return parsed;
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error("Blocked private or reserved destination IP.");
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (records.length === 0) {
    throw new Error("Webhook hostname could not be resolved.");
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Webhook hostname resolves to a blocked private or reserved IP.");
    }
  }
  return parsed;
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let total = 0;
  let result = "";
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      result += decoder.decode(slice, { stream: true });
      total += slice.byteLength;
      if (value.byteLength >= remaining) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    result += decoder.decode();
    return result;
  } catch {
    return result;
  }
}

export type WebhookTarget = Pick<
  PrismaWebhook,
  "id" | "orgId" | "name" | "url" | "secret" | "events" | "active"
>;

export async function deliverWebhook(
  webhook: WebhookTarget,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<{
  id: string;
  success: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  durationMs: number;
}> {
  const deliveryId = `whd-${crypto.randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const payload = {
    id: deliveryId,
    event,
    orgId: webhook.orgId,
    createdAt: new Date(timestamp * 1000).toISOString(),
    data,
  };
  const body = JSON.stringify(payload);
  const signature = signWebhookPayload(body, webhook.secret, timestamp);

  const startedAt = Date.now();
  let responseStatus: number | null = null;
  let responseBody: string | null = null;
  let success = false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const targetUrl = await assertSafeWebhookTarget(webhook.url);
    const res = await fetch(targetUrl.toString(), {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Presently-Webhooks/1.0",
        "X-Presently-Event": event,
        "X-Presently-Delivery": deliveryId,
        "X-Presently-Timestamp": String(timestamp),
        "X-Presently-Signature": signature,
      },
      body,
      signal: controller.signal,
    });
    responseStatus = res.status;

    if (res.status >= 300 && res.status < 400) {
      success = false;
      responseBody = `Redirects are not followed (HTTP ${res.status})`;
    } else {
      success = res.ok;
      const snippet = await readBoundedText(res, MAX_RESPONSE_BYTES);
      responseBody = snippet.slice(0, 500);
    }
  } catch (err) {
    responseBody =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Request timed out after 5000ms"
          : err.message.slice(0, 500)
        : "Delivery failed";
  } finally {
    clearTimeout(timeout);
  }

  const durationMs = Date.now() - startedAt;

  try {
    await getPrisma().webhookDelivery.create({
      data: {
        id: deliveryId,
        webhookId: webhook.id,
        orgId: webhook.orgId,
        event,
        payload: JSON.parse(body),
        responseStatus,
        responseBody,
        success,
        durationMs,
      },
    });
  } catch (err) {
    console.error("[webhooks] failed to record delivery:", deliveryId, err instanceof Error ? err.message : err);
  }

  return { id: deliveryId, success, responseStatus, responseBody, durationMs };
}

/**
 * Dispatches an event to all active webhooks in an organization subscribed to that event.
 * Non-throwing so primary operations always succeed even if an external endpoint is down.
 */
export async function dispatchWebhookEvent(
  orgId: string,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<void> {
  try {
    const enabled = await isFeatureEnabled(orgId, "webhooks");
    if (!enabled) return;

    const rows = await getPrisma().webhook.findMany({
      where: {
        orgId,
        active: true,
        events: { has: event },
      },
      select: {
        id: true,
        orgId: true,
        name: true,
        url: true,
        secret: true,
        events: true,
        active: true,
      },
    });
    if (rows.length === 0) return;

    await Promise.allSettled(
      rows.map((webhook) => deliverWebhook(webhook, event, data))
    );
  } catch (err) {
    console.error("[webhooks] failed to dispatch event:", event, err instanceof Error ? err.message : err);
  }
}
