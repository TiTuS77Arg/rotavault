import type { SavedDeployment, SettingsOnChain } from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import {
  formatAda,
  formatDuration,
  shortHex,
  type CardanoNet,
  type ProviderKind,
  type UiProviderSettings,
} from "../provider";
import { CopyButton, Modal } from "./ui";

export type WalletOption = { id: string; name: string; icon?: string };

export type ConfirmRequest = {
  title: string;
  bullets: string[];
  tone: "primary" | "warn" | "danger";
  onConfirm: () => Promise<void>;
};

export function ProviderModal({
  open,
  draft,
  onChange,
  onReset,
  onSave,
  onClose,
  copy,
}: {
  open: boolean;
  draft: UiProviderSettings;
  onChange: (next: UiProviderSettings) => void;
  onReset: () => void;
  onSave: () => void;
  onClose: () => void;
  copy: Copy["modals"];
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="rv-provider-title"
      title={copy.providerTitle}
      closeLabel={copy.close}
    >
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {copy.providerNote}
      </p>
      <div className="field">
        <label htmlFor="rv-prov-net">{copy.network}</label>
        <select
          id="rv-prov-net"
          value={draft.network}
          onChange={(e) => onChange({ ...draft, network: e.target.value as CardanoNet })}
        >
          <option value="preprod">preprod</option>
          <option value="preview">preview</option>
          <option value="mainnet">mainnet</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="rv-prov-kind">{copy.provider}</label>
        <select
          id="rv-prov-kind"
          value={draft.kind}
          onChange={(e) => onChange({ ...draft, kind: e.target.value as ProviderKind })}
        >
          <option value="demeter">{copy.demeterOpt}</option>
          <option value="koios">{copy.koiosOpt}</option>
          <option value="blockfrost">{copy.blockfrostOpt}</option>
          <option value="custom">{copy.customOpt}</option>
        </select>
      </div>
      {draft.kind === "custom" ? (
        <div className="field">
          <label htmlFor="rv-prov-url">{copy.baseUrl}</label>
          <input
            id="rv-prov-url"
            value={draft.customUrl}
            onChange={(e) => onChange({ ...draft, customUrl: e.target.value })}
            placeholder="http://localhost:8080/api/v1/"
          />
        </div>
      ) : (
        <>
          <div className="field">
            <label htmlFor="rv-prov-key">
              {draft.kind === "koios" ? copy.koiosKeyOpt : copy.apiKey}
            </label>
            <input
              id="rv-prov-key"
              type="password"
              value={draft.apiKey}
              onChange={(e) => onChange({ ...draft, apiKey: e.target.value })}
              placeholder={
                draft.kind === "demeter"
                  ? "blockfrost1..."
                  : draft.kind === "koios"
                    ? copy.koiosKeyPlaceholder
                    : "preprod..."
              }
            />
          </div>
          {draft.kind === "demeter" && (
            <div className="field">
              <label htmlFor="rv-prov-ep">{copy.endpointOpt}</label>
              <input
                id="rv-prov-ep"
                value={draft.customUrl}
                onChange={(e) => onChange({ ...draft, customUrl: e.target.value })}
                placeholder={`https://cardano-${draft.network}.blockfrost-m1.dmtr.host`}
              />
            </div>
          )}
        </>
      )}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
        <button type="button" className="btn btn-ghost" onClick={onReset}>
          {copy.resetEnv}
        </button>
        <button type="button" className="btn btn-primary" onClick={onSave}>
          {copy.saveSync}
        </button>
      </div>
    </Modal>
  );
}

