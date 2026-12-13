import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserWallet } from "@meshsdk/core";
import {
  deploymentParamsFromSaved,
  RotaVaultContract,
  RotaVaultReader,
  type CircleOnChain,
  type SavedDeployment,
  type SettingsOnChain,
  type VestingOnChain,
} from "rotavault-off-chain";

import { CircleCard } from "./components/CircleCard";
import { CircleDetail } from "./components/CircleDetail";
import { CreateCircleForm, type CreateCircleDraft } from "./components/CreateCircleForm";
import { ExploreExtras } from "./components/ExploreExtras";
import { Footer } from "./components/Footer";
import { Header, type HealthState } from "./components/Header";
import {
  ConfirmModal,
  ContractsModal,
  ProviderModal,
  WalletModal,
  type ConfirmRequest,
  type WalletOption,
} from "./components/Modals";
import { RelativeSyncTime } from "./components/ui";
import { VestingsView } from "./components/VestingsView";
import { formatTxError } from "./lib/errors";
import { COPY, loadInitialLang, saveLang, type Lang } from "./lib/i18n";
import {
  buildBrowserProvider,
  clearProviderOverride,
  explorerBase,
  formatAda,
  isProviderConfigured,
  isTerminalStatus,
  loadInitialProviderSettings,
  safePaymentCredHash,
  saveProviderSettings,
  type UiProviderSettings,
} from "./provider";

type Tab = "circles" | "create" | "vestings" | "guide";
type CircleFilter = "all" | "open" | "active" | "mine" | "settling";
type TxStage = "building" | "signing" | "confirming";
type ActiveTx = { label: string; stage: TxStage; txHash?: string };
type Notice = { kind: "ok" | "err" | "warn"; text: string; raw?: string; txHash?: string };

const WALLET_SESSION_KEY = "rotavault_wallet_id_v1";

function readCircleParam(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("circle");
  } catch {
    return null;
  }
}

