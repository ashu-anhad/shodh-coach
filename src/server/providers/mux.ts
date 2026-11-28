import { createHmac, createSign, timingSafeEqual } from "node:crypto";

import type { VideoAsset, VideoEvent, VideoProvider } from "./types";

const API = "https://api.mux.com/video/v1";
const TOLERANCE_SEC = 5 * 60; // as the Mux SDKs do

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

interface MuxAsset { id: string; status: VideoAsset["status"]; duration?: number; passthrough?: string; upload_id?: string; playback_ids?: { id: string; policy: string }[]; errors?: { messages?: string[] } }

const signedPlayback = (a: MuxAsset) => a.playback_ids?.find((p) => p.policy === "signed")?.id;

/**
 * Mux over its REST API (no SDK). Videos are created with a signed playback policy only, so a playback id alone plays
 * nothing: each viewer gets a short-lived token (RS256, signed with our signing key) from a route that checks access first.
 */
export class MuxVideo implements VideoProvider {
  readonly name = "mux" as const;
  constructor(private cfg: { tokenId: string; tokenSecret: string; signingKeyId: string; signingKeyPrivate: string; webhookSecret: string; fetch?: typeof fetch }) {}

  private async call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    const res = await (this.cfg.fetch ?? fetch)(`${API}${path}`, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${this.cfg.tokenId}:${this.cfg.tokenSecret}`).toString("base64")}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method !== "POST") return null as T;
    if (!res.ok) throw new Error(`Mux ${method} ${path} failed with ${res.status}`);
    return res.status === 204 ? (null as T) : ((await res.json()) as { data: T }).data;
  }

  async createUpload({ passthrough, corsOrigin }: { passthrough: string; corsOrigin: string }) {
    const u = await this.call<{ id: string; url: string }>("POST", "/uploads", { cors_origin: corsOrigin, new_asset_settings: { playback_policies: ["signed"], passthrough, video_quality: "basic" } });
    return { uploadUrl: u.url, uploadId: u.id };
  }

  async getUpload(uploadId: string) {
    const u = await this.call<{ status: "waiting" | "asset_created" | "errored" | "cancelled" | "timed_out"; asset_id?: string } | null>("GET", `/uploads/${encodeURIComponent(uploadId)}`);
    return u ? { status: u.status, assetId: u.asset_id } : null;
  }

  async getAsset(assetId: string): Promise<VideoAsset | null> {
    const a = await this.call<MuxAsset | null>("GET", `/assets/${encodeURIComponent(assetId)}`);
    return a ? { status: a.status, playbackId: signedPlayback(a), durationSec: a.duration, passthrough: a.passthrough } : null;
  }

  async deleteAsset(assetId: string) {
    await this.call("DELETE", `/assets/${encodeURIComponent(assetId)}`);
  }

  /** `aud: "v"` is a video token; the key id goes in the header, as Mux expects. */
  async playbackToken(playbackId: string, ttlSeconds = 6 * 3600) {
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: this.cfg.signingKeyId }));
    const payload = b64url(JSON.stringify({ sub: playbackId, aud: "v", exp: Math.floor(Date.now() / 1000) + ttlSeconds, kid: this.cfg.signingKeyId }));
    const pem = Buffer.from(this.cfg.signingKeyPrivate, "base64").toString("utf8");
    const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(pem);
    return `${header}.${payload}.${b64url(signature)}`;
  }

  verifyWebhook(rawBody: string, signatureHeader: string, now: Date) {
    const parts = Object.fromEntries(signatureHeader.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
    const t = Number(parts.t);
    if (!parts.t || !parts.v1 || !Number.isFinite(t) || Math.abs(now.getTime() / 1000 - t) > TOLERANCE_SEC) return false;
    const expected = createHmac("sha256", this.cfg.webhookSecret).update(`${parts.t}.${rawBody}`).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(parts.v1);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  parseWebhook(rawBody: string): VideoEvent {
    return parseMuxEvent(rawBody);
  }
}

/** Shared by the live provider and the mock, so tests exercise the same parsing. */
export function parseMuxEvent(rawBody: string): VideoEvent {
  const e = JSON.parse(rawBody) as { id: string; type: string; data: MuxAsset & { asset_id?: string; id: string; error?: { message?: string } } };
  const d = e.data ?? ({} as typeof e.data);
  switch (e.type) {
    case "video.upload.asset_created": return { id: e.id, type: "upload.asset_created", uploadId: d.id, assetId: d.asset_id ?? "" };
    case "video.asset.ready": return { id: e.id, type: "asset.ready", assetId: d.id, uploadId: d.upload_id, playbackId: signedPlayback(d), durationSec: d.duration, passthrough: d.passthrough };
    case "video.asset.errored": return { id: e.id, type: "asset.errored", assetId: d.id, uploadId: d.upload_id, passthrough: d.passthrough, message: d.errors?.messages?.join(" ") };
    case "video.upload.errored":
    case "video.upload.cancelled": return { id: e.id, type: "upload.errored", uploadId: d.id, message: d.error?.message ?? e.type };
    default: return { id: e.id, type: "ignored", name: e.type };
  }
}
