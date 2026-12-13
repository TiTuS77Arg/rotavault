import {
  applyParamsToScript,
  BuiltTx,
  certificate,
  deserializeAddress,
  guard,
  mint,
  NetworkInput,
  output,
  OutputPart,
  PlutusScriptInput,
  referenceInput,
  resolveScriptHash,
  serializePlutusScript,
  serializeRewardAddress,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import {
  addUnit,
  alignToSlotMs,
  assetUnit,
  burnCirclesMintRedeemer,
  circleCancelRedeemer,
  circleClaimExitRedeemer,
  circleContributeRedeemer,
  circleDisburseRedeemer,
  circleJoinRedeemer,
  circleLeaveRedeemer,
  circleLiquidateRedeemer,
  circleSettleAllRedeemer,
  circleSlashRedeemer,
  claimableExitAmounts,
  computePayoutSplit,
  createCircleMintRedeemer,
  decodeCircleDatum,
  decodeSettingsDatum,
  decodeVestingDatum,
  deriveCircleId,
  encodeCircleDatum,
  encodeCredential,
  encodeOutRef,
  encodePayoutTag,
  encodeSettingsDatum,
  encodeVestingDatum,
  expectedVaultValue,
  isAda,
  paymentCredOf,
  sameAsset,
  settingsApplyRedeemer,
  settingsMintRedeemer,
  settingsProposeRedeemer,
  vestedQuantity,
  vestingClaimRedeemer,
  voidRedeemer,
} from "./codec.js";
import {
  ADA_ASSET,
  Blueprint,
  CircleConfig,
  CircleDatum,
  CircleOnChain,
  CreateCircleInput,
  DEFAULT_CREATOR_DEPOSIT,
  DeploymentParams,
  LANGUAGE_VERSION,
  MemberState,
  ProtocolSettings,
  ReadProvider,
  RotaVaultProvider,
  RotaVaultScripts,
  RotaVaultValidators,
  SavedDeployment,
  SettingsDatum,
  SettingsOnChain,
  VESTING_RECOVERY_GRACE_MS,
  VestingDatum,
  VestingOnChain,
} from "./types.js";

export { bundledBlueprint };
export type { Blueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

export function findValidator(blueprint: Blueprint, suffix: string): string {
  const found = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!found) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return found.compiledCode;
}

export function getRotaVaultValidators(blueprint: Blueprint): RotaVaultValidators {
  return {
    linearVesting: findValidator(blueprint, "linear_vesting.spend"),
    settings: findValidator(blueprint, "settings.mint"),
    circle: findValidator(blueprint, "circle.mint"),
    settlement: findValidator(blueprint, "settlement.withdraw"),
  };
}

export function getBundledValidators(): RotaVaultValidators {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint bundled yet. Run `just build-on-chain` then `just build-off-chain`.",
    );
  }
  return getRotaVaultValidators(bundledBlueprint);
}

export function networkIdOf(network: NetworkInput): 0 | 1 {
  if (network === "mainnet") return 1;
  if (typeof network === "object" && network !== null && "networkId" in network) {
    return (network as { networkId: number }).networkId === 1 ? 1 : 0;
  }
  return 0;
}

export function deploymentParamsFromSaved(saved: SavedDeployment): DeploymentParams {
  return {
    settingsSeed: saved.params.settingsSeed,
    proposeAuth: saved.params.proposeAuth,
    applyAuth: saved.params.applyAuth,
    applyDelayMs: BigInt(saved.params.applyDelayMs),
    settingsTokenNameHex: saved.params.settingsTokenNameHex,
    referenceScripts: saved.params.referenceScripts,
  };
}

/**
 * Derive all four parameterised Plutus V3 scripts and their on-chain hashes
 * / addresses without network or wallet access. Safe to call in browsers.
 */
export function deriveScripts(
  params: DeploymentParams,
  networkId: 0 | 1 = 0,
  blueprint: Blueprint | null = bundledBlueprint,
): RotaVaultScripts {
  if (blueprint === null) {
    throw new Error(
      "No blueprint available. Build on-chain (`just build-on-chain`) first.",
    );
  }
  const v = getRotaVaultValidators(blueprint);

  const settingsScript = applyParamsToScript(
    v.settings,
    [
      encodeOutRef(params.settingsSeed),
      encodeCredential(params.proposeAuth),
      encodeCredential(params.applyAuth),
      params.applyDelayMs,
      params.settingsTokenNameHex,
    ],
    "Mesh",
  );
  const settingsPolicyId = resolveScriptHash(settingsScript, LANGUAGE_VERSION);
  const settingsAddress = serializePlutusScript(
    { code: settingsScript, version: LANGUAGE_VERSION },
    undefined,
    networkId,
  ).address;

  const linearVestingScript = applyParamsToScript(
    v.linearVesting,
    [settingsPolicyId],
    "Mesh",
  );
  const linearVestingHash = resolveScriptHash(linearVestingScript, LANGUAGE_VERSION);
  const linearVestingAddress = serializePlutusScript(
    { code: linearVestingScript, version: LANGUAGE_VERSION },
    undefined,
    networkId,
  ).address;

  const circleScript = applyParamsToScript(
    v.circle,
    [settingsPolicyId, params.settingsTokenNameHex],
    "Mesh",
  );
  const circlePolicyId = resolveScriptHash(circleScript, LANGUAGE_VERSION);
  const circleAddress = serializePlutusScript(
    { code: circleScript, version: LANGUAGE_VERSION },
    undefined,
    networkId,
  ).address;

  const settlementScript = applyParamsToScript(
    v.settlement,
    [circlePolicyId, settingsPolicyId, params.settingsTokenNameHex],
    "Mesh",
  );
  const settlementHash = resolveScriptHash(settlementScript, LANGUAGE_VERSION);
  const settlementRewardAddress = serializeRewardAddress(
    settlementHash,
    true,
    networkId,
  );

  return {
    linearVestingScript,
    linearVestingHash,
    linearVestingAddress,
    settingsScript,
    settingsPolicyId,
    settingsAddress,
    settingsTokenNameHex: params.settingsTokenNameHex,
    settingsUnit: `${settingsPolicyId}${params.settingsTokenNameHex}`,
    circleScript,
    circlePolicyId,
    circleAddress,
    settlementScript,
    settlementHash,
    settlementRewardAddress,
  };
}