function writeCircleParam(circleId: string | null) {
  try {
    const url = new URL(window.location.href);
    if (circleId) {
      url.searchParams.set("circle", circleId);
    } else {
      url.searchParams.delete("circle");
    }
    if (url.toString() !== window.location.href) {
      window.history.pushState({ circleId }, "", url);
    }
  } catch {
    // Ignore history API errors in restricted environments.
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadInitialLang());
  const t = COPY[lang];

  const [providerCfg, setProviderCfg] = useState<UiProviderSettings>(() =>
    loadInitialProviderSettings(),
  );
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [contractsModalOpen, setContractsModalOpen] = useState(false);
  const [draftProvider, setDraftProvider] = useState<UiProviderSettings>(providerCfg);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const [deployment, setDeployment] = useState<SavedDeployment | null>(null);
  const [deploymentLoaded, setDeploymentLoaded] = useState(false);

  const [settings, setSettings] = useState<SettingsOnChain | null>(null);
  const [circles, setCircles] = useState<CircleOnChain[]>([]);
  const [allVestings, setAllVestings] = useState<VestingOnChain[]>([]);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);

  const [tab, setTab] = useState<Tab>("circles");
  const [filter, setFilter] = useState<CircleFilter>("all");
  const [selectedCircleId, setSelectedCircleId] = useState<string | null>(() => readCircleParam());
  const [pendingCircleId, setPendingCircleId] = useState<string | null>(null);

  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletNetId, setWalletNetId] = useState<number | null>(null);
  const [walletLovelace, setWalletLovelace] = useState<bigint | null>(null);
  const [hasCollateral, setHasCollateral] = useState<boolean | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [installedWallets, setInstalledWallets] = useState<WalletOption[]>([]);

  const [activeTx, setActiveTx] = useState<ActiveTx | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const pollTokenRef = useRef(0);

  const handleLangChange = (next: Lang) => {
    setLang(next);
    saveLang(next);
    document.documentElement.lang = next;
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = COPY[lang].pageTitle;
  }, [lang]);

  useEffect(() => {
    const onPop = () => {
      const id = readCircleParam();
      setSelectedCircleId(id);
      if (id) setTab("circles");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const selectCircle = useCallback((id: string | null) => {
    setSelectedCircleId(id);
    writeCircleParam(id);
    if (id) {
      setTab("circles");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${import.meta.env.BASE_URL}deployment.json`)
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
  const wrongNetwork = walletNetId !== null && walletNetId !== networkId;
  const exp = explorerBase(providerCfg.network);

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

  const myCredHash = useMemo(() => safePaymentCredHash(walletAddress), [walletAddress]);

  const refreshWalletInfo = useCallback(async (w: BrowserWallet) => {
    try {
      const [lovelaceStr, collateral] = await Promise.all([
        w.getLovelace().catch(() => null),
        w.getCollateral().catch(() => null),
      ]);
      if (lovelaceStr !== null) setWalletLovelace(BigInt(lovelaceStr));
      if (collateral !== null) setHasCollateral(collateral.length > 0);
    } catch {
      // Wallet extension temporarily locked or unavailable.
    }
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      if (!reader) return;
      if (!silent) setLoading(true);
      try {
        const [s, cs] = await Promise.all([
          reader.fetchSettings(),
          reader.fetchCircles(),
        ]);
        // Only query vesting addresses for connected wallet + winners of already-disbursed
        // vested rounds so Blockfrost/Demeter does not log 404s for unused addresses.
        const stakeHints = [
          ...(walletAddress ? [walletAddress] : []),
          ...cs.flatMap((c) => {
            if (c.datum.config.vestingBps <= 0n) return [];
            const st = c.datum.status;
            if (st.kind === "Active" && st.round > 0n) {
              return c.datum.members.slice(0, Number(st.round)).map((m) => m.address);
            }
            if (st.kind === "Completed" || st.kind === "WindingDown") {
              return c.datum.members.map((m) => m.address);
            }
            return [];
          }),
        ];
        const vs =
          stakeHints.length > 0 ? await reader.fetchVestings(undefined, stakeHints) : [];
        setSettings(s);
        setCircles(cs);
        setAllVestings(vs);
        setSyncFailed(false);
        setSyncedAt(Date.now());
        setInitialLoaded(true);
        if (wallet) void refreshWalletInfo(wallet);
        if (pendingCircleId && cs.some((c) => c.datum.circleId === pendingCircleId)) {
          const found = pendingCircleId;
          setPendingCircleId(null);
          selectCircle(found);
        }
      } catch (err) {
        setSyncFailed(true);
        setInitialLoaded(true);
        if (!silent) {
          const friendly = formatTxError("Sync", err, lang);
          setNotice({ kind: "err", text: friendly.message, raw: friendly.raw });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [reader, wallet, refreshWalletInfo, pendingCircleId, selectCircle, lang],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Gentle 30-second background sync while the browser tab stays visible.
  useEffect(() => {
    if (!reader) return;
    const id = window.setInterval(() => {
      if (!document.hidden && !activeTx) void refresh(true);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [reader, activeTx, refresh]);

  const connectWallet = useCallback(
    async (walletId: string, silent = false) => {
      try {
        const enabled = await BrowserWallet.enable(walletId);
        const [addr, net] = await Promise.all([
          enabled.getChangeAddress(),
          enabled.getNetworkId(),
        ]);
        setWallet(enabled);
        setWalletAddress(addr);
        setWalletNetId(net);
        setWalletModalOpen(false);
        if (!silent) setNotice(null);
        try {
          sessionStorage.setItem(WALLET_SESSION_KEY, walletId);
        } catch {
          // Ignore storage error.
        }
        await refreshWalletInfo(enabled);
      } catch (err) {
        if (!silent) {
          const friendly = formatTxError(t.header.connect, err, lang);
          setNotice({ kind: "err", text: friendly.message, raw: friendly.raw });
        }
      }
    },
    [refreshWalletInfo, t.header.connect, lang],
  );

  // Restore last connected CIP-30 wallet for the current browser tab.
  useEffect(() => {
    try {
      const savedId = sessionStorage.getItem(WALLET_SESSION_KEY);
      if (savedId) void connectWallet(savedId, true);
    } catch {
      // Ignore storage error.
    }
    // Only attempt once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const disconnectWallet = () => {
    setWallet(null);
    setWalletAddress(null);
    setWalletNetId(null);
    setWalletLovelace(null);
    setHasCollateral(null);
    setNotice(null);
    try {
      sessionStorage.removeItem(WALLET_SESSION_KEY);
    } catch {
      // Ignore storage error.
    }
  };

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

  const pollUntilConfirmed = useCallback(
    async (txHash: string, expectedCircleId?: string): Promise<boolean> => {
      if (!provider || !reader) return false;
      const token = ++pollTokenRef.current;
      for (let attempt = 0; attempt < 30; attempt++) {
        if (pollTokenRef.current !== token) return false;
        await new Promise((r) => window.setTimeout(r, 4_000));
        if (pollTokenRef.current !== token) return false;
        try {
          const utxos = await provider.fetchUTxOs(txHash);
          if (utxos.length > 0) {
            if (expectedCircleId) {
              const live = await reader.fetchCircleById(expectedCircleId).catch(() => null);
              if (!live && attempt < 28) continue;
            } else {
              // Give hosted address-UTxO indexes a short beat to catch up with tx indexing.
              await new Promise((r) => window.setTimeout(r, 2_000));
            }
            return true;
          }
        } catch {
          // Transaction not yet indexed on provider.
        }
      }
      return false;
    },
    [provider, reader],
  );

  const runTx = async (
    label: string,
    build: (c: RotaVaultContract) => Promise<{
      sign: () => Promise<unknown>;
      submit: () => Promise<unknown>;
      txHash: string;
    }>,
    after?: { returnToList?: boolean; createdCircleIdRef?: { current: string } },
  ) => {
    if (!contract) {
      void openWalletPicker();
      return;
    }
    if (wrongNetwork) {
      setNotice({ kind: "err", text: t.banners.wrongNetwork(providerCfg.network) });
      return;
    }
    setNotice(null);
    setActiveTx({ label, stage: "building" });
    try {
      const built = await build(contract);
      setActiveTx({ label, stage: "signing", txHash: built.txHash });
      await built.sign();
      setActiveTx({ label, stage: "confirming", txHash: built.txHash });
      await built.submit();

      const createdId = after?.createdCircleIdRef?.current;
      if (createdId) {
        setPendingCircleId(createdId);
        selectCircle(null);
        setTab("circles");
      }

      const confirmed = await pollUntilConfirmed(built.txHash, createdId);
      setActiveTx(null);
      if (confirmed) {
        setPendingCircleId(null);
        if (after?.returnToList) {
          selectCircle(null);
        } else if (createdId) {
          selectCircle(createdId);
        }
        await refresh();
        setNotice({
          kind: "ok",
          text: t.banners.txConfirmed(label),
          txHash: built.txHash,
        });
      } else {
        setNotice({
          kind: "warn",
          text: t.banners.txTimeout(label),
          txHash: built.txHash,
        });
      }
    } catch (err) {
      setActiveTx(null);
      const friendly = formatTxError(label, err, lang);
      setNotice({ kind: "err", text: friendly.message, raw: friendly.raw });
      if (friendly.shouldRefresh) void refresh();
    }
  };

  const handleCreateCircle = async (draft: CreateCircleDraft) => {
    const idRef = { current: "" };
    await runTx(
      t.create.submit,
      async (c) => {
        const res = await c.createCircle(draft);
        idRef.current = res.circleId;
        return res.built;
      },
      { createdCircleIdRef: idRef },
    );
  };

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

  const filteredCircles = useMemo(() => {
    return circles.filter((c) => {
      const kind = c.datum.status.kind;
      if (filter === "open") return kind === "Recruiting";
      if (filter === "active") return kind === "Active";
      if (filter === "settling") return isTerminalStatus(kind);
      if (filter === "mine") {
        if (!myCredHash) return false;
        return (
          safePaymentCredHash(c.datum.config.creator) === myCredHash ||
          c.datum.members.some((m) => safePaymentCredHash(m.address) === myCredHash)
        );
      }
      return true;
    });
  }, [circles, filter, myCredHash]);

  const myVestingsCount = useMemo(
    () =>
      myCredHash
        ? allVestings.filter((v) => v.datum.beneficiary.hash === myCredHash).length
        : allVestings.length,
    [allVestings, myCredHash],
  );

  const feePctLabel = settings
    ? (Number(settings.datum.current.feeBps) / 100).toFixed(2)
    : null;
  const minOutputAda = settings?.datum.current.minOutputAda ?? 2_000_000n;
  const health: HealthState = !configured
    ? "warn"
    : syncFailed
      ? "err"
      : settings
        ? "ok"
        : "idle";
  const showExploreOverview = tab === "circles" && !selectedCircle;
  const showSkeletons = configured && deploymentLoaded && deployment && !initialLoaded && loading;

  const stages: TxStage[] = ["building", "signing", "confirming"];
  const activeStageIdx = activeTx ? stages.indexOf(activeTx.stage) : -1;

  return (
    <div className="shell">
      <Header
        lang={lang}
        onLangChange={handleLangChange}
        providerCfg={providerCfg}
        health={health}
        loading={loading}
        canRefresh={Boolean(reader)}
        walletAddress={walletAddress}
        walletLovelace={walletLovelace}
        onGoHome={() => {
          selectCircle(null);
          setTab("circles");
        }}
        onOpenProvider={() => {
          setDraftProvider(providerCfg);
          setProviderModalOpen(true);
        }}
        onRefresh={() => void refresh()}
        onOpenWallet={() => void openWalletPicker()}
        onDisconnect={disconnectWallet}
        copy={t}
      />

      {!configured && (
        <div className="banner warn" role="status" aria-live="polite">
          <span>{t.banners.noProvider(providerCfg.network)}</span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setDraftProvider(providerCfg);
              setProviderModalOpen(true);
            }}
          >
            {t.banners.configureKey}
          </button>
        </div>
      )}

      {deploymentLoaded && !deployment && (
        <div className="banner warn" role="status" aria-live="polite">
          <span>{t.banners.noDeployment}</span>
        </div>
      )}

      {configured && deploymentLoaded && deployment && initialLoaded && !loading && !settings && !syncFailed && (
        <div className="banner warn" role="status" aria-live="polite">
          <span>{t.banners.settingsUnreachable(providerCfg.kind)}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setDraftProvider(providerCfg);
              setProviderModalOpen(true);
            }}
          >
            {t.banners.configureKey}
          </button>
        </div>
      )}

      {wrongNetwork && (
        <div className="banner err" role="alert">
          <span>{t.banners.wrongNetwork(providerCfg.network)}</span>
        </div>
      )}

      {wallet && !wrongNetwork && hasCollateral === false && (
        <div className="banner warn" role="status" aria-live="polite">
          <span>{t.banners.noCollateral}</span>
        </div>
      )}

      {wallet &&
        !wrongNetwork &&
        providerCfg.network !== "mainnet" &&
        walletLovelace !== null &&
        walletLovelace < 10_000_000n && (
          <div className="banner info" role="status" aria-live="polite">
            <span>{t.banners.lowBalance}</span>
            <a
              className="btn btn-sm"
              href="https://docs.cardano.org/cardano-testnets/tools/faucet"
              target="_blank"
              rel="noreferrer"
            >
              {t.banners.openFaucet}
            </a>
          </div>
        )}

      {activeTx && (
        <div className="tx-stepper" role="status" aria-live="polite">
          <div className="row">
            <strong>{t.banners.txPendingTitle(activeTx.label)}</strong>
            {activeTx.txHash && (
              <a
                className="mono"
                style={{ fontSize: 12 }}
                href={`${exp}/transaction/${activeTx.txHash}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.banners.viewTx}
              </a>
            )}
          </div>
          <ol className="stepper-list">
            {stages.map((st, idx) => {
              const cls =
                idx < activeStageIdx ? "done" : idx === activeStageIdx ? "current" : "";
              return (
                <li key={st} className={cls}>
                  <span className="step-dot" aria-hidden="true">
                    {idx < activeStageIdx ? "✓" : idx + 1}
                  </span>
                  <span>{t.banners.txStages[st]}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {pendingCircleId && !activeTx && (
        <div className="banner info" role="status" aria-live="polite">
          <span>{t.banners.pendingCircle(pendingCircleId.slice(0, 10))}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              pollTokenRef.current++;
              setPendingCircleId(null);
            }}
          >
            {t.banners.cancelWait}
          </button>
        </div>
      )}

      {initialLoaded && selectedCircleId && !selectedCircle && !pendingCircleId && !activeTx && (
        <div className="banner info" role="status" aria-live="polite">
          <span>
            {lang === "es"
              ? `El círculo #${selectedCircleId.slice(0, 12)} no está entre las bóvedas activas; es posible que ya se haya cerrado y liquidado.`
              : `Circle #${selectedCircleId.slice(0, 12)} was not found among live vaults—it may have already been settled and closed.`}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => selectCircle(null)}
          >
            {t.banners.dismiss}
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`banner ${notice.kind}`}
          role={notice.kind === "err" ? "alert" : "status"}
          aria-live={notice.kind === "err" ? "assertive" : "polite"}
        >
          <div className="banner-body">
            <span>
              {notice.text}{" "}
              {notice.txHash && (
                <a
                  className="mono"
                  href={`${exp}/transaction/${notice.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.banners.viewTx}
                </a>
              )}
            </span>
            {notice.raw && (
              <details className="err-details">
                <summary>{t.banners.techDetails}</summary>
                <pre className="mono">{notice.raw}</pre>
              </details>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setNotice(null)}
          >
            {t.banners.dismiss}
          </button>
        </div>
      )}

      <main className="main-content">
        {showExploreOverview && (
          <>
            <section className="hero hero-compact">
              <div>
                <span className="eyebrow">{t.hero.eyebrow}</span>
                <h1>{t.hero.title}</h1>
                <p>{t.hero.subtitle}</p>
              </div>
              <div className="hero-cta hero-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => {
                    selectCircle(null);
                    setTab("create");
                  }}
                >
                  {t.hero.cta}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    selectCircle(null);
                    setTab("guide");
                  }}
                >
                  {t.hero.howItWorksBtn}
                </button>
              </div>
            </section>

            <section className="metrics-strip" aria-label="Live protocol stats">
              <div className="metric-item">
                <span className="metric-label">{t.stats.liveCircles}</span>
                <strong className="metric-val tabular">{circles.length}</strong>
              </div>
              <div className="metric-item">
                <span className="metric-label">{t.stats.adaLocked}</span>
                <strong className="metric-val tabular">
                  {formatAda(totalTvlLovelace, totalTvlLovelace % 1_000_000n === 0n ? 0 : 2)}
                </strong>
              </div>
              <div className="metric-item">
                <span className="metric-label">{t.stats.protocolFee}</span>
                <strong className="metric-val tabular">
                  {feePctLabel ? `${feePctLabel}%` : "—"}
                </strong>
              </div>
              <div className="metric-item">
                <span className="metric-label">{t.stats.vestings}</span>
                <strong className="metric-val tabular">{allVestings.length}</strong>
              </div>
            </section>
          </>
        )}

        <div className="tabs-row">
          <nav className="tabs" role="tablist" aria-label="RotaVault sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "circles"}
              className={`tab ${tab === "circles" ? "active" : ""}`}
              onClick={() => {
                selectCircle(null);
                setTab("circles");
              }}
            >
              {t.nav.explore}
              <span className="tab-count tabular">{circles.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "create"}
              className={`tab ${tab === "create" ? "active" : ""}`}
              onClick={() => {
                selectCircle(null);
                setTab("create");
              }}
            >
              {t.nav.create}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "vestings"}
              className={`tab ${tab === "vestings" ? "active" : ""}`}
              onClick={() => {
                selectCircle(null);
                setTab("vestings");
              }}
            >
              {t.nav.vestings}
              <span className="tab-count tabular">{myVestingsCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "guide"}
              className={`tab ${tab === "guide" ? "active" : ""}`}
              onClick={() => {
                selectCircle(null);
                setTab("guide");
              }}
            >
              {t.nav.guide}
            </button>
          </nav>
          <RelativeSyncTime syncedAt={syncedAt} loading={loading} copy={t.header} />
        </div>

        <div role="tabpanel">
        {tab === "circles" && !selectedCircle && (
          <>
            <h2 className="sr-only">{t.nav.circlesSrHeading}</h2>
            {circles.length > 0 && (
              <div className="filter-bar" style={{ marginTop: 18 }}>
                {(
                  [
                    ["all", t.filters.all],
                    ["open", t.filters.open],
                    ["active", t.filters.active],
                    ...(myCredHash ? ([["mine", t.filters.mine]] as [CircleFilter, string][]) : []),
                    ["settling", t.filters.settling],
                  ] as [CircleFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip ${filter === key ? "active" : ""}`}
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {showSkeletons ? (
              <div className="grid" aria-busy="true">
                {[0, 1, 2].map((n) => (
                  <div key={n} className="card skeleton-card">
                    <div className="skel skel-lg" />
                    <div className="skel skel-sm" />
                    <div className="kv-grid">
                      <div className="skel skel-md" />
                      <div className="skel skel-md" />
                      <div className="skel skel-md" />
                      <div className="skel skel-md" />
                    </div>
                    <div className="skel skel-bar" />
                  </div>
                ))}
              </div>
            ) : filteredCircles.length === 0 ? (
              <div className="empty">
                <h3>{t.filters.emptyTitle}</h3>
                <p>
                  {!configured || !deployment
                    ? t.filters.emptyNoProvider
                    : circles.length === 0
                      ? t.filters.emptyAll
                      : t.filters.emptyFiltered}
                </p>
                {configured && deployment && (
                  <div className="row" style={{ justifyContent: "center" }}>
                    {circles.length > 0 && filter !== "all" ? (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setFilter("all")}
                      >
                        {t.filters.showAll}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setTab("create")}
                    >
                      {circles.length > 0 ? t.hero.cta : t.filters.emptyCta}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid">
                {filteredCircles.map((c) => (
                  <CircleCard
                    key={c.datum.circleId}
                    circle={c}
                    myCredHash={myCredHash}
                    lang={lang}
                    copy={t.card}
                    onSelect={(id) => selectCircle(id)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {tab === "guide" && (
          <ExploreExtras
            explorer={exp}
            onOpenContracts={() => setContractsModalOpen(true)}
            steps={t.hero.steps}
            stepsAria={t.hero.howItWorksAria}
            copy={t.extras}
          />
        )}

        {tab === "circles" && selectedCircle && (
          <CircleDetail
            circle={selectedCircle}
            myCredHash={myCredHash}
            wrongNetwork={wrongNetwork}
            network={providerCfg.network}
            busy={activeTx !== null}
            explorer={exp}
            minOutputAda={minOutputAda}
            lang={lang}
            copy={t.detail}
            cardCopy={t.card}
            onBack={() => selectCircle(null)}
            onConnectWallet={() => void openWalletPicker()}
            onOpenContracts={() => setContractsModalOpen(true)}
            onConfirm={setConfirmReq}
            onAction={runTx}
          />
        )}

        {tab === "create" && (
          <CreateCircleForm
            settings={settings}
            walletConnected={Boolean(wallet)}
            wrongNetwork={wrongNetwork}
            network={providerCfg.network}
            busy={activeTx !== null}
            lang={lang}
            copy={t.create}
            onConnectWallet={() => void openWalletPicker()}
            onSubmit={handleCreateCircle}
          />
        )}

        {tab === "vestings" && (
          <VestingsView
            allVestings={allVestings}
            myCredHash={myCredHash}
            wrongNetwork={wrongNetwork}
            busy={activeTx !== null}
            explorer={exp}
            minOutputAda={minOutputAda}
            lang={lang}
            copy={t.vestings}
            onConnectWallet={() => void openWalletPicker()}
            onClaim={(v, claimAfterMs, label) =>
              void runTx(label, (c) => c.claimVesting(v, claimAfterMs, minOutputAda))
            }
          />
        )}
        </div>
      </main>

      <Footer
        network={providerCfg.network}
        feePctLabel={feePctLabel}
        onOpenContracts={() => setContractsModalOpen(true)}
        copy={t.footer}
      />

      <ProviderModal
        open={providerModalOpen}
        draft={draftProvider}
        onChange={setDraftProvider}
        onReset={() => {
          const envCfg = clearProviderOverride();
          setProviderCfg(envCfg);
          setProviderModalOpen(false);
          setNotice(null);
        }}
        onSave={() => {
          saveProviderSettings(draftProvider);
          setProviderCfg(draftProvider);
          setProviderModalOpen(false);
          setNotice(null);
        }}
        onClose={() => setProviderModalOpen(false)}
        copy={t.modals}
      />

      <WalletModal
        open={walletModalOpen}
        network={providerCfg.network}
        wallets={installedWallets}
        onSelect={(id) => void connectWallet(id)}
        onClose={() => setWalletModalOpen(false)}
        copy={t.modals}
      />

      <ContractsModal
        open={contractsModalOpen}
        network={providerCfg.network}
        deployment={deployment}
        settings={settings}
        explorer={exp}
        lang={lang}
        copy={t.modals}
        copyLabel={t.detail.copy}
        copiedLabel={t.detail.copied}
        onClose={() => setContractsModalOpen(false)}
      />

      <ConfirmModal
        request={confirmReq}
        cancelLabel={t.detail.confirm.cancelBtn}
        proceedLabel={t.detail.confirm.proceedBtn}
        closeLabel={t.modals.close}
        onClose={() => setConfirmReq(null)}
      />
    </div>
  );
}
