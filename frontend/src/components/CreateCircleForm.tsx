import { useMemo, useState } from "react";
import {
  ADA_ASSET,
  computePayoutSplit,
  DEFAULT_CREATOR_DEPOSIT,
  type SettingsOnChain,
} from "rotavault-off-chain";

import type { Copy, Lang } from "../lib/i18n";
import {
  asciiToHex,
  formatAda,
  formatDuration,
  formatUnits,
  type CardanoNet,
} from "../provider";

type TimeUnit = "min" | "hours" | "days";

const UNIT_MS: Record<TimeUnit, number> = {
  min: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};

const ROUND_PRESETS: { id: string; val: string; unit: TimeUnit }[] = [
  { id: "10m", val: "10", unit: "min" },
  { id: "1d", val: "1", unit: "days" },
  { id: "7d", val: "7", unit: "days" },
  { id: "30d", val: "30", unit: "days" },
];

export type CreateCircleDraft = {
  targetMembers: number;
  potAsset: { policyId: string; assetNameHex: string };
  collateralAsset: { policyId: string; assetNameHex: string };
  quota: bigint;
  collateralBond: bigint;
  slashPerQuota: bigint;
  roundDurationMs: number;
  joinDeadlineMs: number;
  vestingBps: number;
  vestingDurationMs: number;
  creatorDeposit: bigint;
};