/** Build a value object ensuring pure native-token outputs carry min lovelace automatically. */
function payoutValue(
  potAsset: CircleConfig["potAsset"],
  potQty: bigint,
  colAsset: CircleConfig["collateralAsset"],
  colQty: bigint,
): Record<string, bigint> {
  const bag: Record<string, bigint> = {};
  addUnit(bag, potAsset, potQty);
  addUnit(bag, colAsset, colQty);
  return bag;
}

/**
 * Select a clean wallet UTxO to seed a new circle thread NFT.
 * Prefers pure-ADA UTxOs strictly above standard 5 ADA collateral UTxOs so
 * creating a circle never accidentally spends the user's collateral or bloats
 * the transaction with unrelated native assets.
 */
export function selectSeedUtxo<
  T extends { value: Record<string, bigint | string | number> },
>(utxos: readonly T[]): T | undefined {
  if (utxos.length === 0) return undefined;
  const lovelaceOf = (u: T): bigint => {
    const raw = u.value.lovelace;
    return raw !== undefined ? BigInt(raw) : 0n;
  };
  const assetCountOf = (u: T): number =>
    Object.keys(u.value).filter((k) => k !== "lovelace" && BigInt(u.value[k] ?? 0) > 0n).length;

  const pureAda = utxos.filter((u) => assetCountOf(u) === 0);
  const nonCollateralPureAda = pureAda.filter((u) => lovelaceOf(u) > 6_000_000n);
  if (nonCollateralPureAda.length > 0) {
    return [...nonCollateralPureAda].sort((a, b) =>
      lovelaceOf(b) > lovelaceOf(a) ? 1 : lovelaceOf(b) < lovelaceOf(a) ? -1 : 0,
    )[0];
  }
  if (pureAda.length > 0) {
    return [...pureAda].sort((a, b) =>
      lovelaceOf(b) > lovelaceOf(a) ? 1 : lovelaceOf(b) < lovelaceOf(a) ? -1 : 0,
    )[0];
  }
  return [...utxos].sort((a, b) => assetCountOf(a) - assetCountOf(b))[0];
}

/** Browser-safe read-only client for listing live Settings, Circles, and Vestings. */
export class RotaVaultReader {
  readonly scripts: RotaVaultScripts;
  readonly networkId: 0 | 1;

  constructor(
    protected readonly provider: ReadProvider,
    readonly deployment: DeploymentParams,
    networkId: 0 | 1 = 0,
    blueprint: Blueprint | null = bundledBlueprint,
  ) {
    this.networkId = networkId;
    this.scripts = deriveScripts(deployment, networkId, blueprint);
  }

  async fetchSettings(): Promise<SettingsOnChain | null> {
    const utxos = await this.provider.fetchAddressUTxOs(
      this.scripts.settingsAddress,
      this.scripts.settingsUnit,
    );
    const hit = utxos.find(
      (u) =>
        u.output.plutusData &&
        u.output.amount.some(
          (a) => a.unit === this.scripts.settingsUnit && BigInt(a.quantity) === 1n,
        ),
    );
    if (!hit?.output.plutusData) return null;
    return {
      utxo: hit,
      datum: decodeSettingsDatum(hit.output.plutusData, this.networkId),
    };
  }

