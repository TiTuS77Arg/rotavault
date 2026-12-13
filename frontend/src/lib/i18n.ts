export type Lang = "en" | "es";

const LANG_KEY = "rotavault_lang_v1";

export function loadInitialLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "en" || saved === "es") return saved;
  } catch {
    // Ignore storage read errors.
  }
  return "en";
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Ignore storage write errors.
  }
}

const en = {
  pageTitle: "RotaVault — Rotating Savings Circles on Cardano",
  brandSubtitle: "Rotating Savings Circles",
  nav: {
    explore: "Circles",
    vestings: "My Payouts",
    create: "Create Circle",
    guide: "How it Works",
    circlesSrHeading: "Live savings circles",
  },
  header: {
    networkTitle: (net: string, kind: string) =>
      `Network: ${net} · Provider: ${kind} (click to configure)`,
    refresh: "Refresh on-chain data",
    connect: "Connect Wallet",
    disconnect: "Disconnect",
    syncedJustNow: "Synced just now",
    syncedAgo: (sec: number) => (sec < 60 ? `Synced ${sec}s ago` : `Synced ${Math.floor(sec / 60)}m ago`),
    syncing: "Syncing…",
  },
  hero: {
    eyebrow: "Non-custodial savings · Cardano",
    title: "Save together, without trusting a middleman.",
    subtitle:
      "Pool fixed contributions with 2–12 members on Cardano. Refundable security bonds protect every round automatically—no organizer ever holds your funds.",
    cta: "+ Start a Circle",
    howItWorksBtn: "How it works →",
    howItWorksAria: "How RotaVault works",
    steps: [
      {
        num: "1",
        title: "Join with a refundable bond",
        body: "Lock a security deposit to reserve your turn. Leave anytime before the circle fills for a 100% refund.",
      },
      {
        num: "2",
        title: "Contribute each round",
        body: "Every cycle, members pay one fixed quota. Missed payments are covered automatically from the defaulter's bond.",
      },
      {
        num: "3",
        title: "Collect the pot & bond",
        body: "Turns pay out in join order (instant or gradually streamed). When the final round closes, remaining bonds return in full.",
      },
    ],
  },
  stats: {
    liveCircles: "Live Circles",
    adaLocked: "ADA Locked",
    adaLockedSub: "Bonds & active pools",
    protocolFee: "Protocol Fee",
    protocolFeeSub: "Locked per circle",
    vestings: "Scheduled Payouts",
    vestingsSub: "Isolated vault releases",
  },
  banners: {
    noProvider: (net: string) =>
      `Connect a Cardano ${net} API key (Demeter, Koios, or Blockfrost) to load live circles, or configure it in frontend/.env.local.`,
    configureKey: "Configure Key",
    noDeployment:
      "No deployment manifest found (deployments/preprod.json). Run `just -f off-chain/Justfile deploy` and restart `just frontend`.",
    settingsUnreachable: (kind: string) =>
      `Connected to ${kind}, but the on-chain Settings UTxO could not be read (the key may be invalid or the provider may block browser CORS). Try Demeter Blockfrost-m1 or Blockfrost.`,
    wrongNetwork: (net: string) =>
      `Your wallet is on a different network. Switch your CIP-30 wallet to ${net} before signing transactions.`,
    noCollateral:
      "No collateral UTxO detected in your wallet. Enable collateral (usually 5 ₳) in your wallet settings so smart-contract transactions succeed.",
    lowBalance:
      "Your wallet balance is low for preprod testing. Request free test ADA from the official Cardano faucet.",
    openFaucet: "Open Faucet ↗",
    dismiss: "Dismiss",
    viewTx: "View on Cardanoscan ↗",
    techDetails: "Technical details",
    txPendingTitle: (label: string) => `${label} in progress`,
    txStages: {
      building: "Building transaction",
      signing: "Approve in wallet",
      confirming: "Confirming on-chain",
    },
    pendingCircle: (idShort: string) =>
      `Your new circle (#${idShort}) is waiting for its first preprod block (~20s). It will open automatically once indexed.`,
    cancelWait: "Stop waiting",
    txConfirmed: (label: string) => `${label} confirmed on-chain.`,
    txTimeout: (label: string) =>
      `${label} was submitted, but indexing is taking longer than expected. Click Refresh shortly or inspect it on Cardanoscan.`,
  },
  filters: {
    all: "All",
    open: "Open to Join",
    active: "Active",
    mine: "My Circles",
    settling: "Ready to Close",
    emptyTitle: "No live circles match this view yet.",
    emptyAll:
      "Be the first to launch a savings circle on preprod and share its invite link with members.",
    emptyFiltered: "Try switching the filter chip above or create a new circle.",
    emptyNoProvider: "Configure a preprod provider key to explore live RotaVault circles.",
    emptyCta: "+ Create the First Circle",
    showAll: "Show All Circles",
  },
  card: {
    totalPot: "Total Pot",
    quota: "Quota / Round",
    bond: "Security Bond",
    joinWindow: "Join Window",
    roundLeft: (r: number) => `Round ${r} Left`,
    settlement: "Status",
    readyToClose: "Ready to close",
    closed: "Closed",
    overdue: "Overdue",
    seatsProgress: (cur: number, max: number) => `${cur} of ${max} seats filled`,
    roundProgress: (r: number, total: number, paid: number) =>
      `Round ${r} of ${total} · ${paid}/${total} paid`,
    modeCommunity: (m: string) => `Friends · ${m}× deposit`,
    modeFull: (m: string) => `Full protection · ${m}× deposit`,
    cardSubtitle: (roundLen: string, modeText: string) => `Every ${roundLen} · ${modeText}`,
    ctaViewJoin: "View & Join →",
    ctaPayNow: "Pay Now →",
    ctaOpen: "View details →",
    vested: (pct: number) => `${pct}% gradual release`,
    instant: "Instant payout",
    crossAsset: "Custom token",
    tagJoined: "Joined",
    tagCreator: "Creator",
    tagPayNow: (r: number) => `Pay Round ${r}`,
    tagDisburse: "Payout ready",
  },
  detail: {
    back: "All Circles",
    copyInvite: "Copy Invite Link",
    copyCircleLink: "Copy Circle Link",
    copied: "Copied ✓",
    copy: "Copy",
    verifyRules: "Verify protocol contracts",
    roundChip: (n: number) => `Round ${n}`,
    quota: "Quota / Round",
    bond: "Security Bond",
    collected: "Collected This Round",
    joinDeadline: "Join Window",
    roundDeadline: "Round Deadline",
    feeSnapshot: "Locked Fee",
    closed: "Closed",
    overdue: "Overdue",
    nextStepLabel: "What happens next",
    nextStep: {
      recruitingVisitor: (seatsLeft: number, bond: string, turn: number) =>
        `${seatsLeft} ${seatsLeft === 1 ? "seat" : "seats"} left. Joining locks ${bond} as a refundable security bond and reserves Turn #${turn}.`,
      recruitingMember: (turn: number, seatsLeft: number) =>
        `You hold Turn #${turn}. Share the invite link while waiting for ${seatsLeft} more ${seatsLeft === 1 ? "member" : "members"}. You can leave anytime before it fills for a full refund.`,
      recruitingExpired:
        "The join window closed before all seats filled. Cancel the circle so every member can recover their bond.",
      activeMustPay: (round: number, quota: string) =>
        `Round ${round} is active. Pay your ${quota} quota before the deadline to keep your security bond untouched.`,
      activePaid: (round: number, remaining: number) =>
        `You are covered for Round ${round}. Waiting on ${remaining} remaining ${remaining === 1 ? "member" : "members"}.`,
      activeVisitor: (round: number, remaining: number) =>
        `Round ${round} is underway with ${remaining} ${remaining === 1 ? "payment" : "payments"} still pending.`,
      activeAllCovered: (round: number, turn: number) =>
        `Every quota for Round ${round} is covered. Anyone can trigger the automatic payout to Turn #${turn}.`,
      activeOverdue: (round: number) =>
        `Round ${round} is past its deadline. Anyone can deduct an unpaid member's bond to keep the circle moving—only standard network fees apply.`,
      completed:
        "All rounds are complete! Claim your own refundable bond below, or close the circle to return every remaining balance in a single transaction.",
      windingDown:
        "A member exhausted their security bond, so the circle entered safe wind-down. Unfinished-round deposits and all remaining bonds can now be recovered.",
      cancelled:
        "This circle was cancelled before starting. All security bonds and the creator deposit can be returned below.",
    },
    rulesTitle: "Circle Rules & Projected Payout",
    ruleMode: "Protection Mode",
    ruleFee: "Locked Protocol Fee",
    ruleRoundLen: "Round Duration",
    ruleSlash: "Deduction / Missed Quota",
    ruleVesting: "Payout Release",
    ruleVestingInstant: "100% instant at payout",
    ruleVestingSplit: (inst: number, vest: number, dur: string) =>
      `${inst}% instant · ${vest}% streamed over ${dur}`,
    ruleSplit: "Projected Net Payout",
    ruleSplitValues: (inst: string, vest: string, fee: string) =>
      vest ? `${inst} instant + ${vest} vested (fee: ${fee})` : `${inst} instant (fee: ${fee})`,
    ruleCreatorDep: "Creator Vault Deposit",
    ruleRefundable: (amt: string) => `${amt} (returned on close)`,
    actions: {
      join: (bond: string, turn: number) => `Join Turn #${turn} · Lock ${bond}`,
      connectToJoin: (bond: string) => `Connect Wallet to Join (${bond})`,
      leave: "Leave & Reclaim Bond",
      cancel: "Cancel Circle",
      contribute: (round: number, quota: string) => `Pay Round ${round} (${quota})`,
      connectToContribute: (round: number, quota: string) =>
        `Connect Wallet to Pay Round ${round} (${quota})`,
      disburse: (round: number) => `Send Round ${round} Payout`,
      connectToDisburse: (round: number) => `Connect Wallet to Send Round ${round} Payout`,
      claimExit: "Claim My Balance",
      settleAll: "Return All Balances & Close",
      connectToSettle: "Connect Wallet to Close Circle",
      slash: "Cover Missed Payment",
      liquidate: "Wind Down Circle",
      switchNet: (net: string) => `Switch wallet to ${net}`,
    },
    tableTitle: "Members & Payout Order",
    cols: {
      turn: "Turn",
      member: "Member",
      bondLeft: "Bond Left",
      roundStatus: "Round Status",
      defaults: "Missed",
      action: "Action",
    },
    you: "You",
    recipient: "Receives Pot",
    covered: "Paid",
    pending: "Pending",
    openSeat: "Open seat",
    yourTurnNext: "Your turn if you join next",
    confirm: {
      joinTitle: (turn: number) => `Join circle at Turn #${turn}?`,
      joinBullets: (bond: string, quota: string, rounds: number, turn: number) => [
        `Locks ${bond} as a refundable security deposit in the circle smart contract.`,
        `Assigns you payout Turn #${turn} out of ${rounds}.`,
        `Once all ${rounds} seats fill, you commit to paying ${quota} each round. Before it fills, you can leave anytime for a 100% refund.`,
      ],
      leaveTitle: "Leave circle & reclaim bond?",
      leaveBullets: (bond: string) => [
        `Removes you from this circle and returns your full ${bond} deposit immediately.`,
        "You can only leave while seats are still open.",
      ],
      cancelTitle: "Cancel this circle?",
      cancelBullets: (hasMembers: boolean) =>
        hasMembers
          ? [
              "Marks the circle as Cancelled so every enrolled member can reclaim 100% of their bond.",
              "This action cannot be undone.",
            ]
          : [
              "Closes the empty circle, burns its tracking NFT, and returns your creator deposit.",
              "This action cannot be undone.",
            ],
      disburseTitle: (round: number, turn: number) => `Send Round ${round} payout to Turn #${turn}?`,
      disburseBullets: (inst: string, vest: string, fee: string, recipient: string, turn: number) => [
        `Recipient (Turn #${turn}): ${recipient}`,
        vest
          ? `Winner receives ${inst} immediately plus ${vest} in a personal linear-vesting vault.`
          : `Winner receives ${inst} immediately.`,
        `Protocol treasury receives the locked fee of ${fee}.`,
      ],
      slashTitle: (turn: number) => `Cover missed payment for Turn #${turn}?`,
      slashBullets: (slash: string, turn: number) => [
        `Deducts ${slash} from Turn #${turn}'s own locked security deposit—none of your savings are spent (only the standard Cardano tx fee).`,
        "Marks their current round as covered so the rest of the circle stays on schedule.",
      ],
      liquidateTitle: (turn: number) => `Wind down circle due to insolvency (Turn #${turn})?`,
      liquidateBullets: (turn: number) => [
        `Turn #${turn} no longer has enough collateral left to cover another missed round.`,
        "Transitions the circle into safe Wind Down so honest members can reclaim their current-round deposits and all remaining bonds.",
        "This stops future rounds permanently.",
      ],
      settleTitle: "Return all balances & close circle?",
      settleBullets: [
        "Distributes every member's remaining deposit and refundable bond in a single atomic transaction.",
        "Returns the creator's vault deposit and burns the circle NFT permanently.",
      ],
      contributeTitle: (round: number) => `Pay Round ${round} quota?`,
      contributeBullets: (quota: string, round: number) => [
        `Deposits ${quota} into the circle vault for Round ${round}.`,
        "Keeps your refundable security bond untouched and moves the round closer to payout.",
      ],
      cancelBtn: "Back",
      proceedBtn: "Confirm & Sign",
    },
  },
  create: {
    title: "Create a Savings Circle",
    subtitle: "Define your contribution rules once—they are enforced immutably on Cardano.",
    templatesLabel: "Start from a template",
    templates: [
      {
        id: "demo",
        name: "Quick Preprod Demo",
        meta: "3 × 50 ₳ · 1× bond · 10 min · 30% vested",
      },
      {
        id: "friends",
        name: "Friends Monthly",
        meta: "4 × 100 ₳ · 1× bond · 30 days · instant",
      },
      {
        id: "trustless",
        name: "Trustless Vault",
        meta: "3 × 50 ₳ · 2× full bond · 7 days · 20% vested",
      },
    ],
    modeLabel: "Protection Mode",
    modeCommunity: "Community Bond",
    modeCommunityDesc:
      "Lower upfront deposit (1× or more). Ideal for people who know each other; if a bond runs dry, the circle winds down safely.",
    modeCommunityHint:
      "Note: Partial bonds rely on social trust beyond the bond. Earlier payouts are irreversible, while remaining deposits unwind cleanly on insolvency.",
    modeFull: "Full Trustless",
    modeFullDesc:
      "Deposit covers every remaining round (N−1)×. Built for open groups of strangers with full default coverage.",
    members: "Members (2–12)",
    quotaAda: "Quota per round (ADA)",
    quotaToken: "Quota per round (base units)",
    bondMult: "Security deposit (missed rounds covered)",
    bondMultFull: "Security deposit (full coverage)",
    bondMultFullVal: (m: number) => `${m}× (covers all remaining turns)`,
    roundDuration: "How often is each round?",
    freqPresets: {
      "10m": "10 min",
      "1d": "Daily",
      "7d": "Weekly",
      "30d": "Monthly",
    },
    advancedTitle: "Advanced options (gradual release, join window, custom token)",
    instantPayoutShort: "Instant payout",
    customTokenShort: "Custom token",
    joinWindowShort: "Join:",
    joinWindow: "Join window",
    units: { min: "minutes", hours: "hours", days: "days" },
    vestingToggle: "Gradual payout release (linear vesting)",
    vestingHint:
      "Both beneficiary and locker are set to the winner—vesting smooths payout release over time and cannot be clawed back by third parties.",
    vestingShare: (pct: number) => `Vested share: ${pct}% (${100 - pct}% instant)`,
    vestingDuration: "Vesting unlock duration",
    crossAssetToggle: "Cross-asset circle (ADA bond + native token pot)",
    crossAssetNote:
      "Members lock ADA as collateral while contributing a Cardano native token (e.g. a stablecoin) each round—no price oracle required.",
    policyId: "Token policy ID (56 hex chars)",
    assetNameAscii: "Token ticker / name",
    assetNameHex: "Token asset name (raw hex)",
    useRawHex: "Enter raw hex instead",
    hexPreview: (hex: string) => `Hex: ${hex || "(empty)"}`,
    slashAda: "ADA deducted per missed quota",
    summaryTitle: "Live Circle Summary",
    fullPot: "Full Round Pot",
    bondPerMember: "Refundable Bond / Member",
    protocolFee: (pct: string) => `Locked Fee (${pct}%)`,
    winnerSplit: "Winner Payout / Round",
    instantLabel: "instant",
    vestedLabel: "vested",
    upfrontCost: "Your cost to open vault",
    creatorJoinNote: (dep: string) =>
      `Creating opens the vault at 0 seats and locks a refundable ${dep} deposit (returned when the circle closes). Join right after if you want Turn #1.`,
    submit: "Create Savings Circle",
    connectToSubmit: "Connect Wallet to Create",
    fixQuotaBtn: (ada: number) => `Use ${ada} ₳`,
    validation: {
      noSettings: "Protocol settings are still loading from Cardano.",
      badMembers: "Enter a whole number of members between 2 and 12.",
      belowMinQuota: (min: string) => `Quota is below the protocol minimum (${min}).`,
      minAdaQuota: (min: string) => `Minimum ADA quota is ${min}.`,
      minFee: (members: number, feePct: string, feeAmt: string, minAda: string, suggested: number) =>
        `With ${members} members at a ${feePct}% fee (${feeAmt}), the fee is below Cardano's ${minAda} minimum output. Set quota to at least ${suggested} ₳.`,
      minVested: (min: string) =>
        `Vested portion must be at least ${min} when gradual vesting is enabled.`,
      minInstant: (min: string) => `Instant payout must be at least ${min}.`,
      badPolicy: "Token policy ID must be exactly 56 hexadecimal characters.",
      badAssetName: "Token asset name must encode to at most 32 bytes (64 hex chars).",
      badBondMult: (max: number) =>
        `Security deposit multiple must be between 1 and ${max} for this circle size.`,
      minSlash: (min: string) => `ADA deduction per missed quota must be at least ${min}.`,
      badRound: "Round duration must be greater than 0.",
      badJoin: "Join window must be at least 3 minutes from now.",
      badVestingDur: "Vesting duration must be greater than 0 when vesting is enabled.",
    },
  },
  vestings: {
    title: "Scheduled Payouts",
    cardTitle: "Scheduled Payout",
    beneficiary: "Recipient",
    viewReceipt: "View receipt on Cardanoscan",
    mineOnly: (n: number) => `My payouts (${n})`,
    allProtocol: (n: number) => `All payouts (${n})`,
    publicScopeNote:
      "Showing active protocol payouts across live circles. Connect your wallet to filter and claim yours.",
    partialWaitMin: (min: string) =>
      `Wait until at least ${min} is unlocked (and at least ${min} remains, or full unlock) to stay above Cardano's minimum UTxO.`,
    emptyWallet:
      "You have no scheduled payouts right now. When you win a round with gradual release enabled, it will appear here.",
    emptyNoWallet:
      "Connect your wallet to see and claim your scheduled payouts.",
    vestedPct: (pct: number) => `${pct}% unlocked`,
    total: "Total Amount",
    vestedNow: "Ready to Claim",
    remaining: "Still Unlocking",
    unlocksIn: "Fully Unlocks",
    unlocked: "Unlocked",
    claimFull: "Claim Full Amount",
    claimPartial: "Claim Ready Portion",
    connectToClaim: "Connect Wallet to Claim",
    otherBeneficiary: "Belongs to another member's wallet",
    isolatedNote:
      "Payouts with gradual release unlock smoothly over time. Claim whatever is ready anytime.",
  },
  modals: {
    close: "Close dialog",
    providerTitle: "Network & Data Provider",
    providerNote:
      "Saved in sessionStorage for this browser tab only. Your API key is never written to disk or sent anywhere except the chosen endpoint.",
    network: "Cardano Network",
    provider: "Provider",
    demeterOpt: "Demeter (Blockfrost-m1)",
    koiosOpt: "Koios (public or bearer token)",
    blockfrostOpt: "Blockfrost (existing key)",
    customOpt: "Custom Blockfrost URL / Yaci DevKit",
    baseUrl: "Base URL",
    apiKey: "API Key / Bearer Token",
    koiosKeyOpt: "Bearer Token (optional — public tier works without a key)",
    koiosKeyPlaceholder: "Leave empty for Koios public tier, or paste JWT…",
    endpointOpt: "Endpoint URL (optional)",
    resetEnv: "Reset to .env",
    saveSync: "Save & Sync",
    walletTitle: "Connect Cardano Wallet",
    walletSub: (net: string) => `Choose a CIP-30 browser wallet switched to ${net}.`,
    noWallets: (net: string) =>
      `No CIP-30 wallet extension was detected. Install one below, switch it to ${net}, and refresh this page.`,
    connectArrow: "Connect",
    contractsTitle: "Verified Contracts & Settings",
    contractsSub: (net: string) =>
      `Live Plutus V3 script identifiers deployed on Cardano ${net}. Because linear_vesting is parameterised by settings_policy, every vesting UTxO belongs exclusively to RotaVault.`,
    noManifest: "No deployment manifest synced yet.",
    liveParamsTitle: "Active On-Chain Settings",
    treasury: "Treasury Address",
    activeFee: "Protocol Fee",
    memberBounds: "Allowed Members",
    minQuota: "Minimum Quota",
    minOutputAda: "Min Output ADA",
    applyDelay: "Governance Delay",
    labels: {
      circleAddress: "Circle Multivalidator Address",
      circlePolicy: "Circle Thread-NFT Policy ID",
      settingsAddress: "Settings Multivalidator Address",
      settingsPolicy: "Settings Singleton Policy ID",
      settlementHash: "Settlement Withdraw-0 Script Hash",
      settlementReward: "Settlement Reward Address",
      vestingAddress: "Linear Vesting Address (Dedicated)",
      vestingHash: "Linear Vesting Script Hash",
      bootstrapTx: "Settings Bootstrap TX",
      registerTx: "Settlement Registration TX",
      refCircle: "CIP-33 Reference Script (circle)",
      refSettlement: "CIP-33 Reference Script (settlement)",
      refVesting: "CIP-33 Reference Script (linear_vesting)",
    },
    explorer: "Explorer ↗",
  },
  footer: {
    verifiedContracts: "Verified Contracts & Fee",
    faucet: "Preprod Faucet",
    github: "GitHub",
    powered: "Preprod Testnet · Unaudited · Cardano Plutus V3 · IOG ContractsLibrary v0.2.0",
    feeTag: (pct: string) => `Fee ${pct}%`,
  },
  extras: {
    guideTitle: "How RotaVault Works",
    sim: {
      eyebrow: "No wallet required · Interactive walkthrough",
      title: "See where every ADA goes in a 150 ₳ round",
      subtitle:
        "3 members × 50 ₳ quota (50 ₳ refundable bond each, 2.00% protocol fee). Switch scenarios to inspect exact on-chain settlement math.",
      barAria: "Round payout distribution",
      instant: "Winner (instant)",
      vested: "Winner (linear vesting)",
      vestedShort: "vested",
      fee: "Protocol fee",
      member1: "Turn #1 · Winner",
      member2: "Turn #2 · Paid on time",
      member3: "Turn #3 · Peer",
      treasury: "Protocol Treasury",
      bondIntact: "Bond untouched: 50 ₳",
      bondLeft: "Bond left",
      slashedLabel: "0 ₳ paid · Slashed",
      treasuryNote: "Locked at circle creation",
      footnote:
        "Simulation only — nothing is sent to Cardano. Matches exact on-chain integer arithmetic: fee = floor(150 × 200 / 10000) = 3 ₳. Turn #1's +147 ₳ is gross round payout (+97 ₳ net after their own 50 ₳ quota).",
      scenarios: {
        normal: {
          tab: "Normal round",
          headline: "All 3 members pay 50 ₳ → winner collects 147 ₳ immediately.",
          detail:
            "Once the third quota arrives, anyone can trigger withdraw-0 DisburseRound. All three 50 ₳ security bonds stay intact.",
        },
        slash: {
          tab: "Missed payment (Auto-slash)",
          headline: "Member #3 misses the deadline → bond covers their 50 ₳ automatically.",
          detail:
            "Anyone triggers permissionless SlashDefault after the round deadline. The validator deducts 50 ₳ from Member #3's bond—Turn #1 still receives the full 147 ₳ on schedule.",
        },
        vesting: {
          tab: "30% Linear Vesting",
          headline: "102.90 ₳ paid immediately + 44.10 ₳ locked in dedicated linear_vesting.",
          detail:
            "Smooths large payouts over time: 30% unlocks block-by-block in RotaVault's isolated ContractsLibrary linear_vesting vault where both beneficiary and locker belong exclusively to the winner.",
        },
      },
    },
    proofs: {
      eyebrow: "Auditable on-chain evidence",
      title: "Verified live on Cardano Preprod",
      subtitle:
        "Every core state transition—including permissionless default slashing, insolvent wind-down, vesting, NFT burning, and Plutus V3 attack refusals—was executed multi-wallet on live Preprod.",
      metricsBadge: "48 Aiken tests · 31 attacks · 147 checks",
      viewContracts: "Contract Addresses",
      groups: {
        slashComplete: {
          title: "Default Slash → Complete → Burn",
          badge: "Confirmed",
          desc: "Missed round covered from bond, withdraw-0 payout, final settlement, and thread NFT burned.",
        },
        insolvency: {
          title: "Partial-Bond Insolvency Wind-Down",
          badge: "WindingDown",
          desc: "Exhausted bond triggers permissionless LiquidateInsolvent so honest savers recover every remaining lovelace.",
        },
        liveVesting: {
          title: "Live 7-Day Vesting & Cancel Refund",
          badge: "Live Stream",
          desc: "29.40 ₳ currently streaming on RotaVault's isolated linear_vesting address plus empty-circle cancel burn.",
        },
      },
      attacksTitle: "Live Preprod Attacks Refused",
      attacksBadge: "PlutusFailure",
      attacksDesc:
        "Forged transactions submitted directly against our deployed Preprod validators were rejected by Plutus V3 evaluation before reaching a block:",
      attacks: [
        {
          name: "premature_slash_default",
          reason: "Spend[0] refused SlashDefault before round_deadline_ms.",
        },
        {
          name: "unauthorized_double_contribute",
          reason: "Spend[1] refused duplicate Contribute on an already-covered turn.",
        },
      ],
    },
    faq: {
      eyebrow: "Radical transparency",
      title: "Security & tough questions",
      subtitle:
        "Straight answers about custody, failure modes, governance boundaries, and audit status.",
      items: [
        {
          q: "What happens if the RotaVault website disappears tomorrow?",
          a: "Your funds remain 100% accessible on Cardano. Every circle UTxO carries its complete state inline, CIP-33 reference scripts live on-chain, and every action (Contribute, SlashDefault, DisburseRound, LiquidateInsolvent, ClaimExit, SettleAllExits, and linear_vesting Claim) is permissionless via any CLI or wallet transaction builder.",
        },
        {
          q: "Can an admin raise fees or alter rules inside my active circle?",
          a: "Protocol fee_bps is hard-capped at 10% on-chain and snapshotted immutably into each circle at creation, and Settings Close/Burn are permanently disabled. Any Settings change requires ContractsLibrary's delayed Propose/Apply window. On Preprod a single deployer key controls Settings with a 5-minute delay; v2 snapshots settlement/vesting script hashes per circle and moves Mainnet governance to a 48–72h multisig/DAO.",
        },
        {
          q: "Why support Community Partial Bonds (Mode A) as well as Full Collateral (Mode B)?",
          a: "Requiring (N−1)× or N× upfront collateral defeats real-world rotating savings for friends and local groups who pool funds precisely because they lack lump-sum capital. Mode A lets trusted groups start with a 1× bond backed by deterministic LiquidateInsolvent wind-down, while Mode B serves trustless cohorts of strangers.",
        },
        {
          q: "How do you protect against missed payments and early-winner defaults?",
          a: "Every missed round is slashed permissionlessly from the defaulter's refundable bond by anyone. For trustless groups of strangers, Mode B requires a full (N−1)× bond so every remaining round is covered on-chain. Optional linear_vesting (up to 80%) smooths payout delivery over time while keeping both beneficiary and locker assigned exclusively to the winner.",
        },
        {
          q: "Does RotaVault rely on price oracles, off-chain keepers, or a backend database?",
          a: "No price oracles, no backend server, and no centralized keeper. Even cross-asset circles (ADA bond + stablecoin pot) use a fixed slash_per_quota agreed at creation, and anyone—participant or third party—can trigger overdue slashing, round payouts, or final exits.",
        },
        {
          q: "Are these contracts audited for Cardano Mainnet?",
          a: "Not yet. RotaVault has 48 Aiken tests (31 explicit attack rejections + 100-iteration fuzz conservation), Yaci DevKit end-to-end tests, and 20+ live Preprod transactions, but it has not undergone an independent third-party audit. This deployment is strictly Cardano Preprod testnet with test funds only.",
        },
      ],
    },
  },
  errorBoundary: {
    title: "Something went wrong rendering RotaVault.",
    reload: "Reload page",
  },
};

