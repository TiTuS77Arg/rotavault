import { resolve } from "node:path";

import { MeshWallet, output, outputOf, stringToHex, TxBuilder } from "@meshsdk/core";

import {
  bundledBlueprint,
  deriveScripts,
  hasBundledBlueprint,
  RotaVaultContract,
} from "./contract.js";
import { paymentCredOf } from "./codec.js";
import {
  createProvider,
  createRotaVaultFromEnv,
  createWalletFromMnemonic,
  loadDeploymentParams,
  loadEnv,
  loadSavedDeployment,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
  writeSavedDeployment,
} from "./node.js";
import {
  ADA_ASSET,
  DEFAULT_CREATOR_DEPOSIT,
  DEFAULT_SETTINGS_TOKEN_NAME,
  DeploymentParams,
  SavedDeployment,
} from "./types.js";

const formatAda = (lovelace: bigint) =>
  `${(Number(lovelace) / 1_000_000).toFixed(2)} ADA`;

async function cmdGenerateWallet() {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  console.log("Generated fresh testnet (preprod) wallet.");
  console.log("Store MNEMONIC in off-chain/.env.local (gitignored) — never commit it.\n");
  console.log(`ADDRESS=${address}`);
  console.log(`MNEMONIC=${words.join(" ")}`);
}

async function cmdStatus(deploymentPath: string) {
  console.log(
    `Blueprint bundled: ${hasBundledBlueprint() ? `yes (${bundledBlueprint!.validators.length} validators)` : "no (run `just build-on-chain`)"}`,
  );
  const envRes = loadEnv(undefined, false);
  if (!envRes.ok) {
    console.log(`Environment incomplete — missing: ${envRes.missing.join(", ")}`);
    return;
  }
  console.log(`Network: ${envRes.env.network} (provider: ${envRes.env.provider.kind})`);
  try {
    const saved = loadSavedDeployment(deploymentPath);
    console.log(`Deployment file: ${deploymentPath}`);
    console.log(`  settingsPolicyId:        ${saved.scripts.settingsPolicyId}`);
    console.log(`  settingsAddress:         ${saved.scripts.settingsAddress}`);
    console.log(`  circlePolicyId:          ${saved.scripts.circlePolicyId}`);
    console.log(`  circleAddress:           ${saved.scripts.circleAddress}`);
    console.log(`  settlementHash:          ${saved.scripts.settlementHash}`);
    console.log(`  settlementRewardAddress: ${saved.scripts.settlementRewardAddress}`);
    console.log(`  linearVestingHash:       ${saved.scripts.linearVestingHash}`);
    console.log(`  linearVestingAddress:    ${saved.scripts.linearVestingAddress}`);
  } catch {
    console.log(`No deployment file found yet at ${deploymentPath}. Run: just -f off-chain/Justfile deploy`);
  }
}