  async fetchCircles(): Promise<CircleOnChain[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.scripts.circleAddress);
    const results: CircleOnChain[] = [];
    for (const u of utxos) {
      if (!u.output.plutusData) continue;
      const nft = u.output.amount.find(
        (a) =>
          a.unit.startsWith(this.scripts.circlePolicyId) &&
          a.unit.length > this.scripts.circlePolicyId.length &&
          BigInt(a.quantity) === 1n,
      );
      if (!nft) continue;
      try {
        const datum = decodeCircleDatum(u.output.plutusData, this.networkId);
        const tokenName = nft.unit.slice(this.scripts.circlePolicyId.length);
        if (datum.circleId === tokenName) {
          results.push({ utxo: u, datum });
        }
      } catch {
        // Ignore non-conforming outputs sent externally to the script address.
      }
    }
    return results;
  }

  async fetchCircleById(circleId: string): Promise<CircleOnChain | null> {
    const unit = `${this.scripts.circlePolicyId}${circleId}`;
    const utxos = await this.provider.fetchAddressUTxOs(
      this.scripts.circleAddress,
      unit,
    );
    const hit = utxos.find((u) => u.output.plutusData !== undefined);
    if (!hit?.output.plutusData) return null;
    return {
      utxo: hit,
      datum: decodeCircleDatum(hit.output.plutusData, this.networkId),
    };
  }

  async fetchVestings(
    beneficiaryAddress?: string,
    extraAddresses: string[] = [],
  ): Promise<VestingOnChain[]> {
    const targetCred = beneficiaryAddress ? paymentCredOf(beneficiaryAddress) : null;
    const addressesToQuery = new Set<string>();
    const candidates = beneficiaryAddress
      ? [beneficiaryAddress, ...extraAddresses]
      : extraAddresses;
    if (candidates.length === 0) {
      addressesToQuery.add(this.scripts.linearVestingAddress);
    }
    for (const candidate of candidates) {
      try {
        const d = deserializeAddress(candidate);
        const stakeHash = d.stakeCredentialHash || d.stakeScriptCredentialHash;
        if (stakeHash) {
          addressesToQuery.add(
            serializePlutusScript(
              { code: this.scripts.linearVestingScript, version: LANGUAGE_VERSION },
              stakeHash,
              this.networkId,
              Boolean(!d.stakeCredentialHash && d.stakeScriptCredentialHash),
            ).address,
          );
        } else {
          addressesToQuery.add(this.scripts.linearVestingAddress);
        }
      } catch {
        // Ignore non-standard addresses.
      }
    }
    const seen = new Set<string>();
    const out: VestingOnChain[] = [];
    for (const addr of addressesToQuery) {
      let utxos: UTxO[] = [];
      try {
        utxos = await this.provider.fetchAddressUTxOs(addr);
      } catch {
        // Providers like Blockfrost return 404 for unused addresses with zero UTxOs.
        continue;
      }
      for (const u of utxos) {
        const key = `${u.input.txHash}#${u.input.outputIndex}`;
        if (seen.has(key) || !u.output.plutusData) continue;
        seen.add(key);
        try {
          const datum = decodeVestingDatum(u.output.plutusData);
          if (
            targetCred &&
            (datum.beneficiary.type !== targetCred.type ||
              datum.beneficiary.hash !== targetCred.hash)
          ) {
            continue;
          }
          out.push({ utxo: u, datum });
        } catch {
          // Ignore malformed inline datums.
        }
      }
    }
    return out;
  }
}

export type RotaVaultContractInput = {
  provider: RotaVaultProvider;
  network: NetworkInput;
  wallet: TxWallet;
  deployment: DeploymentParams;
  blueprint?: Blueprint;
};

/** Full transaction builder for every RotaVault lifecycle operation. */
export class RotaVaultContract extends RotaVaultReader {
  private readonly wallet: TxWallet;
  private readonly builder: TxBuilder;

  constructor(input: RotaVaultContractInput) {
    super(
      input.provider,
      input.deployment,
      networkIdOf(input.network),
      input.blueprint ?? bundledBlueprint,
    );
    this.wallet = input.wallet;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
  }

  private defaultUpperMs(ttlMs = 180_000): number {
    return alignToSlotMs(Date.now() + ttlMs);
  }

  private scriptInput(kind: "circle" | "settlement" | "linearVesting"): PlutusScriptInput {
    const ref = this.deployment.referenceScripts?.[kind];
    if (ref) {
      return { reference: ref, version: LANGUAGE_VERSION };
    }
    const code =
      kind === "circle"
        ? this.scripts.circleScript
        : kind === "settlement"
          ? this.scripts.settlementScript
          : this.scripts.linearVestingScript;
    return { code, version: LANGUAGE_VERSION };
  }

  /** Publish one Plutus V3 validator as a CIP-33 reference script at `holderAddress`. */
  async publishReferenceScript(
    kind: "circle" | "settlement" | "linearVesting",
    holderAddress: string,
  ): Promise<BuiltTx> {
    const code =
      kind === "circle"
        ? this.scripts.circleScript
        : kind === "settlement"
          ? this.scripts.settlementScript
          : this.scripts.linearVestingScript;
    return this.builder.build(
      [
        output({
          address: holderAddress,
          value: {},
          scriptRef: { code, version: LANGUAGE_VERSION },
          label: `ref_${kind}`,
        }),
      ],
      { payer: this.wallet },
    );
  }

  private async requireSettings(): Promise<SettingsOnChain> {
    const s = await this.fetchSettings();
    if (!s) {
      throw new Error(
        `Protocol Settings UTxO (${this.scripts.settingsUnit}) not found on-chain.`,
      );
    }
    return s;
  }

