import {
  BlockfrostProvider,
  KoiosProvider,
  YaciProvider,
} from "@meshsdk/core";
import type { RotaVaultProvider } from "rotavault-off-chain";

export type ProviderKind = "blockfrost" | "demeter" | "koios" | "custom";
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
  const bf = (import.meta.env.VITE_BLOCKFROST_API_KEY ?? "").trim();
  if (bf) {
    return { network, kind: "blockfrost", apiKey: bf, customUrl: "" };
  }
  const demeter = (import.meta.env.VITE_DEMETER_API_KEY ?? "").trim();
  if (demeter) {
    return { network, kind: "demeter", apiKey: demeter, customUrl: "" };
  }
  const koios = (import.meta.env.VITE_KOIOS_API_KEY ?? "").trim();
  if (koios) {
    return { network, kind: "koios", apiKey: koios, customUrl: "" };
  }
  return { network, kind: "blockfrost", apiKey: "", customUrl: "" };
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
  return cfg.kind === "custom"
    ? cfg.customUrl.trim().length > 0
    : cfg.apiKey.trim().length > 0;
}

export function buildBrowserProvider(cfg: UiProviderSettings): RotaVaultProvider {
  if (cfg.kind === "custom") {
    return new YaciProvider(cfg.customUrl.trim());
  }
  if (cfg.kind === "demeter") {
    const url = `https://${cfg.apiKey.trim()}.cardano-${cfg.network}.blockfrost-m1.demeter.run/api/v0`;
    return new BlockfrostProvider(url);
  }
  if (cfg.kind === "koios") {
    const koiosNet = cfg.network === "mainnet" ? "api" : cfg.network;
    return new KoiosProvider(koiosNet, cfg.apiKey.trim());
  }
  return new BlockfrostProvider(cfg.apiKey.trim());
}

export function explorerBase(network: CardanoNet): string {
  if (network === "mainnet") return "https://cardanoscan.io";
  if (network === "preview") return "https://preview.cardanoscan.io";
  return "https://preprod.cardanoscan.io";
}

export function formatAda(lovelace: bigint, decimals = 2): string {
  const sign = lovelace < 0n ? "-" : "";
  const abs = lovelace < 0n ? -lovelace : lovelace;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, decimals);
  return decimals > 0
    ? `${sign}${whole.toLocaleString()}.${frac} ₳`
    : `${sign}${whole.toLocaleString()} ₳`;
}

export function formatAsset(
  qty: bigint,
  policyId: string,
  assetNameHex: string,
): string {
  if (!policyId && !assetNameHex) return formatAda(qty);
  let label = assetNameHex.slice(0, 8);
  try {
    const bytes = new Uint8Array(
      assetNameHex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) ?? [],
    );
    const decoded = new TextDecoder().decode(bytes);
    if (/^[\x20-\x7e]+$/.test(decoded) && decoded.length > 0) label = decoded;
  } catch {
    // Keep hex preview.
  }
  return `${qty.toLocaleString()} ${label}`;
}

export function shortHex(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs;
  if (diff <= 0) return "Overdue";
  const sec = Math.floor(diff / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}
