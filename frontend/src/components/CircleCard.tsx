import { isAda, type CircleOnChain } from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import {
  circleDisplayTitle,
  circleModeInfo,
  formatAsset,
  formatDuration,
  isTerminalStatus,
  safePaymentCredHash,
  statusLabel,
} from "../provider";
import { Countdown } from "./ui";

export function CircleCard({
  circle,
  myCredHash,
  lang,
  copy,
  onSelect,
}: {
  circle: CircleOnChain;
  myCredHash: string | null;
  lang: Lang;
  copy: Copy["card"];
  onSelect: (circleId: string) => void;
}) {
  const { datum } = circle;
  const cfg = datum.config;
  const total = Number(cfg.targetMembers);
  const statusKey = datum.status.kind.toLowerCase();
  const mode = circleModeInfo(cfg);

  const myIndex = myCredHash
    ? datum.members.findIndex((m) => safePaymentCredHash(m.address) === myCredHash)
    : -1;
  const isCreator = myCredHash !== null && safePaymentCredHash(cfg.creator) === myCredHash;
  const paidCount = datum.members.filter((m) => m.paidCurrentRound).length;
  const allCovered = datum.status.kind === "Active" && paidCount === total;
  const mustPay =
    datum.status.kind === "Active" &&
    myIndex >= 0 &&
    !datum.members[myIndex].paidCurrentRound;

  const progressPct =
    datum.status.kind === "Recruiting"
      ? Math.round((datum.members.length / Math.max(1, total)) * 100)
      : datum.status.kind === "Active"
        ? Math.round((paidCount / Math.max(1, total)) * 100)
        : 100;

  const roundLen = formatDuration(cfg.roundDurationMs, lang);
  const subtitle = copy.cardSubtitle(
    roundLen,
    mode.isFull
      ? copy.modeFull(mode.multiplier.toString())
      : copy.modeCommunity(mode.multiplier.toString()),
  );

  const ctaLabel =
    datum.status.kind === "Recruiting" && myIndex === -1
      ? copy.ctaViewJoin
      : mustPay
        ? copy.ctaPayNow
        : copy.ctaOpen;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(datum.circleId);
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      className={`card card-interactive ${mustPay || allCovered ? "card-highlight" : ""}`}
      onClick={() => onSelect(datum.circleId)}
      onKeyDown={handleKeyDown}
    >
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <h3 className="card-title">{circleDisplayTitle(circle, lang)}</h3>
          <div className="card-sub">{subtitle}</div>
        </div>
        <span className={`pill pill-${statusKey}`}>{statusLabel(datum.status.kind, lang)}</span>
      </div>

      {(mustPay || allCovered || myIndex >= 0 || isCreator) && (
        <div className="tag-row">
          {mustPay && datum.status.kind === "Active" && (
            <span className="pill pill-action">
              {copy.tagPayNow(Number(datum.status.round) + 1)}
            </span>
          )}
          {allCovered && <span className="pill pill-active">{copy.tagDisburse}</span>}
          {myIndex >= 0 && <span className="pill pill-you">{copy.tagJoined}</span>}
          {isCreator && myIndex === -1 && (
            <span className="pill pill-subtle">{copy.tagCreator}</span>
          )}
        </div>
      )}

      <div className="kv-grid-3">
        <div>
          <div className="kv-label">{copy.quota}</div>
          <div className="kv-val tabular">
            {formatAsset(cfg.quota, cfg.potAsset.policyId, cfg.potAsset.assetNameHex, 0)}
          </div>
        </div>
        <div>
          <div className="kv-label">{copy.bond}</div>
          <div className="kv-val tabular">
            {formatAsset(
              cfg.collateralBond,
              cfg.collateralAsset.policyId,
              cfg.collateralAsset.assetNameHex,
              0,
            )}
          </div>
        </div>
        <div>
          <div className="kv-label">
            {datum.status.kind === "Active"
              ? copy.roundLeft(Number(datum.status.round) + 1)
              : datum.status.kind === "Recruiting"
                ? copy.joinWindow
                : copy.settlement}
          </div>
          <div className="kv-val tabular">
            {datum.status.kind === "Recruiting" ? (
              <Countdown
                targetMs={Number(cfg.joinDeadlineMs)}
                expiredLabel={copy.closed}
                lang={lang}
              />
            ) : datum.status.kind === "Active" ? (
              <Countdown
                targetMs={Number(datum.status.roundDeadlineMs)}
                expiredLabel={copy.overdue}
                lang={lang}
              />
            ) : isTerminalStatus(datum.status.kind) ? (
              copy.readyToClose
            ) : (
              "—"
            )}
          </div>
        </div>
      </div>

      {!isTerminalStatus(datum.status.kind) && (
        <div className="progress-block">
          <div className="progress-caption">
            <span>
              {datum.status.kind === "Recruiting"
                ? copy.seatsProgress(datum.members.length, total)
                : datum.status.kind === "Active"
                  ? copy.roundProgress(Number(datum.status.round) + 1, total, paidCount)
                  : ""}
            </span>
            <span className="mono tabular">{progressPct}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      <div className="row card-foot">
        <div className="tag-row">
          <span className="pill pill-subtle">
            {cfg.vestingBps > 0n ? copy.vested(Number(cfg.vestingBps) / 100) : copy.instant}
          </span>
          {!isAda(cfg.potAsset) && <span className="pill pill-subtle">{copy.crossAsset}</span>}
        </div>
        <span className="card-cta">{ctaLabel}</span>
      </div>
    </article>
  );
}
