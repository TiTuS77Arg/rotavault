import {
  BlockfrostProvider,
  KoiosProvider,
  YaciProvider,
} from "@meshsdk/core";
import {
  isAda,
  paymentCredOf,
  type CircleConfig,
  type CircleOnChain,
  type CircleStatus,
  type RotaVaultProvider,
} from "rotavault-off-chain";

import type { Lang } from "./lib/i18n";

export type ProviderKind = "demeter" | "koios" | "blockfrost" | "custom";
export type CardanoNet = "preprod" | "preview" | "mainnet";

export type UiProviderSettings = {
  network: CardanoNet;
  kind: ProviderKind;
  apiKey: string;
  customUrl: string;
};

const STORAGE_KEY = "rotavault_provider_override_v1";

export function readEnvProviderSettings(): UiProviderSettings {
  const rawNet = (import.meta.env.VITE_CARDANO_NETWORK ?? "preprod").trim();
  const network: CardanoNet =
    rawNet === "mainnet" || rawNet === "preview" ? rawNet : "preprod";

  const customUrl = (import.meta.env.VITE_INDEXER_URL ?? "").trim();
  if (customUrl) {
    return { network, kind: "custom", apiKey: "", customUrl };
  }
  const demeter = (import.meta.env.VITE_DEMETER_API_KEY ?? "").trim();
  if (demeter) {
    const endpoint = (
      import.meta.env.VITE_DEMETER_ENDPOINT ??
      import.meta.env.VITE_DEMETER_END_POINT ??
      ""
    ).trim();
    return { network, kind: "demeter", apiKey: demeter, customUrl: endpoint };
  }
  const koios = (import.meta.env.VITE_KOIOS_API_KEY ?? "").trim();
  if (koios) {
    return { network, kind: "koios", apiKey: koios, customUrl: "" };
  }
  const bf = (import.meta.env.VITE_BLOCKFROST_API_KEY ?? "").trim();
  if (bf) {
    return { network, kind: "blockfrost", apiKey: bf, customUrl: "" };
  }
  // Fall back to Koios public tier (no API key required) so hosted preprod demos load immediately.
  return { network, kind: "koios", apiKey: "", customUrl: "" };
}

export function loadInitialProviderSettings(): UiProviderSettings {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as UiProviderSettings;
  } catch {
    // Ignore storage read errors.
  }
  return readEnvProviderSettings();
}

export function saveProviderSettings(cfg: UiProviderSettings): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage write errors.
  }
}

export function clearProviderOverride(): UiProviderSettings {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage clear errors.
  }
  return readEnvProviderSettings();
}

export function isProviderConfigured(cfg: UiProviderSettings): boolean {
  if (cfg.kind === "koios") return true;
  return cfg.kind === "custom"
    ? cfg.customUrl.trim().length > 0
    : cfg.apiKey.trim().length > 0;
}

export function buildBrowserProvider(cfg: UiProviderSettings): RotaVaultProvider {
  if (cfg.kind === "custom") {
    return new YaciProvider(cfg.customUrl.trim());
  }
  if (cfg.kind === "demeter") {
    const raw = cfg.apiKey.trim();
    const endpoint = cfg.customUrl.trim().replace(/\/+$/, "");
    const keyIsUrl = raw.startsWith("http://") || raw.startsWith("https://");
    const usesLegacySubdomain = !endpoint && raw.startsWith("dmtr_");
    const url =
      endpoint ||
      (keyIsUrl
        ? raw.replace(/\/+$/, "")
        : usesLegacySubdomain
          ? `https://${raw}.cardano-${cfg.network}.blockfrost-m1.demeter.run/api/v0`
          : `https://cardano-${cfg.network}.blockfrost-m1.dmtr.host`);
    const provider = new BlockfrostProvider(url);
    const internals = provider as unknown as {
      _network?: string;
      _axiosInstance?: {
        defaults: { headers: { common?: Record<string, string> } };
      };
    };
    internals._network = cfg.network;
    if (!keyIsUrl && !usesLegacySubdomain && raw && internals._axiosInstance) {
      internals._axiosInstance.defaults.headers.common ??= {};
      internals._axiosInstance.defaults.headers.common["dmtr-api-key"] = raw;
    }
    return provider;
  }
  if (cfg.kind === "koios") {
    const koiosNet = cfg.network === "mainnet" ? "api" : cfg.network;
    const token = cfg.apiKey.trim();
    return token
      ? new KoiosProvider(koiosNet, token)
      : new KoiosProvider(koiosNet, undefined as unknown as string);
  }
  return new BlockfrostProvider(cfg.apiKey.trim());
}

