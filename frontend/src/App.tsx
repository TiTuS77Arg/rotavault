import { useCallback, useEffect, useMemo, useState } from "react";
import { BrowserWallet } from "@meshsdk/core";
import {
  ADA_ASSET,
  claimableExitAmounts,
  computePayoutSplit,
  DEFAULT_CREATOR_DEPOSIT,
  deploymentParamsFromSaved,
  isAda,
  paymentCredOf,
  RotaVaultContract,
  RotaVaultReader,
  vestedQuantity,
  type CircleOnChain,
  type SavedDeployment,
  type SettingsOnChain,
  type VestingOnChain,
} from "rotavault-off-chain";

import {
  buildBrowserProvider,
  clearProviderOverride,
  explorerBase,
  formatAda,
  formatAsset,
  formatCountdown,
  isProviderConfigured,
  loadInitialProviderSettings,
  saveProviderSettings,
  shortHex,
  type ProviderKind,
  type UiProviderSettings,
} from "./provider";

type Tab = "circles" | "create" | "vestings" | "contracts";
type WalletOption = { id: string; name: string; icon?: string };
type Notice = { kind: "ok" | "err" | "warn"; text: string; txHash?: string };

export function App() {
  const [providerCfg, setProviderCfg] = useState<UiProviderSettings>(() =>
    loadInitialProviderSettings(),
  );
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [draftProvider, setDraftProvider] = useState<UiProviderSettings>(providerCfg);

  const [deployment, setDeployment] = useState<SavedDeployment | null>(null);
  const [deploymentLoaded, setDeploymentLoaded] = useState(false);

  const [settings, setSettings] = useState<SettingsOnChain | null>(null);
  const [circles, setCircles] = useState<CircleOnChain[]>([]);
  const [vestings, setVestings] = useState<VestingOnChain[]>([]);
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState<Tab>("circles");
  const [selectedCircleId, setSelectedCircleId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletNetId, setWalletNetId] = useState<number | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [installedWallets, setInstalledWallets] = useState<WalletOption[]>([]);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Create-circle form state
  const [mode, setMode] = useState<"community" | "full">("community");
  const [targetMembers, setTargetMembers] = useState(3);
  const [quotaAda, setQuotaAda] = useState("50");
  const [bondMultiplier, setBondMultiplier] = useState(1);
  const [crossAsset, setCrossAsset] = useState(false);
  const [potPolicyId, setPotPolicyId] = useState("");
  const [potAssetNameHex, setPotAssetNameHex] = useState("");
  const [slashAda, setSlashAda] = useState("50");
  const [roundMinutes, setRoundMinutes] = useState("10");
  const [joinMinutes, setJoinMinutes] = useState("60");
  const [vestingPct, setVestingPct] = useState(30);
  const [vestingMinutes, setVestingMinutes] = useState("30");

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/deployment.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SavedDeployment | null) => {
        if (active) {
          setDeployment(data);
          setDeploymentLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setDeployment(null);
          setDeploymentLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const networkId: 0 | 1 = providerCfg.network === "mainnet" ? 1 : 0;
  const configured = isProviderConfigured(providerCfg);
  const deploymentParams = useMemo(
    () => (deployment ? deploymentParamsFromSaved(deployment) : null),
    [deployment],
  );

  const provider = useMemo(
    () => (configured ? buildBrowserProvider(providerCfg) : null),
    [configured, providerCfg],
  );

  const reader = useMemo(() => {
    if (!provider || !deploymentParams) return null;
    try {
      return new RotaVaultReader(provider, deploymentParams, networkId);
    } catch {
      return null;
    }
  }, [provider, deploymentParams, networkId]);

  const contract = useMemo(() => {
    if (!provider || !wallet || !deploymentParams) return null;
    try {
      return new RotaVaultContract({
        provider,
        network: providerCfg.network,
        wallet,
        deployment: deploymentParams,
      });
    } catch {
      return null;
    }
  }, [provider, wallet, deploymentParams, providerCfg.network]);

  const refresh = useCallback(async () => {
    if (!reader) return;
    setLoading(true);
    try {
      const [s, cs, vs] = await Promise.all([
        reader.fetchSettings(),
        reader.fetchCircles(),
        reader.fetchVestings(walletAddress ?? undefined),
      ]);
      setSettings(s);
      setCircles(cs);
      setVestings(vs);
    } catch (err) {
      setNotice({
        kind: "err",
        text: `Failed to query ${providerCfg.network}: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  }, [reader, walletAddress, providerCfg.network]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openWalletPicker = async () => {
    const raw = await BrowserWallet.getInstalledWallets();
    setInstalledWallets(
      raw.map((w) => ({
        id: (w as { id?: string; name: string }).id ?? w.name,
        name: w.name,
        icon: w.icon,
      })),
    );
    setWalletModalOpen(true);
  };

  const connectWallet = async (walletId: string) => {
    try {
      const enabled = await BrowserWallet.enable(walletId);
      const addr = await enabled.getChangeAddress();
      const net = await enabled.getNetworkId();
      setWallet(enabled);
      setWalletAddress(addr);
      setWalletNetId(net);
      setWalletModalOpen(false);
      setNotice(null);
    } catch (err) {
      setNotice({
        kind: "err",
        text: `Wallet connection failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const runTx = async (
    label: string,
    build: (c: RotaVaultContract) => Promise<{
      sign: () => Promise<unknown>;
      submit: () => Promise<unknown>;
      txHash: string;
    }>,
    after?: () => void,
  ) => {
    if (!contract) {
      setNotice({ kind: "warn", text: "Connect a CIP-30 preprod wallet first." });
      return;
    }
    setBusyLabel(label);
    setNotice(null);
    try {
      const built = await build(contract);
      await built.sign();
      await built.submit();
      setNotice({
        kind: "ok",
        text: `${label} submitted. It will appear after the next preprod block (~20 s).`,
        txHash: built.txHash,
      });
      after?.();
      window.setTimeout(() => void refresh(), 22_000);
    } catch (err) {
      setNotice({
        kind: "err",
        text: `${label} failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const myCredHash = useMemo(() => {
    if (!walletAddress) return null;
    try {
      return paymentCredOf(walletAddress).hash;
    } catch {
      return null;
    }
  }, [walletAddress]);

  const totalTvlLovelace = useMemo(
    () =>
      circles.reduce((acc, c) => {
        const ada = c.utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity;
        return acc + BigInt(ada ?? "0");
      }, 0n),
    [circles],
  );

  const selectedCircle = useMemo(
    () => circles.find((c) => c.datum.circleId === selectedCircleId) ?? null,
    [circles, selectedCircleId],
  );

  // Derived preview for Create Circle form
  const effectiveMultiplier = mode === "full" ? Math.max(1, targetMembers - 1) : bondMultiplier;
  const parsedQuota = (() => {
    const n = Number(quotaAda);
    if (!Number.isFinite(n) || n <= 0) return 0n;
    return crossAsset ? BigInt(Math.floor(n)) : BigInt(Math.round(n * 1_000_000));
  })();
  const parsedSlash = crossAsset
    ? BigInt(Math.max(0, Math.round((Number(slashAda) || 0) * 1_000_000)))
    : parsedQuota;
  const parsedBond = parsedSlash * BigInt(effectiveMultiplier);
  const feeBps = settings?.datum.current.feeBps ?? 200n;
  const minOutputAda = settings?.datum.current.minOutputAda ?? 2_000_000n;
  const fullPot = parsedQuota * BigInt(targetMembers);
  const previewSplit = computePayoutSplit(
    fullPot,
    feeBps,
    BigInt(vestingPct * 100),
    !crossAsset,
    minOutputAda,
  );
  const rawFee = (fullPot * feeBps) / 10_000n;
  const createValidationError = useMemo(() => {
    if (!settings) return "Settings reference UTxO not loaded yet.";
    if (parsedQuota < settings.datum.current.minQuota) return "Quota is below protocol minimum.";
    if (!crossAsset) {
      if (parsedQuota < minOutputAda) return `Minimum ADA quota is ${formatAda(minOutputAda)}.`;
      if (rawFee > 0n && rawFee < minOutputAda) {
        return `Full pot fee (${formatAda(rawFee)}) must be at least ${formatAda(minOutputAda)} to clear min-UTxO. Increase quota or members.`;
      }
      if (vestingPct > 0 && previewSplit.vested < minOutputAda) {
        return `Vested tranche must be at least ${formatAda(minOutputAda)} when vesting is enabled.`;
      }
      if (previewSplit.instant < minOutputAda) {
        return `Instant payout must be at least ${formatAda(minOutputAda)}.`;
      }
    } else {
      if (!/^[0-9a-fA-F]{56}$/.test(potPolicyId.trim())) {
        return "Pot asset policy ID must be 56 hex characters.";
      }
      if (!/^[0-9a-fA-F]{0,64}$/.test(potAssetNameHex.trim())) {
        return "Pot asset name must be valid hex (up to 32 bytes).";
      }
      if (parsedSlash < minOutputAda) {
        return `Collateral slash per quota must be at least ${formatAda(minOutputAda)}.`;
      }
    }
    if ((Number(roundMinutes) || 0) <= 0) return "Round duration must be > 0 minutes.";
    if ((Number(joinMinutes) || 0) <= 2) return "Join deadline must be > 2 minutes from now.";
    if (vestingPct > 0 && (Number(vestingMinutes) || 0) <= 0) {
      return "Vesting duration must be > 0 minutes when vesting > 0%.";
    }
    return null;
  }, [
    settings,
    parsedQuota,
    crossAsset,
    minOutputAda,
    rawFee,
    vestingPct,
    previewSplit,
    potPolicyId,
    potAssetNameHex,
    parsedSlash,
    roundMinutes,
    joinMinutes,
    vestingMinutes,
  ]);

  const exp = explorerBase(providerCfg.network);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createValidationError) return;
    const roundMs = Math.round(Number(roundMinutes) * 60_000);
    const joinDeadlineMs = Date.now() + Math.round(Number(joinMinutes) * 60_000);
    const vestingMs = vestingPct > 0 ? Math.round(Number(vestingMinutes) * 60_000) : 0;
    const potAsset = crossAsset
      ? {
          policyId: potPolicyId.trim().toLowerCase(),
          assetNameHex: potAssetNameHex.trim().toLowerCase(),
        }
      : ADA_ASSET;
    let createdId = "";
    await runTx(
      "Create circle",
      async (c) => {
        const res = await c.createCircle({
          targetMembers,
          potAsset,
          collateralAsset: ADA_ASSET,
          quota: parsedQuota,
          collateralBond: parsedBond,
          slashPerQuota: parsedSlash,
          roundDurationMs: roundMs,
          joinDeadlineMs,
          vestingBps: vestingPct * 100,
          vestingDurationMs: vestingMs,
          creatorDeposit: DEFAULT_CREATOR_DEPOSIT,
        });
        createdId = res.circleId;
        return res.built;
      },
      () => {
        setSelectedCircleId(createdId || null);
        setTab("circles");
      },
    );
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">RV</div>
          <div>
            <h1>RotaVault</h1>
            <small>
              On-chain ROSCA · {providerCfg.network.toUpperCase()} · ContractsLibrary v0.2.0
            </small>
          </div>
        </div>
        <div className="toolbar">
          <button
            className="btn"
            onClick={() => {
              setDraftProvider(providerCfg);
              setProviderModalOpen(true);
            }}
          >
            Provider: {providerCfg.kind} {configured ? "●" : "○"}
          </button>
          <button className="btn" onClick={() => void refresh()} disabled={!reader || loading}>
            {loading ? "Syncing…" : "Refresh"}
          </button>
          {walletAddress ? (
            <button
              className="btn"
              onClick={() => {
                setWallet(null);
                setWalletAddress(null);
                setWalletNetId(null);
              }}
              title={walletAddress}
            >
              {shortHex(walletAddress, 11, 6)} · Disconnect
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => void openWalletPicker()}>
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      <section className="hero">
        <div>
          <h2>Rotating savings vaults without trusting a coordinator.</h2>
          <p>
            Form a circle of 2–12 members with locked collateral, deterministic payout turns,
            permissionless default slashing, optional linear vesting on payouts, and zero price
            oracles. Powered by Cardano Plutus V3 and IOG&apos;s ContractsLibrary.
          </p>
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button
            className="btn btn-primary"
            onClick={() => {
              setSelectedCircleId(null);
              setTab("create");
            }}
          >
            + Launch Circle
          </button>
        </div>
      </section>

      <section className="stats">
        <div className="stat">
          <div className="stat-label">Live Circles</div>
          <div className="stat-value">{circles.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">ADA Locked</div>
          <div className="stat-value">{formatAda(totalTvlLovelace)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Protocol Fee</div>
          <div className="stat-value">
            {settings ? `${(Number(settings.datum.current.feeBps) / 100).toFixed(2)}%` : "—"}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Active Vestings</div>
          <div className="stat-value">{vestings.length}</div>
        </div>
      </section>

      {!configured && (
        <div className="banner warn">
          <span>
            No Cardano {providerCfg.network} provider key configured. Set{" "}
            <code className="mono">VITE_BLOCKFROST_API_KEY</code>,{" "}
            <code className="mono">VITE_DEMETER_API_KEY</code>, or{" "}
            <code className="mono">VITE_KOIOS_API_KEY</code> in{" "}
            <code className="mono">frontend/.env.local</code> (see{" "}
            <code className="mono">frontend/.env.example</code>) or paste a key for this session.
          </span>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              setDraftProvider(providerCfg);
              setProviderModalOpen(true);
            }}
          >
            Configure Key
          </button>
        </div>
      )}

      {deploymentLoaded && !deployment && (
        <div className="banner warn">
          <span>
            No deployment manifest loaded (<code className="mono">deployments/preprod.json</code>
            ). Run <code className="mono">just -f off-chain/Justfile deploy</code> first, then
            restart <code className="mono">just frontend</code>.
          </span>
        </div>
      )}

      {walletNetId !== null && walletNetId !== networkId && (
        <div className="banner err">
          <span>
            Wallet network mismatch: switch your CIP-30 wallet to{" "}
            <strong>{providerCfg.network}</strong>.
          </span>
        </div>
      )}

      {busyLabel && (
        <div className="banner">
          <span>Building and awaiting signature for: <strong>{busyLabel}</strong>…</span>
        </div>
      )}

      {notice && (
        <div className={`banner ${notice.kind}`}>
          <span>
            {notice.text}{" "}
            {notice.txHash && (
              <a
                className="mono"
                href={`${exp}/transaction/${notice.txHash}`}
                target="_blank"
                rel="noreferrer"
              >
                {shortHex(notice.txHash, 12, 8)} ↗
              </a>
            )}
          </span>
          <button className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <nav className="tabs">
        <button
          className={`tab ${tab === "circles" ? "active" : ""}`}
          onClick={() => {
            setSelectedCircleId(null);
            setTab("circles");
          }}
        >
          Circles ({circles.length})
        </button>
        <button
          className={`tab ${tab === "create" ? "active" : ""}`}
          onClick={() => setTab("create")}
        >
          Create Circle
        </button>
        <button
          className={`tab ${tab === "vestings" ? "active" : ""}`}
          onClick={() => setTab("vestings")}
        >
          My Vestings ({vestings.length})
        </button>
        <button
          className={`tab ${tab === "contracts" ? "active" : ""}`}
          onClick={() => setTab("contracts")}
        >
          Contracts &amp; Settings
        </button>
      </nav>

      {tab === "circles" && !selectedCircle && (
        circles.length === 0 ? (
          <div className="empty">
            {configured && deployment
              ? "No open circles found on-chain yet. Launch the first one or refresh after confirmation."
              : "Configure a preprod provider key to inspect live RotaVault circles."}
          </div>
        ) : (
          <div className="grid">
            {circles.map((c) => {
              const { datum } = c;
              const cfg = datum.config;
              const statusKey = datum.status.kind.toLowerCase();
              const potLabel = formatAsset(
                cfg.quota,
                cfg.potAsset.policyId,
                cfg.potAsset.assetNameHex,
              );
              const bondLabel = formatAsset(
                cfg.collateralBond,
                cfg.collateralAsset.policyId,
                cfg.collateralAsset.assetNameHex,
              );
              const deadlineMs =
                datum.status.kind === "Recruiting"
                  ? Number(cfg.joinDeadlineMs)
                  : datum.status.kind === "Active"
                    ? Number(datum.status.roundDeadlineMs)
                    : null;
              return (
                <article
                  key={datum.circleId}
                  className="card card-interactive"
                  onClick={() => setSelectedCircleId(datum.circleId)}
                >
                  <div className="row">
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                      Circle #{datum.circleId.slice(0, 10)}
                    </span>
                    <span className={`pill pill-${statusKey}`}>{datum.status.kind}</span>
                  </div>
                  <div className="kv-grid">
                    <div>
                      <div className="kv-label">Quota / Round</div>
                      <div className="kv-val">{potLabel}</div>
                    </div>
                    <div>
                      <div className="kv-label">Collateral Bond</div>
                      <div className="kv-val">{bondLabel}</div>
                    </div>
                    <div>
                      <div className="kv-label">Members</div>
                      <div className="kv-val">
                        {datum.members.length} / {cfg.targetMembers.toString()}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">
                        {datum.status.kind === "Active"
                          ? `Round ${Number(datum.status.round) + 1} Left`
                          : "Join Window"}
                      </div>
                      <div className="kv-val">
                        {deadlineMs !== null ? formatCountdown(deadlineMs, nowMs) : "Terminal"}
                      </div>
                    </div>
                  </div>
                  <div className="row">
                    <span className="pill pill-subtle">
                      {cfg.vestingBps > 0n
                        ? `${Number(cfg.vestingBps) / 100}% vested`
                        : "100% instant"}
                    </span>
                    <span className="pill pill-subtle">
                      {isAda(cfg.potAsset) ? "ADA pool" : "Cross-asset"}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {tab === "circles" && selectedCircle && (
        <CircleDetail
          circle={selectedCircle}
          myCredHash={myCredHash}
          nowMs={nowMs}
          busy={busyLabel !== null}
          explorer={exp}
          minOutputAda={minOutputAda}
          onBack={() => setSelectedCircleId(null)}
          onAction={runTx}
        />
      )}

      {tab === "create" && (
        <form className="card" style={{ marginTop: 20, maxWidth: 740 }} onSubmit={handleCreate}>
          <div className="row">
            <h3 style={{ margin: 0 }}>Create a RotaVault Circle</h3>
            <div className="toolbar">
              <button
                type="button"
                className={`btn btn-sm ${mode === "community" ? "btn-primary" : ""}`}
                onClick={() => setMode("community")}
              >
                Mode A · Community Bond
              </button>
              <button
                type="button"
                className={`btn btn-sm ${mode === "full" ? "btn-primary" : ""}`}
                onClick={() => setMode("full")}
              >
                Mode B · Full Trustless
              </button>
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Members (2–12)</label>
              <input
                type="number"
                min={2}
                max={12}
                value={targetMembers}
                onChange={(e) =>
                  setTargetMembers(Math.min(12, Math.max(2, Number(e.target.value) || 2)))
                }
              />
            </div>

            <div className="field">
              <label>{crossAsset ? "Quota per round (base units)" : "Quota per round (ADA)"}</label>
              <input
                type="number"
                min={crossAsset ? 1 : 2}
                step={crossAsset ? "1" : "1"}
                value={quotaAda}
                onChange={(e) => setQuotaAda(e.target.value)}
              />
            </div>

            {mode === "community" ? (
              <div className="field">
                <label>Collateral multiple (× slash per quota)</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, targetMembers - 1)}
                  value={bondMultiplier}
                  onChange={(e) => setBondMultiplier(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            ) : (
              <div className="field">
                <label>Collateral multiple (full trustless)</label>
                <input type="text" disabled value={`${effectiveMultiplier}× (covers all remaining turns)`} />
              </div>
            )}

            <div className="field">
              <label>Round duration (minutes)</label>
              <input
                type="number"
                min={1}
                value={roundMinutes}
                onChange={(e) => setRoundMinutes(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Join deadline (minutes from now)</label>
              <input
                type="number"
                min={3}
                value={joinMinutes}
                onChange={(e) => setJoinMinutes(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Vested payout share ({vestingPct}% via ContractsLibrary)</label>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={vestingPct}
                onChange={(e) => setVestingPct(Number(e.target.value))}
              />
            </div>

            {vestingPct > 0 && (
              <div className="field">
                <label>Linear vesting duration (minutes)</label>
                <input
                  type="number"
                  min={1}
                  value={vestingMinutes}
                  onChange={(e) => setVestingMinutes(e.target.value)}
                />
              </div>
            )}

            <div className="field full">
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={crossAsset}
                  onChange={(e) => setCrossAsset(e.target.checked)}
                />
                Cross-asset circle (ADA collateral backing a Cardano native asset pot)
              </label>
            </div>

            {crossAsset && (
              <>
                <div className="field full">
                  <label>Pot asset policy ID (56 hex chars)</label>
                  <input
                    value={potPolicyId}
                    onChange={(e) => setPotPolicyId(e.target.value)}
                    placeholder="e.g. 5555..."
                  />
                </div>
                <div className="field">
                  <label>Pot asset name (hex)</label>
                  <input
                    value={potAssetNameHex}
                    onChange={(e) => setPotAssetNameHex(e.target.value)}
                    placeholder="e.g. 745553444d (tUSDM)"
                  />
                </div>
                <div className="field">
                  <label>Slash per missed quota (ADA collateral)</label>
                  <input
                    type="number"
                    min={2}
                    value={slashAda}
                    onChange={(e) => setSlashAda(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>

          <div className="card" style={{ background: "var(--surface-2)" }}>
            <div className="kv-grid">
              <div>
                <div className="kv-label">Full Round Pot</div>
                <div className="kv-val">
                  {crossAsset ? `${fullPot.toLocaleString()} units` : formatAda(fullPot)}
                </div>
              </div>
              <div>
                <div className="kv-label">Required Bond / Member</div>
                <div className="kv-val">{formatAda(parsedBond)}</div>
              </div>
              <div>
                <div className="kv-label">Snapshotted Protocol Fee ({Number(feeBps) / 100}%)</div>
                <div className="kv-val">
                  {crossAsset ? `${previewSplit.fee.toLocaleString()} units` : formatAda(previewSplit.fee)}
                </div>
              </div>
              <div>
                <div className="kv-label">Winner Split (Instant / Vested)</div>
                <div className="kv-val">
                  {crossAsset
                    ? `${previewSplit.instant.toLocaleString()} / ${previewSplit.vested.toLocaleString()}`
                    : `${formatAda(previewSplit.instant)} / ${formatAda(previewSplit.vested)}`}
                </div>
              </div>
            </div>
            <small style={{ color: "var(--muted)" }}>
              Includes a refundable {formatAda(DEFAULT_CREATOR_DEPOSIT)} creator vault deposit
              returned when the circle NFT is burned.
            </small>
          </div>

          {createValidationError && (
            <div className="banner warn" style={{ marginTop: 0 }}>
              <span>{createValidationError}</span>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={Boolean(createValidationError) || !wallet || busyLabel !== null}
          >
            {wallet ? "Mint Circle Thread NFT & Launch" : "Connect Wallet to Launch"}
          </button>
        </form>
      )}

      {tab === "vestings" && (
        vestings.length === 0 ? (
          <div className="empty">
            {walletAddress
              ? "No ContractsLibrary linear vesting outputs found for your connected wallet."
              : "Connect a wallet (or view any enterprise vesting outputs) to claim vested prize tranches."}
          </div>
        ) : (
          <div className="grid">
            {vestings.map((v) => {
              const asset = v.datum.vesting[0];
              const start = Number(v.datum.startTimeMs);
              const end = Number(v.datum.endTimeMs);
              const vested = asset
                ? vestedQuantity(asset.total, v.datum.startTimeMs, v.datum.endTimeMs, BigInt(nowMs))
                : 0n;
              const pct =
                asset && asset.total > 0n
                  ? Math.min(100, Math.round((Number(vested) / Number(asset.total)) * 100))
                  : 100;
              const canClaim =
                walletAddress !== null &&
                myCredHash === v.datum.beneficiary.hash &&
                nowMs > start;
              return (
                <article
                  key={`${v.utxo.input.txHash}#${v.utxo.input.outputIndex}`}
                  className="card"
                >
                  <div className="row">
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                      Vesting #{v.utxo.input.txHash.slice(0, 10)}
                    </span>
                    <span className="pill pill-active">{pct}% vested</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  {asset && (
                    <div className="kv-grid">
                      <div>
                        <div className="kv-label">Total Schedule</div>
                        <div className="kv-val">
                          {formatAsset(asset.total, asset.policyId, asset.assetNameHex)}
                        </div>
                      </div>
                      <div>
                        <div className="kv-label">Vested Now</div>
                        <div className="kv-val">
                          {formatAsset(vested, asset.policyId, asset.assetNameHex)}
                        </div>
                      </div>
                      <div>
                        <div className="kv-label">Fully Unlocks</div>
                        <div className="kv-val">{formatCountdown(end, nowMs)}</div>
                      </div>
                      <div>
                        <div className="kv-label">UTxO</div>
                        <div className="kv-val">
                          <a
                            href={`${exp}/transaction/${v.utxo.input.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {v.utxo.input.txHash.slice(0, 8)}… ↗
                          </a>
                        </div>
                      </div>
                    </div>
                  )}
                  <button
                    className="btn btn-primary"
                    disabled={!canClaim || busyLabel !== null}
                    onClick={() =>
                      void runTx("Claim vested payout", (c) =>
                        c.claimVesting(v, Math.max(start + 1_000, nowMs - 10_000)),
                      )
                    }
                  >
                    {nowMs >= end ? "Claim Full Amount" : "Claim Vested Portion"}
                  </button>
                </article>
              );
            })}
          </div>
        )
      )}

      {tab === "contracts" && (
        <div className="card" style={{ marginTop: 20 }}>
          <h3 style={{ margin: 0 }}>Deployed Validators ({deployment?.network ?? providerCfg.network})</h3>
          {deployment ? (
            <>
              {(
                [
                  ["Circle Multivalidator Address", deployment.scripts.circleAddress, "address"],
                  ["Circle Thread-NFT Policy ID", deployment.scripts.circlePolicyId, "tokenPolicy"],
                  ["Settings Multivalidator Address", deployment.scripts.settingsAddress, "address"],
                  ["Settings Singleton Policy ID", deployment.scripts.settingsPolicyId, "tokenPolicy"],
                  ["Settlement Withdraw-0 Script Hash", deployment.scripts.settlementHash, null],
                  ["Settlement Reward Address", deployment.scripts.settlementRewardAddress, null],
                  ["Linear Vesting Address (ContractsLibrary)", deployment.scripts.linearVestingAddress, "address"],
                  ["Linear Vesting Script Hash", deployment.scripts.linearVestingHash, null],
                  ["Settings Bootstrap TX", deployment.txs.settingsBootstrapTx, "transaction"],
                  ["Settlement Registration TX", deployment.txs.settlementRegisterTx, "transaction"],
                  ...(deployment.txs.refScriptTxs
                    ? ([
                        ["CIP-33 Ref Script TX (circle)", deployment.txs.refScriptTxs.circle, "transaction"],
                        ["CIP-33 Ref Script TX (settlement)", deployment.txs.refScriptTxs.settlement, "transaction"],
                        ["CIP-33 Ref Script TX (linear_vesting)", deployment.txs.refScriptTxs.linearVesting, "transaction"],
                      ] as const)
                    : []),
                ] as const
              ).map(([label, value, route]) => (
                <div key={label} className="field">
                  <label>{label}</label>
                  <div className="code-line">
                    <span>{value}</span>
                    {route && (
                      <a href={`${exp}/${route}/${value}`} target="_blank" rel="noreferrer">
                        Explorer ↗
                      </a>
                    )}
                  </div>
                </div>
              ))}
              {settings && (
                <div className="kv-grid" style={{ marginTop: 8 }}>
                  <div>
                    <div className="kv-label">Treasury</div>
                    <div className="kv-val">{shortHex(settings.datum.current.treasury, 14, 8)}</div>
                  </div>
                  <div>
                    <div className="kv-label">Active Fee</div>
                    <div className="kv-val">{settings.datum.current.feeBps.toString()} bps</div>
                  </div>
                  <div>
                    <div className="kv-label">Member Bounds</div>
                    <div className="kv-val">
                      {settings.datum.current.minMembers.toString()} –{" "}
                      {settings.datum.current.maxMembers.toString()}
                    </div>
                  </div>
                  <div>
                    <div className="kv-label">Min Output ADA</div>
                    <div className="kv-val">{formatAda(settings.datum.current.minOutputAda)}</div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              No deployment manifest synced yet.
            </p>
          )}
        </div>
      )}

      {providerModalOpen && (
        <div className="modal-backdrop" onClick={() => setProviderModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Cardano Provider Settings</h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
              Stored in <code className="mono">sessionStorage</code> only for this browser tab.
            </p>
            <div className="field">
              <label>Network</label>
              <select
                value={draftProvider.network}
                onChange={(e) =>
                  setDraftProvider({
                    ...draftProvider,
                    network: e.target.value as UiProviderSettings["network"],
                  })
                }
              >
                <option value="preprod">preprod</option>
                <option value="preview">preview</option>
                <option value="mainnet">mainnet</option>
              </select>
            </div>
            <div className="field">
              <label>Provider</label>
              <select
                value={draftProvider.kind}
                onChange={(e) =>
                  setDraftProvider({
                    ...draftProvider,
                    kind: e.target.value as ProviderKind,
                  })
                }
              >
                <option value="blockfrost">Blockfrost</option>
                <option value="demeter">Demeter (Blockfrost-m1)</option>
                <option value="koios">Koios</option>
                <option value="custom">Custom Blockfrost URL / Yaci</option>
              </select>
            </div>
            {draftProvider.kind === "custom" ? (
              <div className="field">
                <label>Base URL</label>
                <input
                  value={draftProvider.customUrl}
                  onChange={(e) =>
                    setDraftProvider({ ...draftProvider, customUrl: e.target.value })
                  }
                  placeholder="http://localhost:8080/api/v1/"
                />
              </div>
            ) : (
              <div className="field">
                <label>API Key / Token</label>
                <input
                  type="password"
                  value={draftProvider.apiKey}
                  onChange={(e) =>
                    setDraftProvider({ ...draftProvider, apiKey: e.target.value })
                  }
                  placeholder="preprod..."
                />
              </div>
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                className="btn"
                onClick={() => {
                  const envCfg = clearProviderOverride();
                  setProviderCfg(envCfg);
                  setProviderModalOpen(false);
                }}
              >
                Reset to .env
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  saveProviderSettings(draftProvider);
                  setProviderCfg(draftProvider);
                  setProviderModalOpen(false);
                  setNotice(null);
                }}
              >
                Save &amp; Sync
              </button>
            </div>
          </div>
        </div>
      )}

      {walletModalOpen && (
        <div className="modal-backdrop" onClick={() => setWalletModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Connect CIP-30 Wallet</h3>
            {installedWallets.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                No CIP-30 wallet extension detected. Install Lace, Eternl, or Vespr and switch it
                to <strong>preprod</strong>.
              </p>
            ) : (
              installedWallets.map((w) => (
                <button
                  key={w.id}
                  className="btn row"
                  onClick={() => void connectWallet(w.id)}
                >
                  <span>{w.name}</span>
                  <span style={{ color: "var(--accent)" }}>Connect →</span>
                </button>
              ))
            )}
            <button className="btn" onClick={() => setWalletModalOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CircleDetail({
  circle,
  myCredHash,
  nowMs,
  busy,
  explorer,
  minOutputAda,
  onBack,
  onAction,
}: {
  circle: CircleOnChain;
  myCredHash: string | null;
  nowMs: number;
  busy: boolean;
  explorer: string;
  minOutputAda: bigint;
  onBack: () => void;
  onAction: (
    label: string,
    build: (c: RotaVaultContract) => Promise<{
      sign: () => Promise<unknown>;
      submit: () => Promise<unknown>;
      txHash: string;
    }>,
    after?: () => void,
  ) => Promise<void>;
}) {
  const { datum, utxo } = circle;
  const cfg = datum.config;
  const totalRounds = Number(cfg.targetMembers);
  const myIndex = myCredHash
    ? datum.members.findIndex((m) => paymentCredOf(m.address).hash === myCredHash)
    : -1;
  const isCreator = myCredHash !== null && paymentCredOf(cfg.creator).hash === myCredHash;
  const isTerminal =
    datum.status.kind === "Completed" ||
    datum.status.kind === "WindingDown" ||
    datum.status.kind === "Cancelled";
  const allCovered =
    datum.status.kind === "Active" &&
    datum.members.length === totalRounds &&
    datum.members.every((m) => m.paidCurrentRound);
  const roundOverdue =
    datum.status.kind === "Active" && nowMs > Number(datum.status.roundDeadlineMs);
  const joinExpired =
    datum.status.kind === "Recruiting" && nowMs > Number(cfg.joinDeadlineMs);
  const split = computePayoutSplit(
    datum.roundPotCollected > 0n ? datum.roundPotCollected : cfg.quota * cfg.targetMembers,
    cfg.feeBps,
    cfg.vestingBps,
    isAda(cfg.potAsset),
    minOutputAda,
  );

  return (
    <section className="card" style={{ marginTop: 20 }}>
      <div className="row">
        <button className="btn btn-sm" onClick={onBack}>
          ← All Circles
        </button>
        <div className="toolbar">
          <a
            className="mono"
            style={{ fontSize: 12 }}
            href={`${explorer}/transaction/${utxo.input.txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            UTxO {shortHex(utxo.input.txHash, 10, 6)}#{utxo.input.outputIndex} ↗
          </a>
          <span className={`pill pill-${datum.status.kind.toLowerCase()}`}>
            {datum.status.kind}
          </span>
        </div>
      </div>

      <h3 className="mono" style={{ margin: 0 }}>
        Circle #{datum.circleId.slice(0, 20)}…
      </h3>

      <div className="rounds">
        {Array.from({ length: totalRounds }, (_, i) => {
          const isDone =
            datum.status.kind === "Completed" ||
            (datum.status.kind === "Active" && i < Number(datum.status.round));
          const isCurrent =
            datum.status.kind === "Active" && i === Number(datum.status.round);
          return (
            <span
              key={i}
              className={`round-chip ${isDone ? "done" : ""} ${isCurrent ? "current" : ""}`}
            >
              Round {i + 1} {isDone ? "✓" : isCurrent ? "●" : ""}
            </span>
          );
        })}
      </div>

      <div className="stats" style={{ marginTop: 4 }}>
        <div className="stat">
          <div className="stat-label">Quota</div>
          <div className="stat-value">
            {formatAsset(cfg.quota, cfg.potAsset.policyId, cfg.potAsset.assetNameHex)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Collateral Bond</div>
          <div className="stat-value">
            {formatAsset(
              cfg.collateralBond,
              cfg.collateralAsset.policyId,
              cfg.collateralAsset.assetNameHex,
            )}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Pot Collected</div>
          <div className="stat-value">
            {formatAsset(
              datum.roundPotCollected,
              cfg.potAsset.policyId,
              cfg.potAsset.assetNameHex,
            )}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">
            {datum.status.kind === "Recruiting"
              ? "Join Deadline"
              : datum.status.kind === "Active"
                ? "Round Deadline"
                : "Fee Snapshot"}
          </div>
          <div className="stat-value">
            {datum.status.kind === "Recruiting"
              ? formatCountdown(Number(cfg.joinDeadlineMs), nowMs)
              : datum.status.kind === "Active"
                ? formatCountdown(Number(datum.status.roundDeadlineMs), nowMs)
                : `${Number(cfg.feeBps) / 100}%`}
          </div>
        </div>
      </div>

      <div className="toolbar">
        {datum.status.kind === "Recruiting" && myIndex === -1 && !joinExpired && (
          <button
            className="btn btn-primary"
            disabled={busy || !myCredHash}
            onClick={() => void onAction("Join circle", (c) => c.joinCircle(circle))}
          >
            Join &amp; Lock {formatAsset(cfg.collateralBond, cfg.collateralAsset.policyId, cfg.collateralAsset.assetNameHex)}
          </button>
        )}
        {datum.status.kind === "Recruiting" && myIndex >= 0 && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => void onAction("Leave circle", (c) => c.leaveCircle(circle, myIndex))}
          >
            Leave &amp; Reclaim Bond
          </button>
        )}
        {datum.status.kind === "Recruiting" &&
          ((datum.members.length === 0 && isCreator) ||
            (datum.members.length > 0 && joinExpired)) && (
            <button
              className="btn btn-danger"
              disabled={busy}
              onClick={() => void onAction("Cancel circle", (c) => c.cancelCircle(circle))}
            >
              Cancel Circle
            </button>
          )}
        {datum.status.kind === "Active" &&
          myIndex >= 0 &&
          !datum.members[myIndex].paidCurrentRound && (
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                void onAction("Contribute quota", (c) => c.contribute(circle, myIndex))
              }
            >
              Pay Round {Number(datum.status.round) + 1} Quota
            </button>
          )}
        {allCovered && (
          <button
            className="btn btn-primary"
            disabled={busy || !myCredHash}
            onClick={() => void onAction("Disburse round", (c) => c.disburseRound(circle))}
          >
            Disburse Round (Instant{" "}
            {formatAsset(split.instant, cfg.potAsset.policyId, cfg.potAsset.assetNameHex)}
            {split.vested > 0n
              ? ` + Vested ${formatAsset(split.vested, cfg.potAsset.policyId, cfg.potAsset.assetNameHex)}`
              : ""}
            )
          </button>
        )}
        {isTerminal && myIndex >= 0 && (() => {
          const amt = claimableExitAmounts(datum.status, cfg.quota, datum.members[myIndex]);
          return amt.potRefund > 0n || amt.collateralRefund > 0n;
        })() && (
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void onAction("Claim exit", (c) => c.claimExit(circle, myIndex))}
          >
            Claim My Exit Balance
          </button>
        )}
        {isTerminal && (
          <button
            className="btn"
            disabled={busy || !myCredHash}
            onClick={() =>
              void onAction("Settle all exits", (c) => c.settleAllExits(circle), onBack)
            }
          >
            Settle All Exits &amp; Burn NFT (withdraw-0)
          </button>
        )}
      </div>

      <table>
        <thead>
          <tr>
            <th>Turn</th>
            <th>Member Address</th>
            <th>Collateral Left</th>
            <th>Round Status</th>
            <th>Defaults</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {datum.members.length === 0 ? (
            <tr>
              <td colSpan={6} style={{ color: "var(--muted)" }}>
                No members enrolled yet.
              </td>
            </tr>
          ) : (
            datum.members.map((m, i) => {
              const isMe = i === myIndex;
              const isRecipient =
                datum.status.kind === "Active" && Number(datum.status.round) === i;
              const canSlash =
                roundOverdue && !m.paidCurrentRound && m.collateralRemaining >= cfg.slashPerQuota;
              const canLiquidate =
                roundOverdue && !m.paidCurrentRound && m.collateralRemaining < cfg.slashPerQuota;
              return (
                <tr key={m.address}>
                  <td className="mono">#{i + 1}</td>
                  <td className="mono">
                    {shortHex(m.address, 12, 8)}{" "}
                    {isMe && <span className="pill pill-active">You</span>}{" "}
                    {isRecipient && <span className="pill pill-recruiting">Recipient</span>}
                  </td>
                  <td className="mono">
                    {formatAsset(
                      m.collateralRemaining,
                      cfg.collateralAsset.policyId,
                      cfg.collateralAsset.assetNameHex,
                    )}
                  </td>
                  <td>
                    {m.paidCurrentRound ? (
                      <span className="pill pill-active">Covered</span>
                    ) : datum.status.kind === "Active" ? (
                      <span className={`pill ${roundOverdue ? "pill-windingdown" : "pill-cancelled"}`}>
                        {roundOverdue ? "Overdue" : "Pending"}
                      </span>
                    ) : (
                      <span className="pill pill-subtle">—</span>
                    )}
                  </td>
                  <td className="mono">{m.defaultsCount.toString()}</td>
                  <td>
                    {canSlash && (
                      <button
                        className="btn btn-sm btn-warn"
                        disabled={busy || !myCredHash}
                        onClick={() =>
                          void onAction(`Slash member #${i + 1}`, (c) =>
                            c.slashDefault(circle, i),
                          )
                        }
                      >
                        Slash Default
                      </button>
                    )}
                    {canLiquidate && (
                      <button
                        className="btn btn-sm btn-danger"
                        disabled={busy || !myCredHash}
                        onClick={() =>
                          void onAction(`Liquidate insolvent #${i + 1}`, (c) =>
                            c.liquidateInsolvent(circle, i),
                          )
                        }
                      >
                        Liquidate
                      </button>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </section>
  );
}