  /** Mint the singleton ContractsLibrary `Settings` UTxO using `deployment.settingsSeed`. */
  async bootstrapSettings(
    seedUtxo: UTxO,
    initial: Omit<ProtocolSettings, "vestingScriptHash" | "settlementScriptHash">,
  ): Promise<BuiltTx> {
    const current: ProtocolSettings = {
      ...initial,
      vestingScriptHash: this.scripts.linearVestingHash,
      settlementScriptHash: this.scripts.settlementHash,
    };
    const datum: SettingsDatum = { current, next: null, nextApplyMs: null };
    const authGuard =
      this.deployment.applyAuth.type === "vkey"
        ? guard.pubKey({ keyHash: this.deployment.applyAuth.hash })
        : false;

    return this.builder.build(
      [
        spend.pubKey({ utxo: seedUtxo, label: "settingsSeed" }),
        mint.plutus({
          script: { code: this.scripts.settingsScript, version: LANGUAGE_VERSION },
          redeemer: { data: (tx) => settingsMintRedeemer(tx.output("settings")) },
          assets: { [this.scripts.settingsTokenNameHex]: 1n },
        }),
        output({
          address: this.scripts.settingsAddress,
          value: { lovelace: 3_000_000n, [this.scripts.settingsUnit]: 1n },
          datum: { type: "inline", data: encodeSettingsDatum(datum) },
          label: "settings",
        }),
        authGuard,
      ],
      { payer: this.wallet },
    );
  }

  /** Propose a delayed governance update to the singleton `Settings` UTxO. */
  async proposeSettings(
    next: ProtocolSettings,
    applyAtMs: bigint,
    upperBoundMs = this.defaultUpperMs(),
  ): Promise<BuiltTx> {
    const s = await this.requireSettings();
    const updated: SettingsDatum = {
      current: s.datum.current,
      next,
      nextApplyMs: applyAtMs,
    };
    const authGuard =
      this.deployment.proposeAuth.type === "vkey"
        ? guard.pubKey({ keyHash: this.deployment.proposeAuth.hash })
        : false;
    const lovelace =
      s.utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "3000000";

    return this.builder.build(
      [
        spend.plutus({
          utxo: s.utxo,
          script: { code: this.scripts.settingsScript, version: LANGUAGE_VERSION },
          datum: "inline",
          redeemer: { data: (tx) => settingsProposeRedeemer(tx.output("settings")) },
        }),
        output({
          address: s.utxo.output.address,
          value: { lovelace: BigInt(lovelace), [this.scripts.settingsUnit]: 1n },
          datum: { type: "inline", data: encodeSettingsDatum(updated) },
          label: "settings",
        }),
        validity({ until: alignToSlotMs(upperBoundMs) }),
        authGuard,
      ],
      { payer: this.wallet },
    );
  }

  /** Apply a pending `Settings` update once `nextApplyMs` has elapsed. */
  async applySettings(lowerBoundMs?: number): Promise<BuiltTx> {
    const s = await this.requireSettings();
    if (!s.datum.next || s.datum.nextApplyMs === null) {
      throw new Error("No pending settings proposal to apply.");
    }
    const updated: SettingsDatum = {
      current: s.datum.next,
      next: null,
      nextApplyMs: null,
    };
    const authGuard =
      this.deployment.applyAuth.type === "vkey"
        ? guard.pubKey({ keyHash: this.deployment.applyAuth.hash })
        : false;
    const lovelace =
      s.utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "3000000";
    const from = alignToSlotMs(lowerBoundMs ?? Number(s.datum.nextApplyMs));

    return this.builder.build(
      [
        spend.plutus({
          utxo: s.utxo,
          script: { code: this.scripts.settingsScript, version: LANGUAGE_VERSION },
          datum: "inline",
          redeemer: { data: (tx) => settingsApplyRedeemer(tx.output("settings")) },
        }),
        output({
          address: s.utxo.output.address,
          value: { lovelace: BigInt(lovelace), [this.scripts.settingsUnit]: 1n },
          datum: { type: "inline", data: encodeSettingsDatum(updated) },
          label: "settings",
        }),
        validity({ from }),
        authGuard,
      ],
      { payer: this.wallet },
    );
  }

  /** Register the `settlement` withdraw-0 stake credential once on-chain (Conway cert). */
  async registerSettlementScript(): Promise<BuiltTx> {
    return this.builder.build(
      [
        certificate.stakeRegistration({
          stake: this.scripts.settlementRewardAddress,
          witness: {
            plutus: {
              code: this.scripts.settlementScript,
              version: LANGUAGE_VERSION,
            },
            redeemer: { data: voidRedeemer() },
          },
        }),
      ],
      { payer: this.wallet },
    );
  }

