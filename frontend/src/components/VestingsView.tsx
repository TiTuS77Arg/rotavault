import { useCallback, useMemo, useState } from "react";
import { vestedQuantity, type VestingOnChain } from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import { formatAsset } from "../provider";
import { Countdown } from "./ui";

export function VestingsView({
  allVestings,
  myCredHash,
  wrongNetwork,
  busy,
  explorer,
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
    <section style={{ marginTop: 20 }}>
      <div className="row" style={{ marginBottom: 14 }}>
        {myCredHash && allVestings.length > 0 ? (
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
        ) : (
          <div />
        )}
        <span className="muted" style={{ fontSize: 12 }}>
          {copy.isolatedNote}
        </span>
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
            const vested = asset
              ? vestedQuantity(asset.total, v.datum.startTimeMs, v.datum.endTimeMs, BigInt(nowMs))
              : 0n;
            const remaining = asset && asset.total > vested ? asset.total - vested : 0n;
            const pct =
              asset && asset.total > 0n
                ? Math.min(100, Math.round((Number(vested) / Number(asset.total)) * 100))
                : 100;
            const isMine = myCredHash !== null && myCredHash === v.datum.beneficiary.hash;
            const canClaim = isMine && nowMs > start && !wrongNetwork && !busy;

            return (
              <article
                key={`${v.utxo.input.txHash}#${v.utxo.input.outputIndex}`}
                className="card"
              >
                <div className="row">
                  <span className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                    #{v.utxo.input.txHash.slice(0, 10)}
                  </span>
                  <span className="pill pill-active tabular">{copy.vestedPct(pct)}</span>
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
                        {formatAsset(vested, asset.policyId, asset.assetNameHex)}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">{copy.remaining}</div>
                      <div className="kv-val tabular">
                        {formatAsset(remaining, asset.policyId, asset.assetNameHex)}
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
                    className="mono"
                    style={{ fontSize: 12 }}
                    href={`${explorer}/transaction/${v.utxo.input.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    UTxO {v.utxo.input.txHash.slice(0, 8)}… ↗
                  </a>
                </div>

                {!myCredHash ? (
                  <button type="button" className="btn" onClick={onConnectWallet}>
                    {copy.connectToClaim}
                  </button>
                ) : isMine ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!canClaim}
                    onClick={() => {
                      const actionLabel = nowMs >= end ? copy.claimFull : copy.claimPartial;
                      onClaim(v, Math.max(start + 1_000, nowMs - 10_000), actionLabel);
                    }}
                  >
                    {nowMs >= end ? copy.claimFull : copy.claimPartial}
                  </button>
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
