import { useState } from "react";
import type { Copy } from "../lib/i18n";

type SimScenario = "normal" | "slash" | "vesting";

type ProofLink = {
  label: string;
  txHash: string;
};

const PREPROD_PROOF_GROUPS: {
  id: string;
  badgeKind: "ok" | "warn" | "info";
  links: ProofLink[];
}[] = [
  {
    id: "slashComplete",
    badgeKind: "ok",
    links: [
      {
        label: "SlashDefault",
        txHash: "1acb35806b9d2452f99190aeaf49d71d826f82d02d7b0790b16f37dbb432b797",
      },
      {
        label: "Disburse (withdraw-0)",
        txHash: "0068eecf92474ef41721062b30e37f6b1c29271b0825739272c6c54f2ca49935",
      },
      {
        label: "Settle & Burn NFT",
        txHash: "f2e8e50ce97fbb34dc06f00b2490d600f8398d9b486b8b4065b793e6fd523e38",
      },
    ],
  },
  {
    id: "insolvency",
    badgeKind: "warn",
    links: [
      {
        label: "SlashDefault",
        txHash: "c77a89917b1199278d4e617036e6dc5749accea572637c9c6a1fb4554ab05c82",
      },
      {
        label: "LiquidateInsolvent",
        txHash: "1ca7cdb5cb6f82241e97776ad4cd49b6d57a23230b7f2d4af2e0fb17f7969d52",
      },
      {
        label: "WindDown Burn",
        txHash: "2aab0d47f7f7b3cdad54c35482e89cce25f73319a45dfddf7be64d97a6e7e0ae",
      },
    ],
  },
  {
    id: "liveVesting",
    badgeKind: "info",
    links: [
      {
        label: "Disburse + 7d Vesting",
        txHash: "56929f80adc1733f6d700718012d6027e095da8c0c1df5ded90f8a1a1d45dc07",
      },
      {
        label: "Cancel + Refund Burn",
        txHash: "37a41b72eba87280b50112728deb702cd21e7415d904b3714313505147b068f7",
      },
    ],
  },
];

const SIM_DATA: Record<
  SimScenario,
  {
    potAda: number;
    feeAda: number;
    instantAda: number;
    vestedAda: number;
    instantPct: number;
    vestedPct: number;
    feePct: number;
    member3BondAfter: string;
    member3Paid: string;
  }
> = {
  normal: {
    potAda: 150,
    feeAda: 3,
    instantAda: 147,
    vestedAda: 0,
    instantPct: 98,
    vestedPct: 0,
    feePct: 2,
    member3BondAfter: "50 ₳",
    member3Paid: "−50 ₳",
  },
  slash: {
    potAda: 150,
    feeAda: 3,
    instantAda: 147,
    vestedAda: 0,
    instantPct: 98,
    vestedPct: 0,
    feePct: 2,
    member3BondAfter: "0 ₳ (−50 ₳)",
    member3Paid: "0 ₳ (slashed)",
  },
  vesting: {
    potAda: 150,
    feeAda: 3,
    instantAda: 102.9,
    vestedAda: 44.1,
    instantPct: 68.6,
    vestedPct: 29.4,
    feePct: 2,
    member3BondAfter: "50 ₳",
    member3Paid: "−50 ₳",
  },
};

