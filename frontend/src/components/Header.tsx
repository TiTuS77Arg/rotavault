import type { Copy, Lang } from "../lib/i18n";
import { formatAda, shortHex, type UiProviderSettings } from "../provider";

export type HealthState = "ok" | "warn" | "err" | "idle";

export function Header({
  lang,
  onLangChange,
  providerCfg,
  health,
  loading,
  canRefresh,
  walletAddress,
  walletLovelace,
  onGoHome,
  onOpenProvider,
  onRefresh,
  onOpenWallet,
  onDisconnect,
  copy,
}: {
  lang: Lang;
  onLangChange: (next: Lang) => void;
  providerCfg: UiProviderSettings;
  health: HealthState;
  loading: boolean;
  canRefresh: boolean;
  walletAddress: string | null;
  walletLovelace: bigint | null;
  onGoHome: () => void;
  onOpenProvider: () => void;
  onRefresh: () => void;
  onOpenWallet: () => void;
  onDisconnect: () => void;
  copy: Copy;
}) {
  const netLabel =
    providerCfg.network.charAt(0).toUpperCase() + providerCfg.network.slice(1);

  return (
    <header className="topbar">
      <button type="button" className="brand-btn" onClick={onGoHome}>
        <span className="brand-mark" aria-hidden="true">
          RV
        </span>
        <span className="brand-text">
          <span className="brand-name">RotaVault</span>
          <small>{copy.brandSubtitle}</small>
        </span>
      </button>

      <div className="toolbar">
        <div className="lang-toggle" role="group" aria-label="Language">
          <button
            type="button"
            className={`lang-btn ${lang === "en" ? "active" : ""}`}
            aria-pressed={lang === "en"}
            onClick={() => onLangChange("en")}
          >
            EN
          </button>
          <button
            type="button"
            className={`lang-btn ${lang === "es" ? "active" : ""}`}
            aria-pressed={lang === "es"}
            onClick={() => onLangChange("es")}
          >
            ES
          </button>
        </div>

        <button
          type="button"
          className="net-chip"
          onClick={onOpenProvider}
          title={copy.header.networkTitle(providerCfg.network, providerCfg.kind)}
          aria-label={copy.header.networkTitle(providerCfg.network, providerCfg.kind)}
        >
          <span className={`dot dot-${health}`} aria-hidden="true" />
          <span>{netLabel}</span>
          <span className="net-chip-caret" aria-hidden="true">
            ▾
          </span>
        </button>

        <button
          type="button"
          className={`icon-btn ${loading ? "spinning" : ""}`}
          onClick={onRefresh}
          disabled={!canRefresh || loading}
          title={copy.header.refresh}
          aria-label={copy.header.refresh}
        >
          ↻
        </button>

        {walletAddress ? (
          <div className="wallet-chip" title={walletAddress}>
            {walletLovelace !== null && (
              <span className="wallet-bal tabular">
                {formatAda(walletLovelace, walletLovelace >= 100_000_000n ? 0 : 2)}
              </span>
            )}
            <span className="mono wallet-addr">{shortHex(walletAddress, 9, 5)}</span>
            <button
              type="button"
              className="wallet-exit"
              onClick={onDisconnect}
              title={copy.header.disconnect}
              aria-label={copy.header.disconnect}
            >
              ×
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onOpenWallet}>
            {copy.header.connect}
          </button>
        )}
      </div>
    </header>
  );
}