  /** Create a new ROSCA circle in `Recruiting` state, minting its unique thread NFT. */
  async createCircle(
    input: CreateCircleInput,
  ): Promise<{ built: BuiltTx; circleId: string; datum: CircleDatum }> {
    const settings = await this.requireSettings();
    const payer = await this.builder.readPayer(this.wallet);
    const seed = selectSeedUtxo(payer.utxos);
    if (!seed) throw new Error("No UTxOs available in wallet to seed circle NFT.");

    const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
    const circleId = deriveCircleId(seedRef);
    const potAsset = input.potAsset ?? ADA_ASSET;
    const collateralAsset = input.collateralAsset ?? ADA_ASSET;
    const slashPerQuota =
      input.slashPerQuota ??
      (sameAsset(potAsset, collateralAsset) ? input.quota : 0n);

    const config: CircleConfig = {
      creator: payer.changeAddress,
      creatorDeposit: input.creatorDeposit ?? DEFAULT_CREATOR_DEPOSIT,
      targetMembers: BigInt(input.targetMembers),
      potAsset,
      collateralAsset,
      quota: input.quota,
      collateralBond: input.collateralBond,
      slashPerQuota,
      roundDurationMs: BigInt(input.roundDurationMs),
      joinDeadlineMs: BigInt(input.joinDeadlineMs),
      feeBps: settings.datum.current.feeBps,
      vestingBps: BigInt(input.vestingBps ?? 0),
      vestingDurationMs: BigInt(input.vestingDurationMs ?? 0),
    };
    const datum: CircleDatum = {
      circleId,
      config,
      status: { kind: "Recruiting" },
      members: [],
      roundPotCollected: 0n,
      roundSlashedCollateral: 0n,
    };
    const until = alignToSlotMs(
      input.upperBoundMs ??
        Math.min(Date.now() + 180_000, Number(config.joinDeadlineMs) - 1000),
    );

    const built = await this.builder.build(
      [
        spend.pubKey({ utxo: seed, label: "circleSeed" }),
        referenceInput({ utxo: settings.utxo }),
        mint.plutus({
          script: this.scriptInput("circle"),
          policyId: this.scripts.circlePolicyId,
          redeemer: {
            data: (tx) => createCircleMintRedeemer(seedRef, tx.output("circle")),
          },
          assets: { [circleId]: 1n },
        }),
        output({
          address: this.scripts.circleAddress,
          value: expectedVaultValue(this.scripts.circlePolicyId, datum),
          datum: { type: "inline", data: encodeCircleDatum(datum) },
          label: "circle",
        }),
        validity({ until }),
      ],
      { payer: this.wallet },
    );

    return { built, circleId, datum };
  }