export function CreateCircleForm({
  settings,
  walletConnected,
  wrongNetwork,
  network,
  busy,
  lang,
  copy,
  onConnectWallet,
  onSubmit,
}: {
  settings: SettingsOnChain | null;
  walletConnected: boolean;
  wrongNetwork: boolean;
  network: CardanoNet;
  busy: boolean;
  lang: Lang;
  copy: Copy["create"];
  onConnectWallet: () => void;
  onSubmit: (draft: CreateCircleDraft) => Promise<void>;
}) {
  const [activeTemplate, setActiveTemplate] = useState<string>("demo");
  const [mode, setMode] = useState<"community" | "full">("community");
  const [membersRaw, setMembersRaw] = useState("3");
  const [quotaAda, setQuotaAda] = useState("50");
  const [quotaToken, setQuotaToken] = useState("2000000");
  const [bondMultiplier, setBondMultiplier] = useState(1);

  const [roundVal, setRoundVal] = useState("10");
  const [roundUnit, setRoundUnit] = useState<TimeUnit>("min");
  const [joinVal, setJoinVal] = useState("60");
  const [joinUnit, setJoinUnit] = useState<TimeUnit>("min");

  const [vestingEnabled, setVestingEnabled] = useState(true);
  const [vestingPct, setVestingPct] = useState(30);
  const [vestingVal, setVestingVal] = useState("30");
  const [vestingUnit, setVestingUnit] = useState<TimeUnit>("min");

  const [crossAsset, setCrossAsset] = useState(false);
  const [potPolicyId, setPotPolicyId] = useState("");
  const [potAssetLabel, setPotAssetLabel] = useState("");
  const [rawHexMode, setRawHexMode] = useState(false);
  const [potAssetHexRaw, setPotAssetHexRaw] = useState("");
  const [slashAda, setSlashAda] = useState("50");
  const [advOpen, setAdvOpen] = useState(false);

  const applyTemplate = (id: string) => {
    setActiveTemplate(id);
    setCrossAsset(false);
    if (id === "demo") {
      setMode("community");
      setMembersRaw("3");
      setQuotaAda("50");
      setBondMultiplier(1);
      setRoundVal("10");
      setRoundUnit("min");
      setJoinVal("60");
      setJoinUnit("min");
      setVestingEnabled(true);
      setVestingPct(30);
      setVestingVal("30");
      setVestingUnit("min");
    } else if (id === "friends") {
      setMode("community");
      setMembersRaw("4");
      setQuotaAda("100");
      setBondMultiplier(1);
      setRoundVal("30");
      setRoundUnit("days");
      setJoinVal("7");
      setJoinUnit("days");
      setVestingEnabled(false);
      setVestingPct(0);
    } else if (id === "trustless") {
      setMode("full");
      setMembersRaw("3");
      setQuotaAda("50");
      setBondMultiplier(2);
      setRoundVal("7");
      setRoundUnit("days");
      setJoinVal("7");
      setJoinUnit("days");
      setVestingEnabled(true);
      setVestingPct(20);
      setVestingVal("7");
      setVestingUnit("days");
    }
  };

  const membersTrim = membersRaw.trim();
  const parsedMembersNum = Number(membersTrim);
  const membersValid =
    membersTrim.length > 0 &&
    Number.isInteger(parsedMembersNum) &&
    parsedMembersNum >= 2 &&
    parsedMembersNum <= 12;
  const targetMembers = membersValid
    ? parsedMembersNum
    : Math.min(12, Math.max(2, Math.round(parsedMembersNum) || 2));

  const maxMultiplier = Math.max(1, targetMembers - 1);
  const effectiveMultiplier =
    mode === "full" ? maxMultiplier : Math.min(Math.max(1, bondMultiplier), maxMultiplier);
  const effectiveVestingPct = vestingEnabled ? vestingPct : 0;

  const resolvedHex = rawHexMode
    ? potAssetHexRaw.trim().toLowerCase()
    : asciiToHex(potAssetLabel.trim());
  const tokenUnitLabel = crossAsset ? potAssetLabel.trim() || "units" : "ADA";
  const activeQuotaRaw = crossAsset ? quotaToken : quotaAda;

  const parsedQuota = (() => {
    const n = Number(activeQuotaRaw);
    if (!Number.isFinite(n) || n <= 0) return 0n;
    return crossAsset ? BigInt(Math.floor(n)) : BigInt(Math.round(n * 1_000_000));
  })();
  const parsedSlash = crossAsset
    ? BigInt(Math.max(0, Math.round((Number(slashAda) || 0) * 1_000_000)))
    : parsedQuota;
  const parsedBond = parsedSlash * BigInt(effectiveMultiplier);
  const feeBps = settings?.datum.current.feeBps ?? 200n;
  const minOutputAda = settings?.datum.current.minOutputAda ?? 2_000_000n;
  const feePctText = (Number(feeBps) / 100).toFixed(2).replace(/\.00$/, "");
  const fullPot = parsedQuota * BigInt(targetMembers);
  const previewSplit = computePayoutSplit(
    fullPot,
    feeBps,
    BigInt(effectiveVestingPct * 100),
    !crossAsset,
    minOutputAda,
  );
  const rawFee = (fullPot * feeBps) / 10_000n;
  const displayFee = !crossAsset && rawFee > 0n && rawFee < minOutputAda ? rawFee : previewSplit.fee;

  const roundMs = Math.round((Number(roundVal) || 0) * UNIT_MS[roundUnit]);
  const joinMs = Math.round((Number(joinVal) || 0) * UNIT_MS[joinUnit]);
  const vestingMs =
    effectiveVestingPct > 0
      ? Math.round((Number(vestingVal) || 0) * UNIT_MS[vestingUnit])
      : 0;

  type FieldKey =
    | "members"
    | "quota"
    | "round"
    | "bond"
    | "join"
    | "vesting"
    | "policy"
    | "asset"
    | "slash";

  const validation = useMemo((): {
    message: string;
    field?: FieldKey;
    suggestedAda?: number;
    isAdvanced?: boolean;
  } | null => {
    const v = copy.validation;
    if (!settings) return { message: v.noSettings };
    if (!membersValid) return { message: v.badMembers, field: "members" };
    if (bondMultiplier < 1 || (mode === "community" && bondMultiplier > maxMultiplier)) {
      return { message: v.badBondMult(maxMultiplier), field: "bond", isAdvanced: true };
    }
    if (parsedQuota < settings.datum.current.minQuota) {
      const minText = crossAsset
        ? formatUnits(settings.datum.current.minQuota, tokenUnitLabel)
        : formatAda(settings.datum.current.minQuota);
      return { message: v.belowMinQuota(minText), field: "quota" };
    }
    if (!crossAsset) {
      if (parsedQuota < minOutputAda) {
        return { message: v.minAdaQuota(formatAda(minOutputAda)), field: "quota" };
      }
      if (rawFee > 0n && rawFee < minOutputAda) {
        const denom = feeBps * BigInt(targetMembers);
        const minLovelace = (minOutputAda * 10_000n + denom - 1n) / denom;
        const suggested = Number((minLovelace + 999_999n) / 1_000_000n);
        return {
          message: v.minFee(
            targetMembers,
            feePctText,
            formatAda(rawFee),
            formatAda(minOutputAda),
            suggested,
          ),
          field: "quota",
          suggestedAda: suggested,
        };
      }
      if (effectiveVestingPct > 0 && previewSplit.vested < minOutputAda) {
        return {
          message: v.minVested(formatAda(minOutputAda)),
          field: "vesting",
          isAdvanced: true,
        };
      }
      if (previewSplit.instant < minOutputAda) {
        return { message: v.minInstant(formatAda(minOutputAda)), field: "quota" };
      }
    } else {
      if (!/^[0-9a-fA-F]{56}$/.test(potPolicyId.trim())) {
        return { message: v.badPolicy, field: "policy", isAdvanced: true };
      }
      if (!/^[0-9a-fA-F]{0,64}$/.test(resolvedHex)) {
        return { message: v.badAssetName, field: "asset", isAdvanced: true };
      }
      if (parsedSlash < minOutputAda) {
        return { message: v.minSlash(formatAda(minOutputAda)), field: "slash", isAdvanced: true };
      }
    }
    if (roundMs <= 0) return { message: v.badRound, field: "round" };
    if (joinMs < 3 * 60_000) return { message: v.badJoin, field: "join", isAdvanced: true };
    if (effectiveVestingPct > 0 && vestingMs <= 0) {
      return { message: v.badVestingDur, field: "vesting", isAdvanced: true };
    }
    return null;
  }, [
    copy.validation,
    settings,
    membersValid,
    bondMultiplier,
    mode,
    maxMultiplier,
    parsedQuota,
    crossAsset,
    tokenUnitLabel,
    minOutputAda,
    rawFee,
    feeBps,
    targetMembers,
    feePctText,
    effectiveVestingPct,
    previewSplit,
    potPolicyId,
    resolvedHex,
    parsedSlash,
    roundMs,
    joinMs,
    vestingMs,
  ]);

  const handleMembersChange = (raw: string) => {
    setActiveTemplate("");
    setMembersRaw(raw);
    const n = Number(raw.trim());
    if (Number.isInteger(n) && n >= 2 && n <= 12) {
      setBondMultiplier((prev) =>
        mode === "full" ? n - 1 : Math.min(Math.max(1, prev), n - 1),
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletConnected) {
      onConnectWallet();
      return;
    }
    if (validation) {
      if (validation.isAdvanced) setAdvOpen(true);
      return;
    }
    if (wrongNetwork || busy) return;
    void onSubmit({
      targetMembers,
      potAsset: crossAsset
        ? { policyId: potPolicyId.trim().toLowerCase(), assetNameHex: resolvedHex }
        : ADA_ASSET,
      collateralAsset: ADA_ASSET,
      quota: parsedQuota,
      collateralBond: parsedBond,
      slashPerQuota: parsedSlash,
      roundDurationMs: roundMs,
      joinDeadlineMs: Date.now() + joinMs,
      vestingBps: effectiveVestingPct * 100,
      vestingDurationMs: vestingMs,
      creatorDeposit: DEFAULT_CREATOR_DEPOSIT,
    });
  };

  const fmtPot = (qty: bigint) =>
    crossAsset ? formatUnits(qty, tokenUnitLabel) : formatAda(qty);

  const advSummaryParts: string[] = [];
  if (effectiveVestingPct > 0) {
    advSummaryParts.push(`${effectiveVestingPct}% ${copy.vestedLabel}`);
  } else {
    advSummaryParts.push(copy.instantPayoutShort);
  }
  if (crossAsset) advSummaryParts.push(copy.customTokenShort);
  if (joinMs > 0) advSummaryParts.push(`${copy.joinWindowShort} ${formatDuration(joinMs, lang)}`);

  return (
    <form className="create-layout" onSubmit={handleSubmit}>
      <div className="card">
        <div>
          <h1 className="detail-title">{copy.title}</h1>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
            {copy.subtitle}
          </p>
        </div>

        <div>
          <div className="field-section-label">{copy.templatesLabel}</div>
          <div className="template-grid">
            {copy.templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`template-card ${activeTemplate === tpl.id ? "active" : ""}`}
                onClick={() => applyTemplate(tpl.id)}
              >
                <strong>{tpl.name}</strong>
                <span>{tpl.meta}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="rv-members">{copy.members}</label>
            <input
              id="rv-members"
              name="members"
              type="number"
              min={2}
              max={12}
              step={1}
              value={membersRaw}
              aria-invalid={validation?.field === "members" || undefined}
              aria-describedby={validation?.field === "members" ? "rv-err-members" : undefined}
              onChange={(e) => handleMembersChange(e.target.value)}
            />
            {validation?.field === "members" && (
              <span id="rv-err-members" className="field-error" role="alert">
                {validation.message}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="rv-quota">{crossAsset ? copy.quotaToken : copy.quotaAda}</label>
            <input
              id="rv-quota"
              name="quota"
              type="number"
              min={crossAsset ? 1 : 2}
              step="1"
              value={activeQuotaRaw}
              aria-invalid={validation?.field === "quota" || undefined}
              aria-describedby={validation?.field === "quota" ? "rv-err-quota" : undefined}
              onChange={(e) => {
                setActiveTemplate("");
                if (crossAsset) {
                  setQuotaToken(e.target.value);
                } else {
                  setQuotaAda(e.target.value);
                }
              }}
            />
            {validation?.field === "quota" && (
              <span id="rv-err-quota" className="field-error" role="alert">
                {validation.message}
              </span>
            )}
          </div>

          <div className="field full">
            <label htmlFor="rv-round-val">{copy.roundDuration}</label>
            <div className="freq-row">
              <div className="freq-chips">
                {ROUND_PRESETS.map((p) => {
                  const active = roundVal === p.val && roundUnit === p.unit;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip ${active ? "active" : ""}`}
                      onClick={() => {
                        setActiveTemplate("");
                        setRoundVal(p.val);
                        setRoundUnit(p.unit);
                      }}
                    >
                      {copy.freqPresets[p.id as keyof typeof copy.freqPresets]}
                    </button>
                  );
                })}
              </div>
              <div className="input-group freq-custom">
                <input
                  id="rv-round-val"
                  name="roundDuration"
                  type="number"
                  min={1}
                  value={roundVal}
                  aria-invalid={validation?.field === "round" || undefined}
                  aria-describedby={validation?.field === "round" ? "rv-err-round" : undefined}
                  onChange={(e) => {
                    setActiveTemplate("");
                    setRoundVal(e.target.value);
                  }}
                />
                <select
                  id="rv-round-unit"
                  name="roundDurationUnit"
                  aria-label={`${copy.roundDuration} unit`}
                  value={roundUnit}
                  onChange={(e) => {
                    setActiveTemplate("");
                    setRoundUnit(e.target.value as TimeUnit);
                  }}
                >
                  <option value="min">{copy.units.min}</option>
                  <option value="hours">{copy.units.hours}</option>
                  <option value="days">{copy.units.days}</option>
                </select>
              </div>
            </div>
            {validation?.field === "round" && (
              <span id="rv-err-round" className="field-error" role="alert">
                {validation.message}
              </span>
            )}
          </div>
        </div>

        <div>
          <div className="field-section-label">{copy.modeLabel}</div>
          <div className="mode-grid">
            <button
              type="button"
              className={`mode-card ${mode === "community" ? "active" : ""}`}
              aria-pressed={mode === "community"}
              onClick={() => {
                setActiveTemplate("");
                setMode("community");
                setBondMultiplier(1);
              }}
            >
              <strong>{copy.modeCommunity}</strong>
              <span>{copy.modeCommunityDesc}</span>
            </button>
            <button
              type="button"
              className={`mode-card ${mode === "full" ? "active" : ""}`}
              aria-pressed={mode === "full"}
              onClick={() => {
                setActiveTemplate("");
                setMode("full");
                setBondMultiplier(maxMultiplier);
              }}
            >
              <strong>{copy.modeFull}</strong>
              <span>{copy.modeFullDesc}</span>
            </button>
          </div>
          {mode === "community" && (
            <p className="hint" style={{ margin: "8px 0 0" }}>
              {copy.modeCommunityHint}
            </p>
          )}
        </div>

        <details
          className="adv-panel"
          open={advOpen || Boolean(validation?.isAdvanced)}
          onToggle={(e) => setAdvOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary>
            <span>{copy.advancedTitle}</span>
            <span className="adv-summary-meta">{advSummaryParts.join(" · ")}</span>
          </summary>

          <div className="adv-body">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="rv-bond">
                  {mode === "community" ? copy.bondMult : copy.bondMultFull}
                </label>
                {mode === "community" ? (
                  <input
                    id="rv-bond"
                    type="number"
                    min={1}
                    max={maxMultiplier}
                    value={bondMultiplier}
                    onChange={(e) => {
                      setActiveTemplate("");
                      const next = Math.min(maxMultiplier, Math.max(1, Number(e.target.value) || 1));
                      setBondMultiplier(next);
                    }}
                  />
                ) : (
                  <input
                    id="rv-bond"
                    type="text"
                    disabled
                    value={copy.bondMultFullVal(effectiveMultiplier)}
                  />
                )}
              </div>

              <div className="field">
                <label htmlFor="rv-join-val">{copy.joinWindow}</label>
                <div className="input-group">
                  <input
                    id="rv-join-val"
                    type="number"
                    min={joinUnit === "min" ? 3 : 1}
                    value={joinVal}
                    onChange={(e) => {
                      setActiveTemplate("");
                      setJoinVal(e.target.value);
                    }}
                  />
                  <select
                    id="rv-join-unit"
                    name="joinWindowUnit"
                    aria-label={`${copy.joinWindow} unit`}
                    value={joinUnit}
                    onChange={(e) => {
                      setActiveTemplate("");
                      setJoinUnit(e.target.value as TimeUnit);
                    }}
                  >
                    <option value="min">{copy.units.min}</option>
                    <option value="hours">{copy.units.hours}</option>
                    <option value="days">{copy.units.days}</option>
                  </select>
                </div>
                {validation?.field === "join" && (
                  <span id="rv-err-join" className="field-error" role="alert">
                    {validation.message}
                  </span>
                )}
              </div>
            </div>

            <div className="toggle-panel">
              <label className="check-row" htmlFor="rv-vest-toggle">
                <input
                  id="rv-vest-toggle"
                  type="checkbox"
                  checked={vestingEnabled}
                  onChange={(e) => {
                    setActiveTemplate("");
                    setVestingEnabled(e.target.checked);
                    if (e.target.checked && vestingPct === 0) setVestingPct(30);
                  }}
                />
                <span>{copy.vestingToggle}</span>
              </label>
              {vestingEnabled && (
                <>
                  <p className="hint" style={{ margin: "8px 0 0" }}>
                    {copy.vestingHint}
                  </p>
                  <div className="form-grid" style={{ marginTop: 12 }}>
                    <div className="field">
                      <label htmlFor="rv-vest-pct">{copy.vestingShare(vestingPct)}</label>
                      <input
                        id="rv-vest-pct"
                        name="vestingPct"
                        type="range"
                        min={5}
                        max={80}
                        step={5}
                        value={vestingPct}
                        onChange={(e) => {
                          setActiveTemplate("");
                          setVestingPct(Number(e.target.value));
                        }}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="rv-vest-val">{copy.vestingDuration}</label>
                      <div className="input-group">
                        <input
                          id="rv-vest-val"
                          name="vestingDuration"
                          type="number"
                          min={1}
                          value={vestingVal}
                          aria-invalid={validation?.field === "vesting" || undefined}
                          onChange={(e) => {
                            setActiveTemplate("");
                            setVestingVal(e.target.value);
                          }}
                        />
                        <select
                          id="rv-vest-unit"
                          name="vestingDurationUnit"
                          aria-label={`${copy.vestingDuration} unit`}
                          value={vestingUnit}
                          onChange={(e) => {
                            setActiveTemplate("");
                            setVestingUnit(e.target.value as TimeUnit);
                          }}
                        >
                          <option value="min">{copy.units.min}</option>
                          <option value="hours">{copy.units.hours}</option>
                          <option value="days">{copy.units.days}</option>
                        </select>
                      </div>
                      {validation?.field === "vesting" && (
                        <span className="field-error" role="alert">
                          {validation.message}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="toggle-panel">
              <label className="check-row" htmlFor="rv-cross-toggle">
                <input
                  id="rv-cross-toggle"
                  type="checkbox"
                  checked={crossAsset}
                  onChange={(e) => {
                    setActiveTemplate("");
                    setCrossAsset(e.target.checked);
                  }}
                />
                <span>{copy.crossAssetToggle}</span>
              </label>
              {crossAsset && (
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <p className="muted field full" style={{ margin: 0, fontSize: 12.5 }}>
                    {copy.crossAssetNote}
                  </p>
                  <div className="field full">
                    <label htmlFor="rv-policy">{copy.policyId}</label>
                    <input
                      id="rv-policy"
                      name="potPolicyId"
                      value={potPolicyId}
                      aria-invalid={validation?.field === "policy" || undefined}
                      onChange={(e) => setPotPolicyId(e.target.value)}
                      placeholder="56-character policy hash…"
                    />
                    {validation?.field === "policy" && (
                      <span className="field-error" role="alert">
                        {validation.message}
                      </span>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="rv-asset-name">
                      {rawHexMode ? copy.assetNameHex : copy.assetNameAscii}
                    </label>
                    {rawHexMode ? (
                      <input
                        id="rv-asset-name"
                        value={potAssetHexRaw}
                        onChange={(e) => setPotAssetHexRaw(e.target.value)}
                        placeholder="745553444d"
                      />
                    ) : (
                      <>
                        <input
                          id="rv-asset-name"
                          value={potAssetLabel}
                          onChange={(e) => setPotAssetLabel(e.target.value)}
                          placeholder="tUSDM"
                        />
                        <span className="hint mono">{copy.hexPreview(resolvedHex)}</span>
                      </>
                    )}
                    <label className="check-row check-row-sm" htmlFor="rv-raw-hex">
                      <input
                        id="rv-raw-hex"
                        type="checkbox"
                        checked={rawHexMode}
                        onChange={(e) => setRawHexMode(e.target.checked)}
                      />
                      <span>{copy.useRawHex}</span>
                    </label>
                  </div>
                  <div className="field">
                    <label htmlFor="rv-slash">{copy.slashAda}</label>
                    <input
                      id="rv-slash"
                      type="number"
                      min={2}
                      step="1"
                      value={slashAda}
                      onChange={(e) => setSlashAda(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </details>
      </div>

      <aside className="card summary-sticky">
        <h2 className="section-heading" style={{ margin: 0 }}>
          {copy.summaryTitle}
        </h2>
        <div className="summary-rows">
          <div className="summary-row">
            <span>{copy.fullPot}</span>
            <strong className="mono tabular">{fmtPot(fullPot)}</strong>
          </div>
          <div className="summary-row">
            <span>{copy.bondPerMember}</span>
            <strong className="mono tabular">
              {formatAda(parsedBond)} ({effectiveMultiplier}×)
            </strong>
          </div>
          <div className="summary-row">
            <span>{copy.roundDuration}</span>
            <strong className="tabular">{roundMs > 0 ? formatDuration(roundMs, lang) : "—"}</strong>
          </div>
          <div className="summary-row">
            <span>{copy.protocolFee(feePctText)}</span>
            <strong className="mono tabular">{fmtPot(displayFee)}</strong>
          </div>
          <div className="summary-row summary-row-em">
            <span>{copy.winnerSplit}</span>
            <div style={{ textAlign: "right" }}>
              <div className="mono tabular">
                {fmtPot(previewSplit.instant)} <small>{copy.instantLabel}</small>
              </div>
              {effectiveVestingPct > 0 && (
                <div className="mono tabular muted" style={{ fontSize: 12 }}>
                  + {fmtPot(previewSplit.vested)} {copy.vestedLabel}
                </div>
              )}
            </div>
          </div>
          <div className="summary-row">
            <span>{copy.upfrontCost}</span>
            <strong className="mono tabular">{formatAda(DEFAULT_CREATOR_DEPOSIT)}</strong>
          </div>
        </div>

        <p className="summary-note">{copy.creatorJoinNote(formatAda(DEFAULT_CREATOR_DEPOSIT))}</p>

        {validation && (
          <div className="banner warn" role="alert" style={{ marginTop: 0 }}>
            <span>{validation.message}</span>
            {validation.suggestedAda !== undefined && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setQuotaAda(String(validation.suggestedAda))}
              >
                {copy.fixQuotaBtn(validation.suggestedAda)}
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary btn-lg"
          disabled={walletConnected && (Boolean(validation) || wrongNetwork || busy)}
        >
          {!walletConnected
            ? copy.connectToSubmit
            : wrongNetwork
              ? lang === "es"
                ? `Cambiá la wallet a ${network}`
                : `Switch wallet to ${network}`
              : copy.submit}
        </button>
      </aside>
    </form>
  );
}
