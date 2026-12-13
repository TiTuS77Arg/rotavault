import { useCallback, useMemo, useState } from "react";
import { vestedQuantity, type VestingOnChain } from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import { formatAda, formatAsset, shortHex } from "../provider";
import { Countdown } from "./ui";

export function VestingsView({
  allVestings,
  myCredHash,
  wrongNetwork,
  busy,
  explorer,
  minOutputAda,
  lang,
  copy,
  onConnectWallet,
  onClaim,
}: {
  allVestings: VestingOnChain[];
  myCredHash: string | null;
  wrongNetwork: boolean;
  busy: boolean;
  explorer: string;
  minOutputAda: bigint;
  lang: Lang;
  copy: Copy["vestings"];
  onConnectWallet: () => void;
  onClaim: (v: VestingOnChain, claimAfterMs: number, label: string) => void;
}) {
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((n) => n + 1), []);
  const nowMs = Date.now();

  const myVestings = useMemo(
    () =>
      myCredHash
        ? allVestings.filter((v) => v.datum.beneficiary.hash === myCredHash)
        : [],
    [allVestings, myCredHash],
  );

  const visible = myCredHash
    ? scope === "mine"
      ? myVestings
      : allVestings
    : allVestings;

  return (
    <section style={{ marginTop: 18 }}>
      <div className="row" style={{ marginBottom: 14, alignItems: "flex-end" }}>
        <div>
          <h1 className="detail-title" style={{ marginBottom: 4 }}>
            {copy.title}
          </h1>
          <p className="muted-note" style={{ margin: 0 }}>
            {!myCredHash && allVestings.length > 0 ? copy.publicScopeNote : copy.isolatedNote}
          </p>
        </div>
        {myCredHash && allVestings.length > 0 && (
          <div className="filter-bar">
            <button
              type="button"
              className={`chip ${scope === "mine" ? "active" : ""}`}
              onClick={() => setScope("mine")}
            >
              {copy.mineOnly(myVestings.length)}
            </button>
            <button
              type="button"
              className={`chip ${scope === "all" ? "active" : ""}`}
              onClick={() => setScope("all")}
            >
              {copy.allProtocol(allVestings.length)}
            </button>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <p>{myCredHash ? copy.emptyWallet : copy.emptyNoWallet}</p>
          {!myCredHash && (
            <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
              {copy.connectToClaim}
            </button>
          )}
        </div>
      ) : (
        <div className="grid">
          {visible.map((v) => {
            const asset = v.datum.vesting[0];
            const start = Number(v.datum.startTimeMs);
            const end = Number(v.datum.endTimeMs);
            const isAdaAsset = asset ? !asset.policyId && !asset.assetNameHex : true;
            const vested = asset
              ? vestedQuantity(asset.total, v.datum.startTimeMs, v.datum.endTimeMs, BigInt(nowMs))
              : 0n;
            const remaining = asset && asset.total > vested ? asset.total - vested : 0n;
            // Align displayed ADA cents so Ready + Still Unlocking always sums cleanly to Total.
            const vestedDisplay =
              isAdaAsset && asset && nowMs < end ? (vested / 10_000n) * 10_000n : vested;
            const remainingDisplay =
              asset && asset.total > vestedDisplay ? asset.total - vestedDisplay : 0n;
            const pct =
              asset && asset.total > 0n
                ? Math.min(100, Math.round((Number(vested) / Number(asset.total)) * 100))
                : 100;
            const isMine = myCredHash !== null && myCredHash === v.datum.beneficiary.hash;
            const isFull = nowMs >= end;
            const partialBlockedByMinAda =
              !isFull &&
              isAdaAsset &&
              asset !== undefined &&
              (vested < minOutputAda || remaining < minOutputAda);
            const canClaim =
              isMine && nowMs > start && !partialBlockedByMinAda && !wrongNetwork && !busy;

            return (
              <article
                key={`${v.utxo.input.txHash}#${v.utxo.input.outputIndex}`}
                className="card"
              >
                <div className="row">
                  <h2 className="card-title" style={{ fontSize: 15.5 }}>
                    {copy.cardTitle}
                  </h2>
                  <span className="pill pill-active tabular">{copy.vestedPct(pct)}</span>
                </div>

                <div className="hint mono" style={{ marginTop: -8 }}>
                  {copy.beneficiary}: {shortHex(v.datum.beneficiary.hash, 10, 8)}
                </div>

                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>

                {asset && (
                  <div className="kv-grid">
                    <div>
                      <div className="kv-label">{copy.total}</div>
                      <div className="kv-val tabular">
                        {formatAsset(asset.total, asset.policyId, asset.assetNameHex)}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">{copy.vestedNow}</div>
                      <div className="kv-val tabular">
                        {formatAsset(vestedDisplay, asset.policyId, asset.assetNameHex)}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">{copy.remaining}</div>
                      <div className="kv-val tabular">
                        {formatAsset(remainingDisplay, asset.policyId, asset.assetNameHex)}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">{copy.unlocksIn}</div>
                      <div className="kv-val tabular">
                        <Countdown
                          targetMs={end}
                          expiredLabel={copy.unlocked}
                          lang={lang}
                          onExpire={bump}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="row" style={{ marginTop: "auto" }}>
                  <a
                    style={{ fontSize: 12.5 }}
                    href={`${explorer}/transaction/${v.utxo.input.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {copy.viewReceipt} ↗
                  </a>
                </div>

                {!myCredHash ? (
                  <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
                    {copy.connectToClaim}
                  </button>
                ) : isMine ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!canClaim}
                      onClick={() => {
                        const actionLabel = isFull ? copy.claimFull : copy.claimPartial;
                        onClaim(v, Math.max(start + 1_000, nowMs - 10_000), actionLabel);
                      }}
                    >
                      {isFull ? copy.claimFull : copy.claimPartial}
                    </button>
                    {partialBlockedByMinAda && (
                      <p className="hint" style={{ margin: 0 }}>
                        {copy.partialWaitMin(formatAda(minOutputAda))}
                      </p>
                    )}
                  </>
                ) : (
                  <div className="muted" style={{ fontSize: 12.5, textAlign: "center" }}>
                    {copy.otherBeneficiary}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
