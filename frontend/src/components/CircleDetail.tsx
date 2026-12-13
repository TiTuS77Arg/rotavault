import { useCallback, useState } from "react";
import {
  claimableExitAmounts,
  computePayoutSplit,
  isAda,
  type CircleOnChain,
  type RotaVaultContract,
} from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import {
  circleDisplayTitle,
  circleModeInfo,
  formatAda,
  formatAsset,
  formatDuration,
  isTerminalStatus,
  safePaymentCredHash,
  shortHex,
  statusLabel,
  type CardanoNet,
} from "../provider";
import type { ConfirmRequest } from "./Modals";
import { CopyButton, Countdown } from "./ui";

type BuiltAction = {
  sign: () => Promise<unknown>;
  submit: () => Promise<unknown>;
  txHash: string;
};

export function CircleDetail({
  circle,
  myCredHash,
  wrongNetwork,
  network,
  busy,
  explorer,
  minOutputAda,
  lang,
  copy,
  cardCopy,
  onBack,
  onConnectWallet,
  onOpenContracts,
  onConfirm,
  onAction,
}: {
  circle: CircleOnChain;
  myCredHash: string | null;
  wrongNetwork: boolean;
  network: CardanoNet;
  busy: boolean;
  explorer: string;
  minOutputAda: bigint;
  lang: Lang;
  copy: Copy["detail"];
  cardCopy: Copy["card"];
  onBack: () => void;
  onConnectWallet: () => void;
  onOpenContracts: () => void;
  onConfirm: (req: ConfirmRequest) => void;
  onAction: (
    label: string,
    build: (c: RotaVaultContract) => Promise<BuiltAction>,
    after?: { returnToList?: boolean },
  ) => Promise<void>;
}) {
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((n) => n + 1), []);

  const { datum, utxo } = circle;
  const cfg = datum.config;
  const totalRounds = Number(cfg.targetMembers);
  const fullPot = cfg.quota * cfg.targetMembers;
  const nowMs = Date.now();
  const mode = circleModeInfo(cfg);

  const myIndex = myCredHash
    ? datum.members.findIndex((m) => safePaymentCredHash(m.address) === myCredHash)
    : -1;
  const isCreator = myCredHash !== null && safePaymentCredHash(cfg.creator) === myCredHash;
  const isTerminal = isTerminalStatus(datum.status.kind);
  const paidCount = datum.members.filter((m) => m.paidCurrentRound).length;
  const remainingUnpaid = Math.max(0, totalRounds - paidCount);
  const allCovered =
    datum.status.kind === "Active" && datum.members.length === totalRounds && remainingUnpaid === 0;
  const roundOverdue =
    datum.status.kind === "Active" && nowMs > Number(datum.status.roundDeadlineMs);
  const joinExpired =
    datum.status.kind === "Recruiting" && nowMs > Number(cfg.joinDeadlineMs);
  const seatsLeft = Math.max(0, totalRounds - datum.members.length);
  const nextTurn = datum.members.length + 1;

  // Always project the split against the complete round pot so partial progress stays accurate.
  const projectedSplit = computePayoutSplit(
    fullPot,
    cfg.feeBps,
    cfg.vestingBps,
    isAda(cfg.potAsset),
    minOutputAda,
  );
  const fmtPot = (qty: bigint) =>
    formatAsset(qty, cfg.potAsset.policyId, cfg.potAsset.assetNameHex);
  const fmtBond = (qty: bigint) =>
    formatAsset(qty, cfg.collateralAsset.policyId, cfg.collateralAsset.assetNameHex);

  const feePct = (Number(cfg.feeBps) / 100).toFixed(2).replace(/\.00$/, "");
  const vestPct = Number(cfg.vestingBps) / 100;
  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}?circle=${datum.circleId}`
      : `?circle=${datum.circleId}`;

  const currentRoundIdx = datum.status.kind === "Active" ? Number(datum.status.round) : 0;
  const currentRoundNum = currentRoundIdx + 1;
  const currentRecipient =
    datum.status.kind === "Active" && datum.members[currentRoundIdx]
      ? datum.members[currentRoundIdx].address
      : "";

  const myExit =
    isTerminal && myIndex >= 0
      ? claimableExitAmounts(datum.status, cfg.quota, datum.members[myIndex])
      : null;
  const canClaimExit = Boolean(myExit && (myExit.potRefund > 0n || myExit.collateralRefund > 0n));

  let nextStepText = "";
  let nextStepTone: "info" | "ok" | "warn" = "info";
  if (datum.status.kind === "Recruiting") {
    if (joinExpired) {
      nextStepText = copy.nextStep.recruitingExpired;
      nextStepTone = "warn";
    } else if (myIndex >= 0) {
      nextStepText = copy.nextStep.recruitingMember(myIndex + 1, seatsLeft);
    } else {
      nextStepText = copy.nextStep.recruitingVisitor(seatsLeft, fmtBond(cfg.collateralBond), nextTurn);
    }
  } else if (datum.status.kind === "Active") {
    if (allCovered) {
      nextStepText = copy.nextStep.activeAllCovered(currentRoundNum, currentRoundNum);
      nextStepTone = "ok";
    } else if (roundOverdue) {
      nextStepText = copy.nextStep.activeOverdue(currentRoundNum);
      nextStepTone = "warn";
    } else if (myIndex >= 0 && !datum.members[myIndex].paidCurrentRound) {
      nextStepText = copy.nextStep.activeMustPay(currentRoundNum, fmtPot(cfg.quota));
      nextStepTone = "warn";
    } else if (myIndex >= 0) {
      nextStepText = copy.nextStep.activePaid(currentRoundNum, remainingUnpaid);
      nextStepTone = "ok";
    } else {
      nextStepText = copy.nextStep.activeVisitor(currentRoundNum, remainingUnpaid);
    }
  } else if (datum.status.kind === "Completed") {
    nextStepText = copy.nextStep.completed;
    nextStepTone = "ok";
  } else if (datum.status.kind === "WindingDown") {
    nextStepText = copy.nextStep.windingDown;
    nextStepTone = "warn";
  } else {
    nextStepText = copy.nextStep.cancelled;
    nextStepTone = "warn";
  }

  const hasAnyDefaults = datum.members.some((m) => m.defaultsCount > 0n);
  const progressPct =
    datum.status.kind === "Recruiting"
      ? Math.round((datum.members.length / Math.max(1, totalRounds)) * 100)
      : datum.status.kind === "Active"
        ? Math.round((paidCount / Math.max(1, totalRounds)) * 100)
        : 100;

  return (
    <section className="detail-wrap">
      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          ← {copy.back}
        </button>
        <div className="toolbar">
          <CopyButton
            value={inviteUrl}
            label={datum.status.kind === "Recruiting" ? copy.copyInvite : copy.copyCircleLink}
            copiedLabel={copy.copied}
            className="btn btn-sm"
          />
          <a
            className="btn btn-ghost btn-sm"
            href={`${explorer}/transaction/${utxo.input.txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            Cardanoscan ↗
          </a>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div>
            <div className="row" style={{ justifyContent: "flex-start", gap: 10 }}>
              <h1 className="detail-title">{circleDisplayTitle(circle, lang)}</h1>
              <span className={`pill pill-${datum.status.kind.toLowerCase()}`}>
                {statusLabel(datum.status.kind, lang)}
              </span>
            </div>
            <div className="detail-sub">
              <span className="detail-id-group">
                <span className="mono">#{shortHex(datum.circleId, 12, 8)}</span>
                <CopyButton
                  value={datum.circleId}
                  label={copy.copy}
                  copiedLabel={copy.copied}
                  ariaLabel={`${copy.copy} Circle ID`}
                />
              </span>
              <span className="detail-sep" aria-hidden="true">·</span>
              <button type="button" className="inline-link-btn" onClick={onOpenContracts}>
                {copy.verifyRules}
              </button>
            </div>
          </div>
        </div>

        <div className="rounds" aria-label="Rounds">
          {Array.from({ length: totalRounds }, (_, i) => {
            const isDone =
              datum.status.kind === "Completed" ||
              (datum.status.kind === "Active" && i < currentRoundIdx);
            const isCurrent = datum.status.kind === "Active" && i === currentRoundIdx;
            return (
              <span
                key={i}
                className={`round-chip ${isDone ? "done" : ""} ${isCurrent ? "current" : ""}`}
              >
                {copy.roundChip(i + 1)} {isDone ? "✓" : isCurrent ? "●" : ""}
              </span>
            );
          })}
        </div>

        <div className={`callout callout-${nextStepTone}`}>
          <div className="callout-header">
            <div>
              <span className="callout-eyebrow">{copy.nextStepLabel}</span>
              <p>{nextStepText}</p>
            </div>
          </div>

          <div className="toolbar action-bar">
            {datum.status.kind === "Recruiting" && myIndex === -1 && !joinExpired && (
              !myCredHash ? (
                <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
                  {copy.actions.connectToJoin(fmtBond(cfg.collateralBond))}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || wrongNetwork}
                  onClick={() =>
                    onConfirm({
                      title: copy.confirm.joinTitle(nextTurn),
                      bullets: copy.confirm.joinBullets(
                        fmtBond(cfg.collateralBond),
                        fmtPot(cfg.quota),
                        totalRounds,
                        nextTurn,
                      ),
                      tone: "primary",
                      onConfirm: () =>
                        onAction(copy.actions.join(fmtBond(cfg.collateralBond), nextTurn), (c) =>
                          c.joinCircle(circle),
                        ),
                    })
                  }
                >
                  {wrongNetwork
                    ? copy.actions.switchNet(network)
                    : copy.actions.join(fmtBond(cfg.collateralBond), nextTurn)}
                </button>
              )
            )}

            {datum.status.kind === "Recruiting" && myIndex >= 0 && (
              <button
                type="button"
                className="btn"
                disabled={busy || wrongNetwork}
                onClick={() =>
                  onConfirm({
                    title: copy.confirm.leaveTitle,
                    bullets: copy.confirm.leaveBullets(fmtBond(cfg.collateralBond)),
                    tone: "warn",
                    onConfirm: () =>
                      onAction(copy.actions.leave, (c) => c.leaveCircle(circle, myIndex)),
                  })
                }
              >
                {copy.actions.leave}
              </button>
            )}

            {datum.status.kind === "Recruiting" &&
              ((datum.members.length === 0 && isCreator) ||
                (datum.members.length > 0 && joinExpired)) && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy || wrongNetwork}
                  onClick={() =>
                    onConfirm({
                      title: copy.confirm.cancelTitle,
                      bullets: copy.confirm.cancelBullets(datum.members.length > 0),
                      tone: "danger",
                      onConfirm: () =>
                        onAction(copy.actions.cancel, (c) => c.cancelCircle(circle), {
                          returnToList: datum.members.length === 0,
                        }),
                    })
                  }
                >
                  {copy.actions.cancel}
                </button>
              )}

            {datum.status.kind === "Active" &&
              !myCredHash &&
              !allCovered &&
              remainingUnpaid > 0 && (
                <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
                  {copy.actions.connectToContribute(currentRoundNum, fmtPot(cfg.quota))}
                </button>
              )}

            {datum.status.kind === "Active" &&
              myIndex >= 0 &&
              !datum.members[myIndex].paidCurrentRound && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || wrongNetwork}
                  onClick={() =>
                    onConfirm({
                      title: copy.confirm.contributeTitle(currentRoundNum),
                      bullets: copy.confirm.contributeBullets(fmtPot(cfg.quota), currentRoundNum),
                      tone: "primary",
                      onConfirm: () =>
                        onAction(
                          copy.actions.contribute(currentRoundNum, fmtPot(cfg.quota)),
                          (c) => c.contribute(circle, myIndex),
                        ),
                    })
                  }
                >
                  {wrongNetwork
                    ? copy.actions.switchNet(network)
                    : copy.actions.contribute(currentRoundNum, fmtPot(cfg.quota))}
                </button>
              )}

            {allCovered && (
              !myCredHash ? (
                <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
                  {copy.actions.connectToDisburse(currentRoundNum)}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || wrongNetwork}
                  onClick={() =>
                    onConfirm({
                      title: copy.confirm.disburseTitle(currentRoundNum, currentRoundNum),
                      bullets: copy.confirm.disburseBullets(
                        fmtPot(projectedSplit.instant),
                        projectedSplit.vested > 0n ? fmtPot(projectedSplit.vested) : "",
                        fmtPot(projectedSplit.fee),
                        shortHex(currentRecipient, 12, 8),
                        currentRoundNum,
                      ),
                      tone: "primary",
                      onConfirm: () =>
                        onAction(copy.actions.disburse(currentRoundNum), (c) =>
                          c.disburseRound(circle),
                        ),
                    })
                  }
                >
                  {copy.actions.disburse(currentRoundNum)}
                </button>
              )
            )}

            {canClaimExit && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || wrongNetwork}
                onClick={() =>
                  void onAction(copy.actions.claimExit, (c) => c.claimExit(circle, myIndex))
                }
              >
                {copy.actions.claimExit}
              </button>
            )}

            {isTerminal && (
              !myCredHash ? (
                <button type="button" className="btn" onClick={onConnectWallet}>
                  {copy.actions.connectToSettle}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || wrongNetwork}
                  onClick={() =>
                    onConfirm({
                      title: copy.confirm.settleTitle,
                      bullets: copy.confirm.settleBullets,
                      tone: "warn",
                      onConfirm: () =>
                        onAction(copy.actions.settleAll, (c) => c.settleAllExits(circle), {
                          returnToList: true,
                        }),
                    })
                  }
                >
                  {copy.actions.settleAll}
                </button>
              )
            )}
          </div>
        </div>

        {!isTerminal && (
          <div className="progress-block">
            <div className="progress-caption">
              <span>
                {datum.status.kind === "Recruiting"
                  ? cardCopy.seatsProgress(datum.members.length, totalRounds)
                  : cardCopy.roundProgress(currentRoundNum, totalRounds, paidCount)}
              </span>
              <span className="mono tabular">{progressPct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        <div className="stats stats-compact">
          <div className="stat">
            <div className="stat-label">{copy.quota}</div>
            <div className="stat-value tabular">{fmtPot(cfg.quota)}</div>
          </div>
          <div className="stat">
            <div className="stat-label">{copy.bond}</div>
            <div className="stat-value tabular">{fmtBond(cfg.collateralBond)}</div>
          </div>
          <div className="stat">
            <div className="stat-label">{copy.collected}</div>
            <div className="stat-value tabular">
              {fmtPot(datum.roundPotCollected)}
              <span className="stat-denom"> / {fmtPot(fullPot)}</span>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">
              {datum.status.kind === "Recruiting"
                ? copy.joinDeadline
                : datum.status.kind === "Active"
                  ? copy.roundDeadline
                  : copy.feeSnapshot}
            </div>
            <div className="stat-value tabular">
              {datum.status.kind === "Recruiting" ? (
                <Countdown
                  targetMs={Number(cfg.joinDeadlineMs)}
                  expiredLabel={copy.closed}
                  lang={lang}
                  onExpire={bump}
                />
              ) : datum.status.kind === "Active" ? (
                <Countdown
                  targetMs={Number(datum.status.roundDeadlineMs)}
                  expiredLabel={copy.overdue}
                  lang={lang}
                  onExpire={bump}
                />
              ) : (
                `${feePct}%`
              )}
            </div>
          </div>
        </div>

        <details className="rules-box" open={datum.status.kind === "Recruiting"}>
          <summary>{copy.rulesTitle}</summary>
          <div className="rules-grid">
            <div>
              <div className="kv-label">{copy.ruleMode}</div>
              <div className="rule-val">
                {mode.isFull
                  ? cardCopy.modeFull(mode.multiplier.toString())
                  : cardCopy.modeCommunity(mode.multiplier.toString())}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleRoundLen}</div>
              <div className="rule-val">{formatDuration(cfg.roundDurationMs, lang)}</div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleFee}</div>
              <div className="rule-val tabular">{feePct}%</div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleSlash}</div>
              <div className="rule-val tabular">{fmtBond(cfg.slashPerQuota)}</div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleVesting}</div>
              <div className="rule-val">
                {vestPct > 0
                  ? copy.ruleVestingSplit(
                      100 - vestPct,
                      vestPct,
                      formatDuration(cfg.vestingDurationMs, lang),
                    )
                  : copy.ruleVestingInstant}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleSplit}</div>
              <div className="rule-val tabular">
                {copy.ruleSplitValues(
                  fmtPot(projectedSplit.instant),
                  projectedSplit.vested > 0n ? fmtPot(projectedSplit.vested) : "",
                  fmtPot(projectedSplit.fee),
                )}
              </div>
            </div>
            <div>
              <div className="kv-label">{copy.ruleCreatorDep}</div>
              <div className="rule-val tabular">
                {copy.ruleRefundable(formatAda(cfg.creatorDeposit))}
              </div>
            </div>
          </div>
        </details>

        <div>
          <h2 className="section-heading">{copy.tableTitle}</h2>
          <div className="table-wrap">
            <table className="members-table">
              <thead>
                <tr>
                  <th>{copy.cols.turn}</th>
                  <th>{copy.cols.member}</th>
                  <th>{copy.cols.bondLeft}</th>
                  <th>{copy.cols.roundStatus}</th>
                  {hasAnyDefaults && <th>{copy.cols.defaults}</th>}
                  <th>{copy.cols.action}</th>
                </tr>
              </thead>
              <tbody>
                {datum.members.map((m, i) => {
                  const isMe = i === myIndex;
                  const isRecipient =
                    datum.status.kind === "Active" && currentRoundIdx === i;
                  const canSlash =
                    roundOverdue && !m.paidCurrentRound && m.collateralRemaining >= cfg.slashPerQuota;
                  const canLiquidate =
                    roundOverdue && !m.paidCurrentRound && m.collateralRemaining < cfg.slashPerQuota;
                  return (
                    <tr key={`${m.address}-${i}`}>
                      <td className="mono tabular" data-label={copy.cols.turn}>
                        #{i + 1}
                      </td>
                      <td data-label={copy.cols.member}>
                        <div className="addr-cell">
                          <span className="mono">{shortHex(m.address, 11, 7)}</span>
                          <CopyButton
                            value={m.address}
                            label={copy.copy}
                            copiedLabel={copy.copied}
                            ariaLabel={`${copy.copy} ${copy.cols.member} #${i + 1}`}
                          />
                          {isMe && <span className="pill pill-you">{copy.you}</span>}
                          {isRecipient && (
                            <span className="pill pill-recruiting">{copy.recipient}</span>
                          )}
                        </div>
                      </td>
                      <td className="mono tabular" data-label={copy.cols.bondLeft}>
                        {fmtBond(m.collateralRemaining)}
                      </td>
                      <td data-label={copy.cols.roundStatus}>
                        {m.paidCurrentRound ? (
                          <span className="pill pill-active">{copy.covered}</span>
                        ) : datum.status.kind === "Active" ? (
                          <span
                            className={`pill ${roundOverdue ? "pill-windingdown" : "pill-cancelled"}`}
                          >
                            {roundOverdue ? copy.overdue : copy.pending}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      {hasAnyDefaults && (
                        <td className="mono tabular" data-label={copy.cols.defaults}>
                          {m.defaultsCount.toString()}
                        </td>
                      )}
                      <td
                        data-label={copy.cols.action}
                        className={!canSlash && !canLiquidate ? "cell-empty-action" : undefined}
                      >
                        {canSlash && (
                          <button
                            type="button"
                            className="btn btn-sm btn-warn"
                            disabled={busy || wrongNetwork || !myCredHash}
                            onClick={() =>
                              onConfirm({
                                title: copy.confirm.slashTitle(i + 1),
                                bullets: copy.confirm.slashBullets(fmtBond(cfg.slashPerQuota), i + 1),
                                tone: "warn",
                                onConfirm: () =>
                                  onAction(`${copy.actions.slash} (#${i + 1})`, (c) =>
                                    c.slashDefault(circle, i),
                                  ),
                              })
                            }
                          >
                            {copy.actions.slash}
                          </button>
                        )}
                        {canLiquidate && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busy || wrongNetwork || !myCredHash}
                            onClick={() =>
                              onConfirm({
                                title: copy.confirm.liquidateTitle(i + 1),
                                bullets: copy.confirm.liquidateBullets(i + 1),
                                tone: "danger",
                                onConfirm: () =>
                                  onAction(`${copy.actions.liquidate} (#${i + 1})`, (c) =>
                                    c.liquidateInsolvent(circle, i),
                                  ),
                              })
                            }
                          >
                            {copy.actions.liquidate}
                          </button>
                        )}
                        {!canSlash && !canLiquidate && <span className="muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {datum.status.kind === "Recruiting" &&
                  Array.from({ length: seatsLeft }, (_, offset) => {
                    const seatNum = datum.members.length + offset + 1;
                    const highlightNext = offset === 0 && myIndex === -1 && !joinExpired;
                    return (
                      <tr key={`open-${seatNum}`} className="row-open-seat">
                        <td className="mono tabular" data-label={copy.cols.turn}>
                          #{seatNum}
                        </td>
                        <td colSpan={hasAnyDefaults ? 5 : 4} data-label={copy.cols.member}>
                          <span className="muted">{copy.openSeat}</span>
                          {highlightNext && (
                            <span className="pill pill-recruiting" style={{ marginLeft: 10 }}>
                              ← {copy.yourTurnNext}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