async function cmdDeploy(deploymentPath: string) {
  const envRes = loadEnv(undefined, true);
  if (!envRes.ok) {
    console.error(`Missing environment variables: ${envRes.missing.join(", ")}`);
    process.exit(1);
  }
  const { env } = envRes;
  const provider = createProvider(env.provider);
  const wallet = await createWalletFromMnemonic(env.mnemonic, env.networkId, provider);
  const adminAddress = await wallet.getChangeAddress();
  const treasuryAddress = (process.env.TREASURY_ADDRESS ?? adminAddress).trim();
  const feeBps = BigInt(process.env.PROTOCOL_FEE_BPS ?? "200");
  const applyDelayMs = BigInt(process.env.SETTINGS_APPLY_DELAY_MS ?? "300000");

  console.log(`Deploying RotaVault to ${env.network} from ${adminAddress} ...`);
  try {
    const tip = await provider.fetchLatestBlock();
    console.log(`Connected to ${env.provider.kind} (tip slot ${tip.slot}, height ${tip.height}).`);
  } catch (err) {
    throw new Error(
      `Provider authentication/connection failed for ${env.network} (${env.provider.kind}). ` +
        `Verify your preprod API key in off-chain/.env.local (Demeter keys must be Blockfrost-m1 preprod resource keys starting with blockfrost1... or legacy dmtr_..., with optional DEMETER_ENDPOINT). ` +
        `Details: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  await topupOnDevnet(provider, adminAddress, "100");
  let utxos = await wallet.getUtxos();
  if (utxos.length === 0) {
    throw new Error(
      `Deployer wallet ${adminAddress} has no UTxOs. Fund it from the Cardano preprod faucet first.`,
    );
  }
  const network = await resolveNetwork(env.provider, env.network, provider);

  if (utxos.length === 1) {
    console.log("0/5 Splitting single faucet UTxO to create a dedicated 10 tADA collateral UTxO ...");
    const splitBuilder = new TxBuilder({ network, provider });
    const splitTx = await splitBuilder.build(
      [output({ address: adminAddress, value: { lovelace: 10_000_000n } })],
      { payer: wallet },
    );
    await splitTx.sign();
    await splitTx.submit();
    console.log(`    submitted: ${splitTx.txHash}`);
    await waitForTx(provider, splitTx.txHash, 90, 2_000, adminAddress);
    console.log("    confirmed.");
    utxos = await wallet.getUtxos();
  }

  const seedUtxo =
    utxos.find((u) => {
      const ada = u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0";
      return u.output.amount.length === 1 && BigInt(ada) >= 150_000_000n;
    }) ?? utxos[0];

  const adminCred = paymentCredOf(adminAddress);
  const tokenNameHex = stringToHex(DEFAULT_SETTINGS_TOKEN_NAME);
  const params: DeploymentParams = {
    settingsSeed: {
      txHash: seedUtxo.input.txHash,
      outputIndex: seedUtxo.input.outputIndex,
    },
    proposeAuth: adminCred,
    applyAuth: adminCred,
    applyDelayMs,
    settingsTokenNameHex: tokenNameHex,
  };

  const scripts = deriveScripts(params, env.networkId);
  const contract = new RotaVaultContract({
    provider,
    network,
    wallet,
    deployment: params,
  });

  console.log("1/5 Minting singleton ContractsLibrary Settings NFT ...");
  const bootstrapTx = await contract.bootstrapSettings(seedUtxo, {
    treasury: treasuryAddress,
    feeBps,
    minMembers: 2n,
    maxMembers: 12n,
    minQuota: 2_000_000n,
    minOutputAda: 2_000_000n,
  });
  await bootstrapTx.sign();
  await bootstrapTx.submit();
  console.log(`    submitted: ${bootstrapTx.txHash}`);
  await waitForTx(provider, bootstrapTx.txHash, 90, 2_000, adminAddress);
  console.log("    confirmed.");

  console.log("2/5 Registering settlement withdraw-0 stake credential ...");
  const regTx = await contract.registerSettlementScript();
  await regTx.sign();
  await regTx.submit();
  console.log(`    submitted: ${regTx.txHash}`);
  await waitForTx(provider, regTx.txHash, 90, 2_000, adminAddress);
  console.log("    confirmed.");

  const defaultHolder =
    env.network === "mainnet"
      ? adminAddress
      : "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
  const refHolder = (process.env.REF_SCRIPT_ADDRESS ?? defaultHolder).trim();

  console.log(`3/5 Publishing CIP-33 reference script: circle → ${refHolder} ...`);
  const refCircleTx = await contract.publishReferenceScript("circle", refHolder);
  await refCircleTx.sign();
  await refCircleTx.submit();
  await waitForTx(provider, refCircleTx.txHash, 90, 2_000, adminAddress);
  const refCircleOut = outputOf(refCircleTx, "ref_circle");
  console.log(`    confirmed: ${refCircleOut.txHash}#${refCircleOut.outputIndex}`);

  console.log("4/5 Publishing CIP-33 reference script: settlement ...");
  const refSettlementTx = await contract.publishReferenceScript("settlement", refHolder);
  await refSettlementTx.sign();
  await refSettlementTx.submit();
  await waitForTx(provider, refSettlementTx.txHash, 90, 2_000, adminAddress);
  const refSettlementOut = outputOf(refSettlementTx, "ref_settlement");
  console.log(`    confirmed: ${refSettlementOut.txHash}#${refSettlementOut.outputIndex}`);

  console.log("5/5 Publishing CIP-33 reference script: linear_vesting ...");
  const refVestingTx = await contract.publishReferenceScript("linearVesting", refHolder);
  await refVestingTx.sign();
  await refVestingTx.submit();
  await waitForTx(provider, refVestingTx.txHash, 90, 2_000, adminAddress);
  const refVestingOut = outputOf(refVestingTx, "ref_linearVesting");
  console.log(`    confirmed: ${refVestingOut.txHash}#${refVestingOut.outputIndex}`);

  const saved: SavedDeployment = {
    network: env.network,
    deployedAt: new Date().toISOString(),
    params: {
      settingsSeed: params.settingsSeed,
      proposeAuth: params.proposeAuth,
      applyAuth: params.applyAuth,
      applyDelayMs: params.applyDelayMs.toString(),
      settingsTokenNameHex: params.settingsTokenNameHex,
      referenceScripts: {
        circle: { txHash: refCircleOut.txHash, outputIndex: refCircleOut.outputIndex },
        settlement: {
          txHash: refSettlementOut.txHash,
          outputIndex: refSettlementOut.outputIndex,
        },
        linearVesting: {
          txHash: refVestingOut.txHash,
          outputIndex: refVestingOut.outputIndex,
        },
      },
    },
    scripts: {
      linearVestingHash: scripts.linearVestingHash,
      linearVestingAddress: scripts.linearVestingAddress,
      settingsPolicyId: scripts.settingsPolicyId,
      settingsAddress: scripts.settingsAddress,
      settingsUnit: scripts.settingsUnit,
      circlePolicyId: scripts.circlePolicyId,
      circleAddress: scripts.circleAddress,
      settlementHash: scripts.settlementHash,
      settlementRewardAddress: scripts.settlementRewardAddress,
    },
    txs: {
      settingsBootstrapTx: bootstrapTx.txHash,
      settlementRegisterTx: regTx.txHash,
      refScriptTxs: {
        circle: refCircleTx.txHash,
        settlement: refSettlementTx.txHash,
        linearVesting: refVestingTx.txHash,
      },
    },
  };
  writeSavedDeployment(deploymentPath, saved);
  console.log(`\nSaved deployment manifest to ${deploymentPath}`);
  console.log(JSON.stringify(saved.scripts, null, 2));
}

async function cmdCircles(deploymentPath: string) {
  const envRes = loadEnv(undefined, false);
  if (!envRes.ok) {
    console.error(`Missing environment variables: ${envRes.missing.join(", ")}`);
    process.exit(1);
  }
  const params = loadDeploymentParams(deploymentPath);
  const dummyWords =
    envRes.env.mnemonic.length > 0
      ? envRes.env.mnemonic
      : (MeshWallet.brew() as string[]);
  const { contract } = await createRotaVaultFromEnv(
    { ...envRes.env, mnemonic: Array.isArray(dummyWords) ? dummyWords : String(dummyWords).split(" ") },
    params,
  );
  const circles = await contract.fetchCircles();
  console.log(`Found ${circles.length} active circle UTxO(s):`);
  for (const { datum, utxo } of circles) {
    console.log(
      `- ${datum.circleId.slice(0, 16)}… | status=${datum.status.kind} | members=${datum.members.length}/${datum.config.targetMembers} | quota=${formatAda(datum.config.quota)} | bond=${formatAda(datum.config.collateralBond)} | utxo=${utxo.input.txHash.slice(0, 12)}…#${utxo.input.outputIndex}`,
    );
  }
}

async function cmdSeedDemo(deploymentPath: string) {
  const envRes = loadEnv(undefined, true);
  if (!envRes.ok) {
    console.error(`Missing environment variables: ${envRes.missing.join(", ")}`);
    process.exit(1);
  }
  const params = loadDeploymentParams(deploymentPath);
  const { contract, wallet, provider } = await createRotaVaultFromEnv(envRes.env, params);
  const myAddress = await wallet.getChangeAddress();
  const sevenDaysMs = 7 * 24 * 60 * 60_000;
  const joinDeadlineMs = Date.now() + sevenDaysMs;

  const presets = [
    {
      label: "Community Bond (Mode A · 3×50 ADA · 1x bond · 30% vesting · 1h rounds)",
      input: {
        targetMembers: 3,
        potAsset: ADA_ASSET,
        collateralAsset: ADA_ASSET,
        quota: 50_000_000n,
        collateralBond: 50_000_000n,
        slashPerQuota: 50_000_000n,
        roundDurationMs: 60 * 60_000,
        joinDeadlineMs,
        vestingBps: 3000,
        vestingDurationMs: 60 * 60_000,
        creatorDeposit: DEFAULT_CREATOR_DEPOSIT,
      },
    },
    {
      label: "Full Trustless (Mode B · 3×40 ADA · 2x bond · instant payout · 24h rounds)",
      input: {
        targetMembers: 3,
        potAsset: ADA_ASSET,
        collateralAsset: ADA_ASSET,
        quota: 40_000_000n,
        collateralBond: 80_000_000n,
        slashPerQuota: 40_000_000n,
        roundDurationMs: 24 * 60 * 60_000,
        joinDeadlineMs,
        vestingBps: 0,
        vestingDurationMs: 0,
        creatorDeposit: DEFAULT_CREATOR_DEPOSIT,
      },
    },
  ];

  for (const [idx, preset] of presets.entries()) {
    console.log(`\n[${idx + 1}/${presets.length}] Creating: ${preset.label}`);
    const created = await contract.createCircle(preset.input);
    await created.built.sign();
    await created.built.submit();
    console.log(`    circleId:  ${created.circleId}`);
    console.log(`    createTx:  ${created.built.txHash}`);
    await waitForTx(provider, created.built.txHash, 90, 2_000, myAddress);
    console.log("    confirmed. Joining as Turn #1 ...");

    const live = await contract.fetchCircleById(created.circleId);
    if (!live) {
      throw new Error(`Circle ${created.circleId} not indexed after confirmation.`);
    }
    const joined = await contract.joinCircle(live);
    await joined.sign();
    await joined.submit();
    console.log(`    joinTx:    ${joined.txHash}`);
    await waitForTx(provider, joined.txHash, 90, 2_000, myAddress);
    console.log("    confirmed (1/3 members).");
  }
  console.log("\nDemo circles ready on-chain.");
}

async function main() {
  const [, , command = "status", customPath] = process.argv;
  const network = (process.env.CARDANO_NETWORK ?? "preprod").trim();
  const deploymentPath = resolve(customPath ?? `../deployments/${network}.json`);

  switch (command) {
    case "status":
      await cmdStatus(deploymentPath);
      break;
    case "generate-wallet":
      await cmdGenerateWallet();
      break;
    case "deploy":
      await cmdDeploy(deploymentPath);
      break;
    case "circles":
      await cmdCircles(deploymentPath);
      break;
    case "seed-demo":
      await cmdSeedDemo(deploymentPath);
      break;
    default:
      console.error(`Unknown command "${command}". Expected: status | generate-wallet | deploy | circles | seed-demo`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