export function WalletModal({
  open,
  network,
  wallets,
  onSelect,
  onClose,
  copy,
}: {
  open: boolean;
  network: CardanoNet;
  wallets: WalletOption[];
  onSelect: (id: string) => void;
  onClose: () => void;
  copy: Copy["modals"];
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="rv-wallet-title"
      title={copy.walletTitle}
      closeLabel={copy.close}
    >
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {wallets.length > 0 ? copy.walletSub(network) : copy.noWallets(network)}
      </p>
      {wallets.length > 0 ? (
        <div className="wallet-list">
          {wallets.map((w) => (
            <button
              key={w.id}
              type="button"
              className="wallet-option"
              onClick={() => onSelect(w.id)}
            >
              <span className="wallet-option-left">
                {w.icon ? (
                  <img src={w.icon} alt="" width={26} height={26} className="wallet-icon" />
                ) : (
                  <span className="wallet-icon-fallback" aria-hidden="true">
                    {w.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span>{w.name}</span>
              </span>
              <span className="wallet-option-cta">{copy.connectArrow} →</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="wallet-list">
          {[
            ["Lace", "https://www.lace.io"],
            ["Eternl", "https://eternl.io"],
            ["Vespr", "https://vespr.xyz"],
          ].map(([name, href]) => (
            <a
              key={name}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="wallet-option"
            >
              <span>{name}</span>
              <span className="wallet-option-cta">Install ↗</span>
            </a>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function ContractsModal({
  open,
  network,
  deployment,
  settings,
  explorer,
  lang,
  copy,
  copyLabel,
  copiedLabel,
  onClose,
}: {
  open: boolean;
  network: CardanoNet;
  deployment: SavedDeployment | null;
  settings: SettingsOnChain | null;
  explorer: string;
  lang: Lang;
  copy: Copy["modals"];
  copyLabel: string;
  copiedLabel: string;
  onClose: () => void;
}) {
  const L = copy.labels;
  const rows: readonly [string, string, string | null][] = deployment
    ? [
        [L.circleAddress, deployment.scripts.circleAddress, "address"],
        [L.circlePolicy, deployment.scripts.circlePolicyId, "tokenPolicy"],
        [L.settingsAddress, deployment.scripts.settingsAddress, "address"],
        [L.settingsPolicy, deployment.scripts.settingsPolicyId, "tokenPolicy"],
        [L.settlementHash, deployment.scripts.settlementHash, null],
        [L.settlementReward, deployment.scripts.settlementRewardAddress, null],
        [L.vestingAddress, deployment.scripts.linearVestingAddress, "address"],
        [L.vestingHash, deployment.scripts.linearVestingHash, null],
        [L.bootstrapTx, deployment.txs.settingsBootstrapTx, "transaction"],
        [L.registerTx, deployment.txs.settlementRegisterTx, "transaction"],
        ...(deployment.txs.refScriptTxs
          ? ([
              [L.refCircle, deployment.txs.refScriptTxs.circle, "transaction"],
              [L.refSettlement, deployment.txs.refScriptTxs.settlement, "transaction"],
              [L.refVesting, deployment.txs.refScriptTxs.linearVesting, "transaction"],
            ] as [string, string, string][])
          : []),
      ]
    : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="rv-contracts-title"
      title={copy.contractsTitle}
      closeLabel={copy.close}
      size="lg"
    >
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {copy.contractsSub(deployment?.network ?? network)}
      </p>

      {settings && deployment && (
        <div className="contracts-params">
          <div className="field-section-label">{copy.liveParamsTitle}</div>
          <div className="rules-grid">
            <div>
              <div className="kv-label">{copy.activeFee}</div>
              <div className="rule-val mono tabular">
                {(Number(settings.datum.current.feeBps) / 100).toFixed(2)}% (
                {settings.datum.current.feeBps.toString()} bps)
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.memberBounds}</div>
              <div className="rule-val mono tabular">
                {settings.datum.current.minMembers.toString()} –{" "}
                {settings.datum.current.maxMembers.toString()}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.minQuota}</div>
              <div className="rule-val mono tabular">
                {formatAda(settings.datum.current.minQuota)}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.minOutputAda}</div>
              <div className="rule-val mono tabular">
                {formatAda(settings.datum.current.minOutputAda)}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.applyDelay}</div>
              <div className="rule-val tabular">
                {formatDuration(BigInt(deployment.params.applyDelayMs), lang)}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.treasury}</div>
              <div className="addr-cell">
                <span className="mono" style={{ fontSize: 12 }}>
                  {shortHex(settings.datum.current.treasury, 10, 6)}
                </span>
                <CopyButton
                  value={settings.datum.current.treasury}
                  label={copyLabel}
                  copiedLabel={copiedLabel}
                  ariaLabel={`${copyLabel} ${copy.treasury}`}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {deployment ? (
        <div className="contracts-list">
          {rows.map(([label, value, route]) => (
            <div key={label} className="field">
              <label>{label}</label>
              <div className="code-line">
                <span className="code-line-val">{value}</span>
                <span className="code-line-actions">
                  <CopyButton
                    value={value}
                    label={copyLabel}
                    copiedLabel={copiedLabel}
                    ariaLabel={`${copyLabel} ${label}`}
                  />
                  {route && (
                    <a
                      href={`${explorer}/${route}/${value}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${label} — ${copy.explorer}`}
                    >
                      {copy.explorer}
                    </a>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {copy.noManifest}
        </p>
      )}
    </Modal>
  );
}

export function ConfirmModal({
  request,
  cancelLabel,
  proceedLabel,
  closeLabel,
  onClose,
}: {
  request: ConfirmRequest | null;
  cancelLabel: string;
  proceedLabel: string;
  closeLabel: string;
  onClose: () => void;
}) {
  const btnClass =
    request?.tone === "danger"
      ? "btn btn-danger"
      : request?.tone === "warn"
        ? "btn btn-warn"
        : "btn btn-primary";

  return (
    <Modal
      open={request !== null}
      onClose={onClose}
      titleId="rv-confirm-title"
      title={request?.title ?? ""}
      closeLabel={closeLabel}
    >
      {request && (
        <>
          <ul className="confirm-list">
            {request.bullets.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={btnClass}
              onClick={() => {
                const fn = request.onConfirm;
                onClose();
                void fn();
              }}
            >
              {proceedLabel}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