export function ExploreExtras({
  explorer,
  onOpenContracts,
  steps,
  stepsAria,
  copy,
}: {
  explorer: string;
  onOpenContracts: () => void;
  steps: { num: string; title: string; body: string }[];
  stepsAria: string;
  copy: Copy["extras"];
}) {
  const [scenario, setScenario] = useState<SimScenario>("normal");
  const sim = SIM_DATA[scenario];
  const scCopy = copy.sim.scenarios[scenario];

  return (
    <div className="extras-stack">
      <h1 className="sr-only">{copy.guideTitle}</h1>
      <section className="steps-strip" aria-label={stepsAria}>
        {steps.map((s) => (
          <div key={s.num} className="step-card">
            <span className="step-num" aria-hidden="true">
              {s.num}
            </span>
            <div>
              <h2>{s.title}</h2>
              <p>{s.body}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Interactive Round Settlement Simulator */}
      <section className="card extras-card" aria-labelledby="sim-heading">
        <div className="row">
          <div>
            <span className="eyebrow">{copy.sim.eyebrow}</span>
            <h2 id="sim-heading" className="extras-title">
              {copy.sim.title}
            </h2>
            <p className="muted-note">{copy.sim.subtitle}</p>
          </div>
          <div className="filter-bar" role="tablist" aria-label={copy.sim.title}>
            {(["normal", "slash", "vesting"] as SimScenario[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scenario === key}
                className={`chip ${scenario === key ? "active" : ""}`}
                onClick={() => setScenario(key)}
              >
                {copy.sim.scenarios[key].tab}
              </button>
            ))}
          </div>
        </div>

        <div className="sim-callout">
          <strong>{scCopy.headline}</strong>
          <p>{scCopy.detail}</p>
        </div>

        <div className="sim-bar-wrap" aria-label={copy.sim.barAria}>
          <div className="sim-bar">
            <div
              className="sim-seg sim-seg-instant"
              style={{ width: `${sim.instantPct}%` }}
              title={`${copy.sim.instant}: ${sim.instantAda.toFixed(sim.instantAda % 1 === 0 ? 0 : 2)} ₳`}
            />
            {sim.vestedPct > 0 && (
              <div
                className="sim-seg sim-seg-vested"
                style={{ width: `${sim.vestedPct}%` }}
                title={`${copy.sim.vested}: ${sim.vestedAda.toFixed(2)} ₳`}
              />
            )}
            <div
              className="sim-seg sim-seg-fee"
              style={{ width: `${sim.feePct}%` }}
              title={`${copy.sim.fee}: ${sim.feeAda} ₳`}
            />
          </div>
          <div className="sim-legend">
            <span>
              <i className="sim-dot sim-dot-instant" aria-hidden="true" />
              {copy.sim.instant}:{" "}
              <strong className="mono">
                {sim.instantAda.toFixed(sim.instantAda % 1 === 0 ? 0 : 2)} ₳
              </strong>
            </span>
            {sim.vestedAda > 0 && (
              <span>
                <i className="sim-dot sim-dot-vested" aria-hidden="true" />
                {copy.sim.vested}:{" "}
                <strong className="mono">{sim.vestedAda.toFixed(2)} ₳</strong>
              </span>
            )}
            <span>
              <i className="sim-dot sim-dot-fee" aria-hidden="true" />
              {copy.sim.fee}: <strong className="mono">{sim.feeAda} ₳ (2%)</strong>
            </span>
          </div>
        </div>

        <div className="sim-grid">
          <div className="sim-actor">
            <div className="kv-label">{copy.sim.member1}</div>
            <div className="sim-actor-val mono">
              +{sim.instantAda.toFixed(sim.instantAda % 1 === 0 ? 0 : 2)} ₳
              {sim.vestedAda > 0 ? ` (+${sim.vestedAda.toFixed(2)} ₳ ${copy.sim.vestedShort})` : ""}
            </div>
            <div className="field-hint">{copy.sim.bondIntact}</div>
          </div>
          <div className="sim-actor">
            <div className="kv-label">{copy.sim.member2}</div>
            <div className="sim-actor-val mono">−50 ₳</div>
            <div className="field-hint">{copy.sim.bondIntact}</div>
          </div>
          <div className={`sim-actor ${scenario === "slash" ? "sim-actor-warn" : ""}`}>
            <div className="kv-label">{copy.sim.member3}</div>
            <div className="sim-actor-val mono">
              {scenario === "slash" ? copy.sim.slashedLabel : sim.member3Paid}
            </div>
            <div className="field-hint">
              {scenario === "slash" ? (
                <>
                  {copy.sim.bondLeft}: <span className="mono">{sim.member3BondAfter}</span>
                </>
              ) : (
                copy.sim.bondIntact
              )}
            </div>
          </div>
          <div className="sim-actor">
            <div className="kv-label">{copy.sim.treasury}</div>
            <div className="sim-actor-val mono">+3 ₳</div>
            <div className="field-hint">{copy.sim.treasuryNote}</div>
          </div>
        </div>

        <div className="field-hint">{copy.sim.footnote}</div>
      </section>

      {/* Security & Tough Questions FAQ */}
      <section className="card extras-card" aria-labelledby="faq-heading">
        <div>
          <span className="eyebrow">{copy.faq.eyebrow}</span>
          <h2 id="faq-heading" className="extras-title">
            {copy.faq.title}
          </h2>
          <p className="muted-note">{copy.faq.subtitle}</p>
        </div>

        <div className="faq-list">
          {copy.faq.items.map((item) => (
            <details key={item.q} className="faq-item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Live Preprod Verification & Refused Attacks */}
      <section className="card extras-card" aria-labelledby="proofs-heading">
        <div className="row">
          <div>
            <span className="eyebrow">{copy.proofs.eyebrow}</span>
            <h2 id="proofs-heading" className="extras-title">
              {copy.proofs.title}
            </h2>
            <p className="muted-note">{copy.proofs.subtitle}</p>
          </div>
          <div className="tag-row">
            <span className="pill pill-active">{copy.proofs.metricsBadge}</span>
            <button type="button" className="btn btn-sm" onClick={onOpenContracts}>
              {copy.proofs.viewContracts}
            </button>
          </div>
        </div>

        <div className="proof-grid">
          {PREPROD_PROOF_GROUPS.map((g) => {
            const gCopy = copy.proofs.groups[g.id as keyof typeof copy.proofs.groups];
            return (
              <div key={g.id} className="proof-box">
                <div className="row">
                  <strong className="proof-title">{gCopy.title}</strong>
                  <span
                    className={`pill ${
                      g.badgeKind === "ok"
                        ? "pill-active"
                        : g.badgeKind === "warn"
                          ? "pill-cancelled"
                          : "pill-recruiting"
                    }`}
                  >
                    {gCopy.badge}
                  </span>
                </div>
                <p className="field-hint">{gCopy.desc}</p>
                <div className="proof-links">
                  {g.links.map((lk) => (
                    <a
                      key={lk.txHash}
                      className="proof-link"
                      href={`${explorer}/transaction/${lk.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>{lk.label}</span>
                      <span className="mono">{lk.txHash.slice(0, 8)}… ↗</span>
                    </a>
                  ))}
                </div>
              </div>
            );
          })}

          <div className="proof-box proof-box-attack">
            <div className="row">
              <strong className="proof-title">{copy.proofs.attacksTitle}</strong>
              <span className="pill pill-windingdown">{copy.proofs.attacksBadge}</span>
            </div>
            <p className="field-hint">{copy.proofs.attacksDesc}</p>
            <ul className="attack-list">
              {copy.proofs.attacks.map((a) => (
                <li key={a.name}>
                  <code className="mono">{a.name}</code>
                  <span>{a.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