const es: typeof en = {
  pageTitle: "RotaVault — Círculos de Ahorro Rotativo en Cardano",
  brandSubtitle: "Rondas de ahorro en cadena",
  nav: {
    explore: "Círculos",
    vestings: "Mis pagos",
    create: "Crear círculo",
    guide: "Cómo funciona",
    circlesSrHeading: "Círculos de ahorro en vivo",
  },
  header: {
    networkTitle: (net, kind) =>
      `Red: ${net} · Proveedor: ${kind} (clic para configurar)`,
    refresh: "Actualizar datos on-chain",
    connect: "Conectar wallet",
    disconnect: "Desconectar",
    syncedJustNow: "Sincronizado recién",
    syncedAgo: (sec) =>
      sec < 60 ? `Hace ${sec}s` : `Hace ${Math.floor(sec / 60)}m`,
    syncing: "Sincronizando…",
  },
  hero: {
    eyebrow: "Ahorro no custodial · Cardano",
    title: "Ahorrá en grupo, sin confiar en un intermediario.",
    subtitle:
      "Armá una ronda (tanda, vaquita o pasanaku) de 2 a 12 personas en Cardano. Garantías reembolsables protegen cada cuota de forma automática: nadie custodia tu dinero.",
    cta: "+ Crear un círculo",
    howItWorksBtn: "Cómo funciona →",
    howItWorksAria: "Cómo funciona RotaVault",
    steps: [
      {
        num: "1",
        title: "Sumate con garantía reembolsable",
        body: "Bloqueás un depósito para reservar tu turno. Si salís antes de que se complete el grupo, recuperás el 100%.",
      },
      {
        num: "2",
        title: "Aportá cada ronda",
        body: "En cada ciclo todos pagan una cuota fija. Si alguien falta, su cuota se cubre automáticamente desde su propia garantía.",
      },
      {
        num: "3",
        title: "Cobrá el pozo y tu garantía",
        body: "Los turnos se cobran por orden de ingreso (al instante o en tramos). Al finalizar, cada garantía restante vuelve íntegra.",
      },
    ],
  },
  stats: {
    liveCircles: "Círculos activos",
    adaLocked: "ADA bloqueado",
    adaLockedSub: "Garantías y pozos en curso",
    protocolFee: "Comisión",
    protocolFeeSub: "Fija por círculo",
    vestings: "Pagos programados",
    vestingsSub: "Bóveda de vesting propia",
  },
  banners: {
    noProvider: (net) =>
      `Configurá una API key de Cardano ${net} (Demeter, Koios o Blockfrost) para consultar círculos en vivo, o agregala en frontend/.env.local.`,
    configureKey: "Configurar key",
    noDeployment:
      "No se encontró el manifiesto de despliegue (deployments/preprod.json). Ejecutá `just -f off-chain/Justfile deploy` y reiniciá `just frontend`.",
    settingsUnreachable: (kind) =>
      `Conectado a ${kind}, pero no se pudo leer el UTxO de Settings on-chain (la key puede ser inválida o el proveedor bloquea CORS desde el navegador). Probá con Demeter Blockfrost-m1 o Blockfrost.`,
    wrongNetwork: (net) =>
      `Tu wallet está en otra red. Cambiá tu wallet CIP-30 a ${net} antes de firmar transacciones.`,
    noCollateral:
      "No se detectó collateral en tu wallet. Activalo (usualmente 5 ₳) desde los ajustes de tu wallet para operar con contratos inteligentes.",
    lowBalance:
      "Tu saldo es bajo para probar en preprod. Podés pedir tADA gratis en el faucet oficial de Cardano.",
    openFaucet: "Abrir Faucet ↗",
    dismiss: "Cerrar",
    viewTx: "Ver en Cardanoscan ↗",
    techDetails: "Detalle técnico",
    txPendingTitle: (label) => `${label} en proceso`,
    txStages: {
      building: "Armando transacción",
      signing: "Confirmá en tu wallet",
      confirming: "Confirmando en red",
    },
    pendingCircle: (idShort) =>
      `Tu nuevo círculo (#${idShort}) está esperando su primer bloque en preprod (~20s). Se abrirá automáticamente apenas se indexe.`,
    cancelWait: "Dejar de esperar",
    txConfirmed: (label) => `${label} confirmado en cadena.`,
    txTimeout: (label) =>
      `${label} fue enviado, pero la indexación tarda más de lo normal. Actualizá en unos segundos o revisalo en Cardanoscan.`,
  },
  filters: {
    all: "Todos",
    open: "Abiertos",
    active: "En curso",
    mine: "Mis círculos",
    settling: "Listos para cerrar",
    emptyTitle: "Todavía no hay círculos en esta vista.",
    emptyAll:
      "Creá el primer círculo de ahorro en preprod y compartí el enlace de invitación con tu grupo.",
    emptyFiltered: "Probá con otro filtro o creá un nuevo círculo.",
    emptyNoProvider: "Configurá una API key de preprod para explorar círculos de RotaVault.",
    emptyCta: "+ Crear el primer círculo",
    showAll: "Ver todos",
  },
  card: {
    totalPot: "Pozo total",
    quota: "Cuota / ronda",
    bond: "Garantía",
    joinWindow: "Inscripción",
    roundLeft: (r) => `Ronda ${r} resta`,
    settlement: "Estado",
    readyToClose: "Listo para cerrar",
    closed: "Cerrada",
    overdue: "Vencida",
    seatsProgress: (cur, max) => `${cur} de ${max} lugares ocupados`,
    roundProgress: (r, total, paid) =>
      `Ronda ${r} de ${total} · ${paid}/${total} pagos`,
    modeCommunity: (m) => `Amigos · garantía ${m}×`,
    modeFull: (m) => `Cobertura total · ${m}×`,
    cardSubtitle: (roundLen, modeText) => `Cada ${roundLen} · ${modeText}`,
    ctaViewJoin: "Ver y sumarme →",
    ctaPayNow: "Pagar ahora →",
    ctaOpen: "Ver detalle →",
    vested: (pct) => `${pct}% en cuotas`,
    instant: "Pago al instante",
    crossAsset: "Token propio",
    tagJoined: "Participás",
    tagCreator: "Creador",
    tagPayNow: (r) => `Pagar ronda ${r}`,
    tagDisburse: "Listo para cobrar",
  },
  detail: {
    back: "Todos los círculos",
    copyInvite: "Copiar invitación",
    copyCircleLink: "Copiar enlace",
    copied: "Copiado ✓",
    copy: "Copiar",
    verifyRules: "Verificar contratos del protocolo",
    roundChip: (n) => `Ronda ${n}`,
    quota: "Cuota / ronda",
    bond: "Garantía",
    collected: "Recaudado esta ronda",
    joinDeadline: "Cierre de inscripción",
    roundDeadline: "Vencimiento de ronda",
    feeSnapshot: "Comisión fijada",
    closed: "Cerrada",
    overdue: "Vencida",
    nextStepLabel: "Próximo paso",
    nextStep: {
      recruitingVisitor: (seatsLeft, bond, turn) =>
        `${seatsLeft === 1 ? "Queda 1 lugar" : `Quedan ${seatsLeft} lugares`}. Al unirte bloqueás ${bond} de garantía reembolsable y reservás el Turno #${turn}.`,
      recruitingMember: (turn, seatsLeft) =>
        `Tenés el Turno #${turn}. Compartí el link de invitación mientras faltan ${seatsLeft} ${seatsLeft === 1 ? "persona" : "personas"}. Podés salir antes de que se llene y recuperar el 100%.`,
      recruitingExpired:
        "La inscripción venció antes de completarse. Cancelá el círculo para que todos recuperen su garantía.",
      activeMustPay: (round, quota) =>
        `La Ronda ${round} está abierta. Pagá tu cuota de ${quota} antes del vencimiento para mantener tu garantía intacta.`,
      activePaid: (round, remaining) =>
        `Tu cuota de la Ronda ${round} ya está cubierta. Faltan ${remaining} ${remaining === 1 ? "miembro" : "miembros"}.`,
      activeVisitor: (round, remaining) =>
        `La Ronda ${round} está en curso y faltan ${remaining} ${remaining === 1 ? "pago" : "pagos"}.`,
      activeAllCovered: (round, turn) =>
        `Todas las cuotas de la Ronda ${round} están cubiertas. Cualquier persona puede disparar el pago automático al Turno #${turn}.`,
      activeOverdue: (round) =>
        `La Ronda ${round} venció. Cualquiera puede descontar la garantía de un miembro impago para que la ronda avance (solo abonás el fee de red).`,
      completed:
        "Se completaron todas las rondas. Retirá tu garantía abajo o cerrá el círculo para devolver todos los saldos en una sola transacción.",
      windingDown:
        "Un miembro agotó su garantía y el círculo entró en cierre seguro. Todos los aportes de la ronda incompleta y las garantías restantes se pueden retirar.",
      cancelled:
        "Este círculo fue cancelado antes de comenzar. Todas las garantías y el depósito inicial pueden devolverse abajo.",
    },
    rulesTitle: "Reglas del círculo y reparto proyectado",
    ruleMode: "Modo de protección",
    ruleFee: "Comisión fijada",
    ruleRoundLen: "Duración por ronda",
    ruleSlash: "Descuento por mora",
    ruleVesting: "Liberación del premio",
    ruleVestingInstant: "100% instantáneo al cobrar",
    ruleVestingSplit: (inst, vest, dur) =>
      `${inst}% al instante · ${vest}% liberado linealmente en ${dur}`,
    ruleSplit: "Pago neto proyectado",
    ruleSplitValues: (inst, vest, fee) =>
      vest ? `${inst} al instante + ${vest} en tramos (comisión: ${fee})` : `${inst} al instante (comisión: ${fee})`,
    ruleCreatorDep: "Depósito de bóveda (creador)",
    ruleRefundable: (amt) => `${amt} (se devuelve al cerrar)`,
    actions: {
      join: (bond, turn) => `Unirme al Turno #${turn} · Bloquear ${bond}`,
      connectToJoin: (bond) => `Conectar wallet para unirme (${bond})`,
      leave: "Salir y recuperar garantía",
      cancel: "Cancelar círculo",
      contribute: (round, quota) => `Pagar Ronda ${round} (${quota})`,
      connectToContribute: (round, quota) =>
        `Conectar wallet para pagar Ronda ${round} (${quota})`,
      disburse: (round) => `Enviar premio Ronda ${round}`,
      connectToDisburse: (round) => `Conectar wallet para pagar Ronda ${round}`,
      claimExit: "Retirar mi saldo",
      settleAll: "Devolver todos los saldos y cerrar",
      connectToSettle: "Conectar wallet para cerrar",
      slash: "Cubrir cuota impaga",
      liquidate: "Iniciar cierre seguro",
      switchNet: (net) => `Cambiá la wallet a ${net}`,
    },
    tableTitle: "Miembros y orden de cobro",
    cols: {
      turn: "Turno",
      member: "Miembro",
      bondLeft: "Garantía",
      roundStatus: "Estado",
      defaults: "Faltas",
      action: "Acción",
    },
    you: "Vos",
    recipient: "Cobra el pozo",
    covered: "Pagó",
    pending: "Pendiente",
    openSeat: "Lugar disponible",
    yourTurnNext: "Tu turno si te unís ahora",
    confirm: {
      joinTitle: (turn) => `¿Unirte al círculo en el Turno #${turn}?`,
      joinBullets: (bond, quota, rounds, turn) => [
        `Bloquea ${bond} como garantía reembolsable dentro del contrato inteligente.`,
        `Te asigna el Turno #${turn} de cobro sobre ${rounds}.`,
        `Cuando se completen los ${rounds} lugares, deberás aportar ${quota} por ronda. Antes de llenarse podés salir y recuperar el 100%.`,
      ],
      leaveTitle: "¿Salir y recuperar tu garantía?",
      leaveBullets: (bond) => [
        `Te retira del círculo y te devuelve de inmediato los ${bond} de garantía.`,
        "Solo se puede salir mientras siga abierta la inscripción.",
      ],
      cancelTitle: "¿Cancelar este círculo?",
      cancelBullets: (hasMembers) =>
        hasMembers
          ? [
              "Marca el círculo como Cancelado para que cada miembro recupere el 100% de su garantía.",
              "Esta acción no se puede deshacer.",
            ]
          : [
              "Cierra el círculo vacío, quema su NFT de control y te devuelve el depósito inicial.",
              "Esta acción no se puede deshacer.",
            ],
      disburseTitle: (round, turn) => `¿Enviar el premio de la Ronda ${round} al Turno #${turn}?`,
      disburseBullets: (inst, vest, fee, recipient, turn) => [
        `Destinatario (Turno #${turn}): ${recipient}`,
        vest
          ? `Recibe ${inst} al instante más ${vest} en su bóveda personal de liberación lineal.`
          : `Recibe ${inst} al instante.`,
        `La tesorería del protocolo recibe la comisión fijada de ${fee}.`,
      ],
      slashTitle: (turn) => `¿Cubrir la cuota impaga del Turno #${turn}?`,
      slashBullets: (slash, turn) => [
        `Descuenta ${slash} de la propia garantía bloqueada del Turno #${turn} (no usa tus fondos, solo el fee estándar de red).`,
        "Deja la ronda cubierta para que el resto del grupo cobre a tiempo.",
      ],
      liquidateTitle: (turn) => `¿Iniciar cierre seguro por insolvencia (Turno #${turn})?`,
      liquidateBullets: (turn) => [
        `El Turno #${turn} ya no tiene garantía suficiente para cubrir otra mora.`,
        "Cambia el círculo a cierre seguro para que los miembros al día recuperen su aporte actual y toda garantía restante.",
        "Detiene definitivamente las rondas futuras.",
      ],
      settleTitle: "¿Devolver todos los saldos y cerrar el círculo?",
      settleBullets: [
        "Distribuye las garantías y saldos pendientes de todos los miembros en una sola transacción atómica.",
        "Devuelve el depósito inicial del creador y quema el NFT del círculo.",
      ],
      contributeTitle: (round) => `¿Pagar tu cuota de la Ronda ${round}?`,
      contributeBullets: (quota, round) => [
        `Deposita ${quota} en la bóveda del círculo para la Ronda ${round}.`,
        "Mantiene tu garantía reembolsable intacta y acerca la ronda al cobro.",
      ],
      cancelBtn: "Volver",
      proceedBtn: "Confirmar y firmar",
    },
  },
  create: {
    title: "Crear un círculo de ahorro",
    subtitle: "Definí las reglas una sola vez: quedan inmutables en Cardano.",
    templatesLabel: "Arrancar desde una plantilla",
    templates: [
      {
        id: "demo",
        name: "Demo rápida en Preprod",
        meta: "3 × 50 ₳ · garantía 1× · 10 min · 30% en tramos",
      },
      {
        id: "friends",
        name: "Mensual entre amigos",
        meta: "4 × 100 ₳ · garantía 1× · 30 días · al instante",
      },
      {
        id: "trustless",
        name: "Bóveda sin confianza",
        meta: "3 × 50 ₳ · garantía total 2× · 7 días · 20% en tramos",
      },
    ],
    modeLabel: "Modo de protección",
    modeCommunity: "Garantía comunitaria",
    modeCommunityDesc:
      "Menor capital inmovilizado (1× o más). Ideal entre conocidos; si alguien agota su garantía, el círculo cierra en orden.",
    modeCommunityHint:
      "Nota: La garantía parcial requiere confianza grupal más allá del depósito. Los premios ya cobrados no se revierten, pero los fondos restantes cierran en orden ante insolvencia.",
    modeFull: "Cobertura total",
    modeFullDesc:
      "La garantía cubre todas las rondas restantes (N−1)×. Pensado para grupos abiertos entre desconocidos.",
    members: "Miembros (2–12)",
    quotaAda: "Cuota por ronda (ADA)",
    quotaToken: "Cuota por ronda (unidades base)",
    bondMult: "Garantía (cuotas de mora cubiertas)",
    bondMultFull: "Garantía (cobertura total)",
    bondMultFullVal: (m) => `${m}× (cubre todos los turnos restantes)`,
    roundDuration: "¿Cada cuánto se paga la ronda?",
    freqPresets: {
      "10m": "10 min",
      "1d": "Diaria",
      "7d": "Semanal",
      "30d": "Mensual",
    },
    advancedTitle: "Opciones avanzadas (pago en tramos, inscripción, token propio)",
    instantPayoutShort: "Pago al instante",
    customTokenShort: "Token propio",
    joinWindowShort: "Inscripción:",
    joinWindow: "Ventana de inscripción",
    units: { min: "minutos", hours: "horas", days: "días" },
    vestingToggle: "Liberación gradual del premio (vesting lineal)",
    vestingHint:
      "Tanto beneficiary como locker pertenecen al ganador: suaviza el cobro en el tiempo y ningún tercero puede confiscarlo.",
    vestingShare: (pct) => `Porción en tramos: ${pct}% (${100 - pct}% al instante)`,
    vestingDuration: "Duración del desbloqueo",
    crossAssetToggle: "Círculo multi-activo (garantía en ADA + pozo en token nativo)",
    crossAssetNote:
      "Los miembros bloquean ADA como garantía y aportan un token nativo de Cardano (ej. stablecoin) en cada ronda, sin oráculos de precio.",
    policyId: "Policy ID del token (56 hex)",
    assetNameAscii: "Ticker / nombre del token",
    assetNameHex: "Nombre del activo (hex)",
    useRawHex: "Ingresar hexadecimal manual",
    hexPreview: (hex) => `Hex: ${hex || "(vacío)"}`,
    slashAda: "ADA descontado por cuota impaga",
    summaryTitle: "Resumen en vivo",
    fullPot: "Pozo completo por ronda",
    bondPerMember: "Garantía reembolsable / miembro",
    protocolFee: (pct) => `Comisión fijada (${pct}%)`,
    winnerSplit: "Premio al ganador / ronda",
    instantLabel: "al instante",
    vestedLabel: "en tramos",
    upfrontCost: "Costo inicial para abrir bóveda",
    creatorJoinNote: (dep) =>
      `Crear abre la bóveda con 0 miembros y bloquea un depósito reembolsable de ${dep} (vuelve al cerrar). Sumate enseguida si querés el Turno #1.`,
    submit: "Crear círculo de ahorro",
    connectToSubmit: "Conectar wallet para crear",
    fixQuotaBtn: (ada) => `Usar ${ada} ₳`,
    validation: {
      noSettings: "Todavía se están cargando los parámetros desde Cardano.",
      badMembers: "Ingresá un número entero de miembros entre 2 y 12.",
      belowMinQuota: (min) => `La cuota está por debajo del mínimo del protocolo (${min}).`,
      minAdaQuota: (min) => `La cuota mínima en ADA es ${min}.`,
      minFee: (members, feePct, feeAmt, minAda, suggested) =>
        `Con ${members} miembros y ${feePct}% de comisión (${feeAmt}), el monto es menor al mínimo de salida de Cardano (${minAda}). Subí la cuota al menos a ${suggested} ₳.`,
      minVested: (min) =>
        `La porción en tramos debe ser de al menos ${min} cuando el vesting está activo.`,
      minInstant: (min) => `El pago instantáneo debe ser de al menos ${min}.`,
      badPolicy: "El Policy ID del token debe tener exactamente 56 caracteres hexadecimales.",
      badAssetName: "El nombre del token no puede superar 32 bytes (64 hex).",
      badBondMult: (max) =>
        `El múltiplo de garantía debe estar entre 1 y ${max} para esta cantidad de miembros.`,
      minSlash: (min) => `El descuento por cuota impaga debe ser de al menos ${min}.`,
      badRound: "La duración de ronda debe ser mayor a 0.",
      badJoin: "La ventana de inscripción debe ser de al menos 3 minutos.",
      badVestingDur: "La duración del vesting debe ser mayor a 0 cuando está activado.",
    },
  },
  vestings: {
    title: "Pagos programados",
    cardTitle: "Pago programado",
    beneficiary: "Beneficiario",
    viewReceipt: "Ver comprobante en Cardanoscan",
    mineOnly: (n) => `Mis pagos (${n})`,
    allProtocol: (n) => `Todos (${n})`,
    publicScopeNote:
      "Mostrando todos los pagos activos del protocolo. Conectá tu wallet para filtrar y retirar los tuyos.",
    partialWaitMin: (min) =>
      `Esperá a que haya al menos ${min} liberado (y al menos ${min} pendiente, o el desbloqueo total) para cumplir el mínimo UTxO de Cardano.`,
    emptyWallet:
      "No tenés pagos programados pendientes. Cuando ganes una ronda con liberación gradual, aparecerá acá.",
    emptyNoWallet:
      "Conectá tu wallet para revisar y retirar tus pagos programados.",
    vestedPct: (pct) => `${pct}% liberado`,
    total: "Monto total",
    vestedNow: "Listo para retirar",
    remaining: "Falta liberar",
    unlocksIn: "Se completa en",
    unlocked: "Liberado",
    claimFull: "Retirar todo",
    claimPartial: "Retirar lo disponible",
    connectToClaim: "Conectar wallet para retirar",
    otherBeneficiary: "Pertenece a la wallet de otro miembro",
    isolatedNote:
      "Los premios con liberación gradual se desbloquean de a poco. Podés retirar lo disponible en cualquier momento.",
  },
  modals: {
    close: "Cerrar ventana",
    providerTitle: "Red y proveedor de datos",
    providerNote:
      "Se guarda solo en sessionStorage para esta pestaña. Tu API key nunca se escribe en disco ni se envía fuera del endpoint elegido.",
    network: "Red de Cardano",
    provider: "Proveedor",
    demeterOpt: "Demeter (Blockfrost-m1)",
    koiosOpt: "Koios (público o con bearer token)",
    blockfrostOpt: "Blockfrost (key existente)",
    customOpt: "URL Blockfrost custom / Yaci DevKit",
    baseUrl: "URL base",
    apiKey: "API Key / Bearer Token",
    koiosKeyOpt: "Bearer Token (opcional — el tier público funciona sin key)",
    koiosKeyPlaceholder: "Dejalo vacío para Koios público o pegá tu JWT…",
    endpointOpt: "URL de endpoint (opcional)",
    resetEnv: "Restaurar .env",
    saveSync: "Guardar y sincronizar",
    walletTitle: "Conectar wallet de Cardano",
    walletSub: (net) => `Elegí una extensión CIP-30 configurada en ${net}.`,
    noWallets: (net) =>
      `No se detectó ninguna extensión CIP-30. Instalá una de las siguientes, cambiala a ${net} y recargá la página.`,
    connectArrow: "Conectar",
    contractsTitle: "Contratos verificados y parámetros",
    contractsSub: (net) =>
      `Identificadores Plutus V3 desplegados en Cardano ${net}. Al parametrizar linear_vesting con settings_policy, cada UTxO de vesting pertenece exclusivamente a RotaVault.`,
    noManifest: "Todavía no hay manifiesto de despliegue sincronizado.",
    liveParamsTitle: "Parámetros activos on-chain",
    treasury: "Dirección de tesorería",
    activeFee: "Comisión vigente",
    memberBounds: "Miembros permitidos",
    minQuota: "Cuota mínima",
    minOutputAda: "Mínimo por salida (ADA)",
    applyDelay: "Demora de gobernanza",
    labels: {
      circleAddress: "Dirección multivalidador Circle",
      circlePolicy: "Policy ID thread-NFT Circle",
      settingsAddress: "Dirección multivalidador Settings",
      settingsPolicy: "Policy ID singleton Settings",
      settlementHash: "Hash validador Settlement (withdraw-0)",
      settlementReward: "Dirección reward Settlement",
      vestingAddress: "Dirección Linear Vesting (dedicada)",
      vestingHash: "Hash Linear Vesting",
      bootstrapTx: "TX inicialización Settings",
      registerTx: "TX registro Settlement",
      refCircle: "Reference script CIP-33 (circle)",
      refSettlement: "Reference script CIP-33 (settlement)",
      refVesting: "Reference script CIP-33 (linear_vesting)",
    },
    explorer: "Explorador ↗",
  },
  footer: {
    verifiedContracts: "Contratos verificados y comisión",
    faucet: "Faucet Preprod",
    github: "GitHub",
    powered: "Preprod Testnet · Sin auditar · Cardano Plutus V3 · IOG ContractsLibrary v0.2.0",
    feeTag: (pct) => `Comisión ${pct}%`,
  },
  extras: {
    guideTitle: "Cómo funciona RotaVault",
    sim: {
      eyebrow: "Sin wallet · Recorrido interactivo",
      title: "Mirá a dónde va cada ADA en una ronda de 150 ₳",
      subtitle:
        "3 miembros × 50 ₳ de cuota (50 ₳ de garantía reembolsable cada uno, comisión 2.00%). Alterná escenarios para ver la aritmética exacta on-chain.",
      barAria: "Distribución del pozo de la ronda",
      instant: "Ganador (al instante)",
      vested: "Ganador (vesting lineal)",
      vestedShort: "en tramos",
      fee: "Comisión protocolo",
      member1: "Turno #1 · Ganador",
      member2: "Turno #2 · Pagó a tiempo",
      member3: "Turno #3 · Participante",
      treasury: "Tesorería del protocolo",
      bondIntact: "Garantía intacta: 50 ₳",
      bondLeft: "Garantía restante",
      slashedLabel: "0 ₳ pagó · Descontado",
      treasuryNote: "Fijada al crear el círculo",
      footnote:
        "Solo simulación — nada se envía a Cardano. Replica la aritmética entera exacta del validador: fee = floor(150 × 200 / 10000) = 3 ₳. Los +147 ₳ del Turno #1 son cobro bruto (+97 ₳ netos tras su propia cuota de 50 ₳).",
      scenarios: {
        normal: {
          tab: "Ronda normal",
          headline: "Los 3 miembros pagan 50 ₳ → el ganador recibe 147 ₳ al instante.",
          detail:
            "Apenas entra la tercera cuota, cualquiera dispara DisburseRound (withdraw-0). Las tres garantías de 50 ₳ quedan intactas.",
        },
        slash: {
          tab: "Mora cubierta (Slash)",
          headline: "El Miembro #3 vence sin pagar → su garantía cubre los 50 ₳ automáticamente.",
          detail:
            "Cualquier persona ejecuta SlashDefault sin permisos tras el vencimiento. El contrato descuenta 50 ₳ de la garantía del moroso y el Turno #1 cobra los 147 ₳ completos a tiempo.",
        },
        vesting: {
          tab: "30% Vesting lineal",
          headline: "102.90 ₳ al instante + 44.10 ₳ en la bóveda aislada de linear_vesting.",
          detail:
            "Suaviza el cobro de premios grandes en el tiempo: el 30% se desbloquea bloque a bloque en nuestra instancia aislada de ContractsLibrary linear_vesting donde beneficiary y locker pertenecen exclusivamente al ganador.",
        },
      },
    },
    proofs: {
      eyebrow: "Evidencia auditable en cadena",
      title: "Verificado en vivo en Cardano Preprod",
      subtitle:
        "Todas las transiciones críticas —slash por mora, cierre por insolvencia, vesting lineal, quema de NFT y rechazos de ataques Plutus V3— se ejecutaron con múltiples wallets en Preprod.",
      metricsBadge: "48 tests Aiken · 31 ataques · 147 checks",
      viewContracts: "Direcciones de contratos",
      groups: {
        slashComplete: {
          title: "Slash por mora → Cierre → Quema NFT",
          badge: "Confirmado",
          desc: "Cuota impaga cubierta desde garantía, desembolso withdraw-0, liquidación final y quema del thread NFT.",
        },
        insolvency: {
          title: "Cierre seguro por insolvencia (Modo A)",
          badge: "WindingDown",
          desc: "Al agotarse una garantía, LiquidateInsolvent devuelve aportes y garantías restantes a los miembros honestos.",
        },
        liveVesting: {
          title: "Vesting de 7 días activo y cancelación",
          badge: "En curso",
          desc: "29.40 ₳ liberándose en nuestra dirección aislada de linear_vesting más cancelación con devolución de depósito.",
        },
      },
      attacksTitle: "Ataques rechazados en vivo en Preprod",
      attacksBadge: "PlutusFailure",
      attacksDesc:
        "Transacciones maliciosas enviadas contra nuestros validadores desplegados en Preprod fueron rechazadas por Plutus V3 antes de entrar a un bloque:",
      attacks: [
        {
          name: "premature_slash_default",
          reason: "Spend[0] rechazó SlashDefault antes de vencer round_deadline_ms.",
        },
        {
          name: "unauthorized_double_contribute",
          reason: "Spend[1] rechazó un Contribute duplicado sobre un turno ya cubierto.",
        },
      ],
    },
    faq: {
      eyebrow: "Transparencia radical",
      title: "Seguridad y preguntas incómodas",
      subtitle:
        "Respuestas directas sobre custodia, casos límite, gobernanza y estado de auditoría.",
      items: [
        {
          q: "¿Qué pasa si la web de RotaVault desaparece mañana?",
          a: "Tus fondos siguen 100% accesibles en Cardano. Cada UTxO guarda su estado inline, los reference scripts CIP-33 viven en cadena y todas las acciones (Contribute, SlashDefault, DisburseRound, LiquidateInsolvent, ClaimExit, SettleAllExits y linear_vesting Claim) son permissionless desde cualquier CLI o builder.",
        },
        {
          q: "¿Puede un administrador subir la comisión o cambiar reglas de mi círculo activo?",
          a: "El fee_bps tiene tope duro del 10% on-chain, queda congelado en el datum de cada círculo al crearse y Settings tiene Close/Burn deshabilitados. Cualquier cambio exige el flujo diferido Propose/Apply de ContractsLibrary. En Preprod una sola clave administra Settings con 5 min de demora; en v2 los hashes de settlement/vesting quedan congelados por círculo y Mainnet operará con multisig/DAO y demora de 48–72 h.",
        },
        {
          q: "¿Por qué ofrecer Garantía Comunitaria (Modo A) además de Cobertura Total (Modo B)?",
          a: "Exigir (N−1)× o N× de colateral bloqueado anula el ahorro rotativo real entre amigos o comunidades que justamente arman rondas por no tener ese capital junto. El Modo A permite arrancar con 1× respaldado por cierre determinista LiquidateInsolvent, mientras el Modo B cubre grupos abiertos de desconocidos.",
        },
        {
          q: "¿Cómo protegen frente a cuotas impagas y abandono de ganadores tempranos?",
          a: "Cada cuota vencida se descuenta sin permisos de la garantía del moroso. Para grupos abiertos de desconocidos, el Modo B exige garantía total (N−1)× cubriendo todas las rondas restantes on-chain. El vesting lineal opcional (hasta 80%) suaviza la entrega del premio en el tiempo manteniendo beneficiary y locker exclusivamente bajo control del ganador.",
        },
        {
          q: "¿RotaVault depende de oráculos de precio, keepers o una base de datos central?",
          a: "Cero oráculos, cero backend y cero keeper centralizado. Incluso los círculos multi-activo (garantía en ADA + pozo en stablecoin) fijan slash_per_quota al crearse, y cualquier wallet puede ejecutar slash, desembolsos o salidas.",
        },
        {
          q: "¿Los contratos están auditados para Cardano Mainnet?",
          a: "Todavía no. RotaVault pasa 48 tests en Aiken (31 ataques explícitos + fuzzing de 100 iteraciones), E2E en Yaci DevKit y 20+ TXs en Preprod, pero requiere auditoría externa independiente antes de Mainnet. Este despliegue es exclusivamente en Cardano Preprod con fondos de prueba.",
        },
      ],
    },
  },
  errorBoundary: {
    title: "Ocurrió un error inesperado al mostrar RotaVault.",
    reload: "Recargar página",
  },
};

export type Copy = typeof en;

export const COPY: Record<Lang, Copy> = { en, es };
