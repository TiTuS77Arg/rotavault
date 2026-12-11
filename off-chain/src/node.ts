import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  KoiosProvider,
  MeshWallet,
  NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import {
  deploymentParamsFromSaved,
  RotaVaultContract,
} from "./contract.js";
import type { DeploymentParams, SavedDeployment } from "./types.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

const defaultDemeterUrl = (network: Network, apiKey: string) =>
  apiKey.startsWith("http://") || apiKey.startsWith("https://")
    ? apiKey.replace(/\/+$/, "")
    : apiKey.startsWith("dmtr_")
      ? `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`
      : `https://cardano-${network}.blockfrost-m1.dmtr.host`;

type BlockfrostInternals = {
  _network?: string;
  _axiosInstance?: {
    defaults: { headers: { common?: Record<string, string> } & Record<string, unknown> };
  };
};

function createDemeterProvider(
  network: Network,
  apiKey: string,
  endpoint?: string,
): BlockfrostProvider {
  const cleanKey = apiKey.trim();
  const cleanEndpoint = endpoint?.trim().replace(/\/+$/, "");
  const keyIsUrl = cleanKey.startsWith("http://") || cleanKey.startsWith("https://");
  const baseUrl = cleanEndpoint || defaultDemeterUrl(network, cleanKey);
  const provider = new BlockfrostProvider(baseUrl);
  const internals = provider as unknown as BlockfrostInternals;
  internals._network = network;
  const usesLegacySubdomain = !cleanEndpoint && cleanKey.startsWith("dmtr_");
  if (!keyIsUrl && !usesLegacySubdomain && cleanKey && internals._axiosInstance) {
    internals._axiosInstance.defaults.headers.common ??= {};
    internals._axiosInstance.defaults.headers.common["dmtr-api-key"] = cleanKey;
  }
  return provider;
}

export type ChainProvider = BlockfrostProvider | KoiosProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "demeter"; network: Network; apiKey: string; endpoint?: string }
  | { kind: "blockfrost"; keyOrUrl: string }
  | { kind: "koios"; network: Network; apiKey: string };

export type RotaVaultEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult =
  | { ok: true; env: RotaVaultEnv }
  | { ok: false; missing: string[] };

/**
 * Load chain configuration respecting cardano-init's `.env` seam:
 *   1. INDEXER_URL set → YaciProvider (local devnet, no API key required).
 *   2. BLOCKFROST_API_KEY set → BlockfrostProvider (official project id or URL).
 *   3. DEMETER_API_KEY set → BlockfrostProvider against Demeter Blockfrost-m1.
 *   4. KOIOS_API_KEY set → KoiosProvider (with bearer token).
 */
export function resolveProviderFromProcessEnv(
  network: Network,
): ProviderConfig | null {
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    return { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  }
  const blockfrostKey = (process.env.BLOCKFROST_API_KEY ?? "").trim();
  if (blockfrostKey) {
    return { kind: "blockfrost", keyOrUrl: blockfrostKey };
  }
  const demeterKey = (process.env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    const endpoint = (
      process.env.DEMETER_ENDPOINT ??
      process.env.DEMETER_END_POINT ??
      ""
    ).trim();
    return {
      kind: "demeter",
      network,
      apiKey: demeterKey,
      endpoint: endpoint || undefined,
    };
  }
  const koiosKey = (process.env.KOIOS_API_KEY ?? "").trim();
  if (koiosKey) {
    return { kind: "koios", network, apiKey: koiosKey };
  }
  return null;
}

export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
  requireMnemonic = true,
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const mnemonicRaw = process.env.MNEMONIC ?? "";
  const missing: string[] = [];

  if (!(network in NETWORK_IDS)) {
    missing.push("CARDANO_NETWORK (preview | preprod | mainnet)");
  }

  const safeNet: Network = network in NETWORK_IDS ? network : "preprod";
  const provider = resolveProviderFromProcessEnv(safeNet);
  if (!provider) {
    missing.push(
      "BLOCKFROST_API_KEY, DEMETER_API_KEY, or KOIOS_API_KEY (or set INDEXER_URL via local devnet)",
    );
  }

  if (requireMnemonic && !mnemonicRaw.trim()) {
    missing.push("MNEMONIC");
  }

  if (missing.length > 0 || !provider) {
    return { ok: false, missing };
  }

  return {
    ok: true,
    env: {
      network: safeNet,
      networkId: NETWORK_IDS[safeNet],
      provider,
      mnemonic: mnemonicRaw.trim() ? mnemonicRaw.trim().split(/\s+/) : [],
    },
  };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  if (config.kind === "demeter") {
    return createDemeterProvider(config.network, config.apiKey, config.endpoint);
  }
  if (config.kind === "koios") {
    const koiosNet = config.network === "mainnet" ? "api" : config.network;
    return new KoiosProvider(koiosNet, config.apiKey);
  }
  return new BlockfrostProvider(config.keyOrUrl);
}

export async function resolveNetwork(
  providerConfig: ProviderConfig,
  network: Network,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (providerConfig.kind !== "yaci") return network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await (provider as YaciProvider).get("genesis");
    if (Number(genesis?.slot_length) > 0) {
      slotLengthMs = Number(genesis.slot_length) * 1000;
    }
    if (Number(genesis?.epoch_length) > 0) {
      epochLength = Number(genesis.epoch_length);
    }
    if (Number.isSafeInteger(genesis?.network_magic)) {
      magic = genesis.network_magic;
    }
  } catch {
    // Yaci Store may omit /genesis; fall back to 1 s slots.
  }
  const block = await (provider as YaciProvider).get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("Devnet returned no latest block to derive slot timing.");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

export async function createWalletFromMnemonic(
  words: string[],
  networkId: 0 | 1,
  provider: ChainProvider,
): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

export async function createRotaVaultFromEnv(
  env: RotaVaultEnv,
  deployment: DeploymentParams,
): Promise<{
  contract: RotaVaultContract;
  wallet: MeshWallet;
  provider: ChainProvider;
  network: NetworkInput;
}> {
  const provider = createProvider(env.provider);
  const wallet = await createWalletFromMnemonic(env.mnemonic, env.networkId, provider);
  const network = await resolveNetwork(env.provider, env.network, provider);
  const contract = new RotaVaultContract({ provider, network, wallet, deployment });
  return { contract, wallet, provider, network };
}

export async function waitForTx(
  provider: ChainProvider,
  txHash: string,
  tries = 90,
  intervalMs = 2_000,
  addressToSync?: string,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const utxos = await provider.fetchUTxOs(txHash);
      if (utxos.length > 0) {
        if (!addressToSync) return;
        const addrUtxos = await provider.fetchAddressUTxOs(addressToSync);
        if (addrUtxos.some((u) => u.input.txHash === txHash)) return;
      }
    } catch {
      // Not indexed yet.
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for confirmation of tx ${txHash}`);
}

export function loadSavedDeployment(path: string): SavedDeployment {
  return JSON.parse(readFileSync(path, "utf-8")) as SavedDeployment;
}

export function loadDeploymentParams(path: string): DeploymentParams {
  return deploymentParamsFromSaved(loadSavedDeployment(path));
}

export function writeSavedDeployment(path: string, data: SavedDeployment): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf-8");
}

export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