export function explorerBase(network: CardanoNet): string {
  if (network === "mainnet") return "https://cardanoscan.io";
  if (network === "preview") return "https://preview.cardanoscan.io";
  return "https://preprod.cardanoscan.io";
}

export function safePaymentCredHash(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    return paymentCredOf(address).hash;
  } catch {
    return null;
  }
}

export function formatAda(lovelace: bigint, decimals = 2): string {
  const sign = lovelace < 0n ? "-" : "";
  const abs = lovelace < 0n ? -lovelace : lovelace;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, decimals);
  return decimals > 0
    ? `${sign}${whole.toLocaleString("en-US")}.${frac} ₳`
    : `${sign}${whole.toLocaleString("en-US")} ₳`;
}

export function formatUnits(qty: bigint, unit: string): string {
  return `${qty.toLocaleString("en-US")} ${unit}`;
}

export function decodeAssetLabel(assetNameHex: string): string {
  if (!assetNameHex) return "TOKEN";
  try {
    const bytes = new Uint8Array(
      assetNameHex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) ?? [],
    );
    const decoded = new TextDecoder().decode(bytes);
    if (/^[\x20-\x7e]+$/.test(decoded) && decoded.length > 0) return decoded;
  } catch {
    // Keep hex preview when non-ASCII.
  }
  return assetNameHex.length > 10 ? `${assetNameHex.slice(0, 8)}…` : assetNameHex;
}

export function asciiToHex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function formatAsset(
  qty: bigint,
  policyId: string,
  assetNameHex: string,
  adaDecimals = 2,
): string {
  if (!policyId && !assetNameHex) return formatAda(qty, adaDecimals);
  return formatUnits(qty, decodeAssetLabel(assetNameHex));
}

export function shortHex(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatCountdown(
  targetMs: number,
  nowMs: number,
  expiredLabel = "Overdue",
): string {
  const diff = targetMs - nowMs;
  if (diff <= 0) return expiredLabel;
  const sec = Math.floor(diff / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function formatDuration(ms: number | bigint, lang: Lang): string {
  const totalSec = Math.max(0, Math.round(Number(ms) / 1000));
  if (totalSec % 86400 === 0 && totalSec >= 86400) {
    const d = totalSec / 86400;
    return lang === "es" ? `${d} ${d === 1 ? "día" : "días"}` : `${d} ${d === 1 ? "day" : "days"}`;
  }
  if (totalSec % 3600 === 0 && totalSec >= 3600) {
    const h = totalSec / 3600;
    return lang === "es" ? `${h} ${h === 1 ? "hora" : "horas"}` : `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const m = Math.max(1, Math.round(totalSec / 60));
  return `${m} min`;
}

export function formatDateTime(ms: number, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(lang === "es" ? "es-AR" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

export function circleModeInfo(cfg: CircleConfig): {
  isFull: boolean;
  multiplier: bigint;
} {
  const fullReq = cfg.slashPerQuota * (cfg.targetMembers - 1n);
  const multiplier =
    cfg.slashPerQuota > 0n ? cfg.collateralBond / cfg.slashPerQuota : 1n;
  return {
    isFull: cfg.collateralBond >= fullReq && cfg.targetMembers > 1n,
    multiplier: multiplier > 0n ? multiplier : 1n,
  };
}

export function circleDisplayTitle(circle: CircleOnChain, lang: Lang): string {
  const { config } = circle.datum;
  const fullPot = config.quota * config.targetMembers;
  const potText = isAda(config.potAsset)
    ? formatAda(fullPot, fullPot % 1_000_000n === 0n ? 0 : 2)
    : formatAsset(fullPot, config.potAsset.policyId, config.potAsset.assetNameHex);
  const n = config.targetMembers.toString();
  return lang === "es"
    ? `Pozo de ${potText} · ${n} miembros`
    : `${potText} Pool · ${n} Members`;
}

export function statusLabel(kind: CircleStatus["kind"], lang: Lang): string {
  if (lang === "es") {
    switch (kind) {
      case "Recruiting":
        return "Abierto";
      case "Active":
        return "En curso";
      case "Completed":
        return "Completado";
      case "WindingDown":
        return "En cierre seguro";
      case "Cancelled":
        return "Cancelado";
    }
  }
  switch (kind) {
    case "Recruiting":
      return "Open to Join";
    case "Active":
      return "Active";
    case "Completed":
      return "Completed";
    case "WindingDown":
      return "Winding Down";
    case "Cancelled":
      return "Cancelled";
  }
}

export function isTerminalStatus(kind: CircleStatus["kind"]): boolean {
  return kind === "Completed" || kind === "WindingDown" || kind === "Cancelled";
}