  /** Join a `Recruiting` circle by locking `collateralBond`. Activates on the N-th member. */
  async joinCircle(circle: CircleOnChain, upperBoundMs?: number): Promise<BuiltTx> {
    if (circle.datum.status.kind !== "Recruiting") {
      throw new Error("Circle is not recruiting.");
    }
    const payer = await this.builder.readPayer(this.wallet);
    const memberAddress = payer.changeAddress;
    const until = alignToSlotMs(
      upperBoundMs ??
        Math.min(Date.now() + 120_000, Number(circle.datum.config.joinDeadlineMs)),
    );
    const nextMembers: MemberState[] = [
      ...circle.datum.members,
      {
        address: memberAddress,
        collateralRemaining: circle.datum.config.collateralBond,
        paidCurrentRound: false,
        defaultsCount: 0n,
      },
    ];
    const activates =
      BigInt(nextMembers.length) === circle.datum.config.targetMembers;
    const nextDatum: CircleDatum = {
      ...circle.datum,
      status: activates
        ? {
            kind: "Active",
            round: 0n,
            roundDeadlineMs:
              BigInt(until) + circle.datum.config.roundDurationMs,
          }
        : { kind: "Recruiting" },
      members: nextMembers,
    };

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleJoinRedeemer(memberAddress, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        guard.pubKey({ address: memberAddress }),
        validity({ until }),
      ],
      { payer: this.wallet },
    );
  }

  /** Leave a `Recruiting` circle and reclaim the posted collateral bond in full. */
  async leaveCircle(circle: CircleOnChain, memberIndex: number): Promise<BuiltTx> {
    const member = circle.datum.members[memberIndex];
    if (!member) throw new Error(`Invalid memberIndex ${memberIndex}.`);
    const remaining = circle.datum.members.filter((_, i) => i !== memberIndex);
    const nextDatum: CircleDatum = { ...circle.datum, members: remaining };
    const cfg = circle.datum.config;

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleLeaveRedeemer(memberIndex, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        output({
          address: member.address,
          value: payoutValue(
            cfg.potAsset,
            0n,
            cfg.collateralAsset,
            member.collateralRemaining,
          ),
          datum: {
            type: "inline",
            data: encodePayoutTag(circle.datum.circleId, memberIndex, "LeaveRefund"),
          },
        }),
        guard.pubKey({ address: member.address }),
      ],
      { payer: this.wallet },
    );
  }

  /** Cancel an empty circle (creator-signed) or an expired unfilled circle (permissionless). */
  async cancelCircle(circle: CircleOnChain, lowerBoundMs?: number): Promise<BuiltTx> {
    const cfg = circle.datum.config;
    if (circle.datum.members.length === 0) {
      return this.builder.build(
        [
          spend.plutus({
            utxo: circle.utxo,
            script: this.scriptInput("circle"),
            datum: "inline",
            redeemer: { data: circleCancelRedeemer(0) },
          }),
          mint.plutus({
            script: this.scriptInput("circle"),
            policyId: this.scripts.circlePolicyId,
            redeemer: { data: burnCirclesMintRedeemer() },
            assets: { [circle.datum.circleId]: -1n },
          }),
          output({
            address: cfg.creator,
            value: { lovelace: cfg.creatorDeposit },
            datum: {
              type: "inline",
              data: encodePayoutTag(circle.datum.circleId, 0, "CreatorDepositReturn"),
            },
          }),
          guard.pubKey({ address: cfg.creator }),
        ],
        { payer: this.wallet },
      );
    }

    const nextDatum: CircleDatum = {
      ...circle.datum,
      status: { kind: "Cancelled" },
    };
    const from = alignToSlotMs(
      lowerBoundMs ?? Number(cfg.joinDeadlineMs) + 1000,
    );

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: { data: (tx) => circleCancelRedeemer(tx.output("circle")) },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        validity({ from }),
      ],
      { payer: this.wallet },
    );
  }

  /** Contribute `quota` for `memberIndex` during the active round. */
  async contribute(circle: CircleOnChain, memberIndex: number): Promise<BuiltTx> {
    const member = circle.datum.members[memberIndex];
    if (!member) throw new Error(`Invalid memberIndex ${memberIndex}.`);
    const nextMembers = circle.datum.members.map((m, i) =>
      i === memberIndex ? { ...m, paidCurrentRound: true } : m,
    );
    const nextDatum: CircleDatum = {
      ...circle.datum,
      members: nextMembers,
      roundPotCollected:
        circle.datum.roundPotCollected + circle.datum.config.quota,
    };

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleContributeRedeemer(memberIndex, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        guard.pubKey({ address: member.address }),
      ],
      { payer: this.wallet },
    );
  }

  /** Permissionlessly slash an overdue unpaid member whose bond covers `slashPerQuota`. */
  async slashDefault(
    circle: CircleOnChain,
    memberIndex: number,
    lowerBoundMs?: number,
  ): Promise<BuiltTx> {
    if (circle.datum.status.kind !== "Active") {
      throw new Error("Circle is not active.");
    }
    const cfg = circle.datum.config;
    const isSame = sameAsset(cfg.potAsset, cfg.collateralAsset);
    const nextMembers = circle.datum.members.map((m, i) =>
      i === memberIndex
        ? {
            ...m,
            collateralRemaining: m.collateralRemaining - cfg.slashPerQuota,
            paidCurrentRound: true,
            defaultsCount: m.defaultsCount + 1n,
          }
        : m,
    );
    const nextDatum: CircleDatum = {
      ...circle.datum,
      members: nextMembers,
      roundPotCollected: isSame
        ? circle.datum.roundPotCollected + cfg.quota
        : circle.datum.roundPotCollected,
      roundSlashedCollateral: isSame
        ? circle.datum.roundSlashedCollateral
        : circle.datum.roundSlashedCollateral + cfg.slashPerQuota,
    };
    const from = alignToSlotMs(
      lowerBoundMs ?? Number(circle.datum.status.roundDeadlineMs) + 1000,
    );

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleSlashRedeemer(memberIndex, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        validity({ from }),
      ],
      { payer: this.wallet },
    );
  }

  /** Transition an overdue circle with an insolvent member into `WindingDown`. */
  async liquidateInsolvent(
    circle: CircleOnChain,
    memberIndex: number,
    lowerBoundMs?: number,
  ): Promise<BuiltTx> {
    if (circle.datum.status.kind !== "Active") {
      throw new Error("Circle is not active.");
    }
    const round = Number(circle.datum.status.round);
    const defaulter = circle.datum.members[memberIndex];
    if (!defaulter) throw new Error(`Invalid memberIndex ${memberIndex}.`);
    const bonus =
      defaulter.collateralRemaining + circle.datum.roundSlashedCollateral;
    const beneficiaryIndex = memberIndex !== round ? round : round !== 0 ? 0 : 1;

    const nextMembers = circle.datum.members.map((m, i) => {
      let col = i === memberIndex ? 0n : m.collateralRemaining;
      if (i === beneficiaryIndex) col += bonus;
      return {
        ...m,
        collateralRemaining: col,
        defaultsCount: i === memberIndex ? m.defaultsCount + 1n : m.defaultsCount,
      };
    });
    const nextDatum: CircleDatum = {
      ...circle.datum,
      status: { kind: "WindingDown", failedRound: circle.datum.status.round },
      members: nextMembers,
      roundSlashedCollateral: 0n,
    };
    const from = alignToSlotMs(
      lowerBoundMs ?? Number(circle.datum.status.roundDeadlineMs) + 1000,
    );

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleLiquidateRedeemer(memberIndex, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        validity({ from }),
      ],
      { payer: this.wallet },
    );
  }

  /**
   * Permissionlessly disburse a fully-covered active round through the
   * registered `settlement` withdraw-0 stake validator (including optional
   * ContractsLibrary linear vesting output).
   */
  async disburseRound(
    circle: CircleOnChain,
    upperBoundMs = this.defaultUpperMs(60_000),
  ): Promise<BuiltTx> {
    if (circle.datum.status.kind !== "Active") {
      throw new Error("Circle is not active.");
    }
    const settings = await this.requireSettings();
    const ps = settings.datum.current;
    const cfg = circle.datum.config;
    const round = circle.datum.status.round;
    const winner = circle.datum.members[Number(round)];
    if (!winner) throw new Error(`Missing winner for round ${round}.`);

    const until = alignToSlotMs(upperBoundMs);
    const nowUpper = BigInt(until);
    const { fee, instant, vested } = computePayoutSplit(
      circle.datum.roundPotCollected,
      cfg.feeBps,
      cfg.vestingBps,
      isAda(cfg.potAsset),
      ps.minOutputAda,
    );

    const isLastRound = round + 1n === cfg.targetMembers;
    const nextDatum: CircleDatum = {
      ...circle.datum,
      status: isLastRound
        ? { kind: "Completed" }
        : {
            kind: "Active",
            round: round + 1n,
            roundDeadlineMs: nowUpper + cfg.roundDurationMs,
          },
      members: circle.datum.members.map((m) => ({
        ...m,
        paidCurrentRound: false,
      })),
      roundPotCollected: 0n,
      roundSlashedCollateral: 0n,
    };

    const extraOutputs: OutputPart[] = [];
    if (fee > 0n) {
      extraOutputs.push(
        output({
          address: ps.treasury,
          value: payoutValue(cfg.potAsset, fee, cfg.collateralAsset, 0n),
          datum: {
            type: "inline",
            data: encodePayoutTag(circle.datum.circleId, round, "ProtocolFee"),
          },
        }),
      );
    }
    if (instant > 0n) {
      extraOutputs.push(
        output({
          address: winner.address,
          value: payoutValue(cfg.potAsset, instant, cfg.collateralAsset, 0n),
          datum: {
            type: "inline",
            data: encodePayoutTag(circle.datum.circleId, round, "WinnerInstant"),
          },
        }),
      );
    }
    if (vested > 0n) {
      const winnerDeser = deserializeAddress(winner.address);
      const winnerCred = paymentCredOf(winner.address);
      const endTimeMs = nowUpper + cfg.vestingDurationMs;
      const vestingDatum: VestingDatum = {
        beneficiary: winnerCred,
        locker: winnerCred,
        vesting: [
          {
            policyId: cfg.potAsset.policyId,
            assetNameHex: cfg.potAsset.assetNameHex,
            total: vested,
          },
        ],
        startTimeMs: nowUpper,
        endTimeMs,
        recoveryTimeMs: endTimeMs + VESTING_RECOVERY_GRACE_MS,
      };
      const vestingAddress = serializePlutusScript(
        { code: this.scripts.linearVestingScript, version: LANGUAGE_VERSION },
        winnerDeser.stakeCredentialHash ||
          winnerDeser.stakeScriptCredentialHash ||
          undefined,
        this.networkId,
        Boolean(
          !winnerDeser.stakeCredentialHash && winnerDeser.stakeScriptCredentialHash,
        ),
      ).address;
      extraOutputs.push(
        output({
          address: vestingAddress,
          value: payoutValue(cfg.potAsset, vested, cfg.collateralAsset, 0n),
          datum: { type: "inline", data: encodeVestingDatum(vestingDatum) },
          label: "vesting",
        }),
      );
    }
    if (circle.datum.roundSlashedCollateral > 0n) {
      extraOutputs.push(
        output({
          address: winner.address,
          value: payoutValue(
            cfg.potAsset,
            0n,
            cfg.collateralAsset,
            circle.datum.roundSlashedCollateral,
          ),
          datum: {
            type: "inline",
            data: encodePayoutTag(
              circle.datum.circleId,
              round,
              "WinnerSlashedCollateral",
            ),
          },
        }),
      );
    }

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: { data: (tx) => circleDisburseRedeemer(tx.output("circle")) },
        }),
        referenceInput({ utxo: settings.utxo }),
        withdrawal.plutus({
          script: this.scriptInput("settlement"),
          rewardAddress: this.scripts.settlementRewardAddress,
          amount: 0n,
          redeemer: { data: voidRedeemer() },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        ...extraOutputs,
        validity({ until }),
      ],
      { payer: this.wallet },
    );
  }

  /** Pull an individual member's exit balance in a terminal state (burns NFT if last). */
  async claimExit(circle: CircleOnChain, memberIndex: number): Promise<BuiltTx> {
    const member = circle.datum.members[memberIndex];
    if (!member) throw new Error(`Invalid memberIndex ${memberIndex}.`);
    const cfg = circle.datum.config;
    const { potRefund, collateralRefund } = claimableExitAmounts(
      circle.datum.status,
      cfg.quota,
      member,
    );
    if (potRefund === 0n && collateralRefund === 0n) {
      throw new Error("Member has no remaining balance to withdraw.");
    }

    const nextMembers = circle.datum.members.map((m, i) =>
      i === memberIndex
        ? { ...m, collateralRemaining: 0n, paidCurrentRound: false }
        : m,
    );
    const fullySettled = nextMembers.every((m) => {
      const amt = claimableExitAmounts(circle.datum.status, cfg.quota, m);
      return amt.potRefund === 0n && amt.collateralRefund === 0n;
    });

    const memberOut = output({
      address: member.address,
      value: payoutValue(cfg.potAsset, potRefund, cfg.collateralAsset, collateralRefund),
      datum: {
        type: "inline",
        data: encodePayoutTag(circle.datum.circleId, memberIndex, "ExitRefund"),
      },
    });

    if (fullySettled) {
      return this.builder.build(
        [
          spend.plutus({
            utxo: circle.utxo,
            script: this.scriptInput("circle"),
            datum: "inline",
            redeemer: { data: circleClaimExitRedeemer(memberIndex, 0) },
          }),
          mint.plutus({
            script: this.scriptInput("circle"),
            policyId: this.scripts.circlePolicyId,
            redeemer: { data: burnCirclesMintRedeemer() },
            assets: { [circle.datum.circleId]: -1n },
          }),
          memberOut,
          output({
            address: cfg.creator,
            value: { lovelace: cfg.creatorDeposit },
            datum: {
              type: "inline",
              data: encodePayoutTag(circle.datum.circleId, 0, "CreatorDepositReturn"),
            },
          }),
          guard.pubKey({ address: member.address }),
        ],
        { payer: this.wallet },
      );
    }

    const nextDatum: CircleDatum = {
      ...circle.datum,
      members: nextMembers,
      roundPotCollected: circle.datum.roundPotCollected - potRefund,
    };
    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: {
            data: (tx) => circleClaimExitRedeemer(memberIndex, tx.output("circle")),
          },
        }),
        output({
          address: circle.utxo.output.address,
          value: expectedVaultValue(this.scripts.circlePolicyId, nextDatum),
          datum: { type: "inline", data: encodeCircleDatum(nextDatum) },
          label: "circle",
        }),
        memberOut,
        guard.pubKey({ address: member.address }),
      ],
      { payer: this.wallet },
    );
  }

  /** Batch-return every remaining balance in a terminal circle via `settlement` withdraw-0. */
  async settleAllExits(circle: CircleOnChain): Promise<BuiltTx> {
    const settings = await this.requireSettings();
    const cfg = circle.datum.config;
    const refundOutputs: OutputPart[] = [];

    circle.datum.members.forEach((m, ix) => {
      const { potRefund, collateralRefund } = claimableExitAmounts(
        circle.datum.status,
        cfg.quota,
        m,
      );
      if (potRefund > 0n || collateralRefund > 0n) {
        refundOutputs.push(
          output({
            address: m.address,
            value: payoutValue(
              cfg.potAsset,
              potRefund,
              cfg.collateralAsset,
              collateralRefund,
            ),
            datum: {
              type: "inline",
              data: encodePayoutTag(circle.datum.circleId, ix, "ExitRefund"),
            },
          }),
        );
      }
    });

    return this.builder.build(
      [
        spend.plutus({
          utxo: circle.utxo,
          script: this.scriptInput("circle"),
          datum: "inline",
          redeemer: { data: circleSettleAllRedeemer() },
        }),
        referenceInput({ utxo: settings.utxo }),
        withdrawal.plutus({
          script: this.scriptInput("settlement"),
          rewardAddress: this.scripts.settlementRewardAddress,
          amount: 0n,
          redeemer: { data: voidRedeemer() },
        }),
        mint.plutus({
          script: this.scriptInput("circle"),
          policyId: this.scripts.circlePolicyId,
          redeemer: { data: burnCirclesMintRedeemer() },
          assets: { [circle.datum.circleId]: -1n },
        }),
        ...refundOutputs,
        output({
          address: cfg.creator,
          value: { lovelace: cfg.creatorDeposit },
          datum: {
            type: "inline",
            data: encodePayoutTag(circle.datum.circleId, 0, "CreatorDepositReturn"),
          },
        }),
      ],
      { payer: this.wallet },
    );
  }

  /** Claim all currently vested assets from a ContractsLibrary `linear_vesting` UTxO. */
  async claimVesting(
    vesting: VestingOnChain,
    lowerBoundMs = alignToSlotMs(Date.now() - 5_000),
    minContinuationAda = 2_000_000n,
  ): Promise<BuiltTx> {
    const now = BigInt(alignToSlotMs(lowerBoundMs));
    const isFullClaim = now >= vesting.datum.endTimeMs;
    const continuation: OutputPart[] = [];

    if (!isFullClaim) {
      const remValue: Record<string, bigint> = {};
      for (const a of vesting.datum.vesting) {
        const vested = vestedQuantity(
          a.total,
          vesting.datum.startTimeMs,
          vesting.datum.endTimeMs,
          now,
        );
        const required = a.total - vested;
        if (required > 0n) {
          const unit = assetUnit({ policyId: a.policyId, assetNameHex: a.assetNameHex });
          if (unit === "lovelace" && required < minContinuationAda) {
            throw new Error(
              `Remaining vested ADA (${required} lovelace) is below Cardano's minimum UTxO threshold (${minContinuationAda} lovelace). Wait until full unlock to claim everything cleanly.`,
            );
          }
          remValue[unit] = required;
        }
      }
      continuation.push(
        output({
          address: vesting.utxo.output.address,
          value: remValue,
          datum: { type: "inline", data: encodeVestingDatum(vesting.datum) },
        }),
      );
    }

    const authGuard =
      vesting.datum.beneficiary.type === "vkey"
        ? guard.pubKey({ keyHash: vesting.datum.beneficiary.hash })
        : false;

    return this.builder.build(
      [
        spend.plutus({
          utxo: vesting.utxo,
          script: this.scriptInput("linearVesting"),
          datum: "inline",
          redeemer: { data: vestingClaimRedeemer() },
        }),
        ...continuation,
        validity({ from: Number(now) }),
        authGuard,
      ],
      { payer: this.wallet },
    );
  }
}
