# RotaVault — Business Model & Profitability Plan

## 1. The Market & Customer Pain

Rotating Savings and Credit Associations (**ROSCAs** — known across Latin America and emerging markets as *tandas*, *vaquitas*, *pasanakus*, *consórcios*, *juntas*, *natilleras*, *susus*, and *chamas*) move hundreds of billions of dollars annually among working-class families, freelancers, diaspora communities, and micro-entrepreneurs who face high bank spreads, inflation, or limited credit history.

Today, informal circles fail for three structural reasons:
1. **Organizer custody risk:** One person holds the pooled cash in a personal bank account or wallet — fraud, freezes, or disappearance wipe out the group.
2. **Default contagion:** When an early payout winner stops contributing, later members absorb the loss with no automated enforcement.
3. **Zero cross-border stablecoin rails:** Diaspora and remote-worker groups cannot easily run dollar-denominated circles without high remittance fees.

On Cardano specifically, the December 2026 AlphaGrowth DeFi readiness audit highlighted a clear gap in everyday non-speculative DeFi primitives (Cardano scored 51.3/100 overall, heavily weighted toward missing real-world financial rails rather than yet another AMM fork).

## 2. Target Customers

| Segment | Primary Circle Mode | Typical Ticket | Why They Switch to RotaVault |
|---|---|---|---|
| **Community groups & friends (LATAM / emerging markets)** | **Mode A — Community Bond** (`1×`–`2×` refundable bond) | 50–300 USDM/ADA per month, 4–10 members | Eliminates coordinator custody and awkward collection tracking; honest members recover funds cleanly via `LiquidateInsolvent` if someone defaults. |
| **Freelancers, DAOs & remote cohorts (trustless)** | **Mode B — Full Coverage / Cross-Asset** (`(N-1)×` ADA bond backing a stablecoin pot) | 100–500 USDM per month, 3–12 members | Full default protection with zero price oracles, zero human arbitrators, and optional `linear_vesting` on payouts. |
| **Fintechs, credit unions & diaspora apps (B2B2C)** | White-label / SDK integration over `rotavault-off-chain` | Programmatic circles | Turnkey audited non-custodial escrow rails with transparent on-chain settlement. |

## 3. Revenue Model (Enforced On-Chain)

RotaVault monetizes directly inside the Plutus V3 `settlement` withdraw-0 validator — no off-chain invoicing or manual fee collection:

- **Protocol settlement fee:** Configurable via `ContractsLibrary` delayed-apply `settings` (`0%`–`10%` hard-capped on-chain; **default `2.0%`**, i.e., `200 bps`, snapshotted immutably into each circle at creation).
- **Zero fee on cancelled circles:** If a circle fails to fill before `join_deadline_ms` and cancels, `0%` fee is charged and members recover 100% of their bonds.
- **No custody, no token required:** Revenue accrues directly in the circle's settlement asset (ADA or Cardano native stablecoin such as USDM/USDA) to the protocol treasury address.

### Optional Secondary Revenue (Post-Mainnet)
- **Partner integration / white-label tier:** Revenue share (e.g., 50 bps split) for wallet apps and LATAM on/off-ramp partners embedding RotaVault circles.
- **Sponsored institutional / employer circles:** Flat SaaS fee for HR / cooperative dashboards tracking circle health and automated reminders.

## 4. Unit Economics & Break-Even Analysis

Because RotaVault runs entirely on Cardano eUTxO validators with CIP-33 reference scripts and a static frontend, fixed operating costs are unusually low:

### Monthly Operating Cost (Mainnet Lean Operation)

| Line Item | Monthly Cost (USD) |
|---|---:|
| Chain data infrastructure (Demeter Pro / Blockfrost / Koios) | USD 150 |
| Static frontend hosting, domain, monitoring & alerts | USD 50 |
| Notification relay (optional email / WhatsApp reminders) | USD 100 |
| Ongoing maintenance & security operations reserve | USD 700 |
| **Total lean operating burn** | **USD 1,000 / month** |

*(One-time pre-mainnet external smart-contract audit estimated at USD 15,000–25,000, funded via Cardano Foundation grant / Catalyst / seed rather than recurring burn.)*

### Revenue & Break-Even Scenarios (at `1.5%`–`2.0%` settlement fee)

Assume an average active circle of **6 members × USD 100/month** = **USD 600 monthly round volume**:
- Protocol revenue per active circle per month at **2.0%**: **USD 12 / month** (at 1.5%: USD 9 / month).

| Stage | Active Circles | Active Users | Monthly Settled Volume | Monthly Protocol Revenue (2.0%) | Net Margin vs. USD 1,000 Burn |
|---|---:|---:|---:|---:|---:|
| **Operating Break-Even** | **84** | ~500 | USD 50,400 | **USD 1,008** | **+USD 8 / mo** |
| **Early Traction (Month 6)** | **500** | ~3,000 | USD 300,000 | **USD 6,000** | +USD 5,000 / mo |
| **Regional Growth (Year 1)** | **2,500** | ~15,000 | USD 1,500,000 | **USD 30,000** | +USD 29,000 / mo |
| **Scale (Year 2)** | **10,000** | ~60,000 | USD 6,000,000 | **USD 120,000** | +USD 119,000 / mo |

**Key takeaway:** Reaching operating break-even requires fewer than **85 active circles (~500 recurring savers)** — achievable through direct partnerships with 3–5 LATAM Cardano communities and student/freelancer groups without venture subsidies or inflationary token emissions.

## 5. Path to Mainnet

1. **Governance hardening:** Point `propose_auth` and `apply_auth` on the singleton `settings` NFT to a 2-of-3 / 3-of-5 multisig or DAO script (supported without changing validator code via `contracts_library/authorization`) and set `apply_delay` to 48–72 hours.
2. **Independent security audit:** Commission a focused Plutus V3 audit covering `circle.ak` and `settlement.ak` (`settings` and `linear_vesting` already reuse audited `ContractsLibrary` predicates).
3. **Stablecoin-first launch (USDM / USDA):** Launch Mode A and Mode B circles denominated in Cardano native USD stablecoins paired with local fiat on/off-ramps in Argentina, Mexico, Colombia, and Brazil.
4. **Mobile & invite UX:** Add optional push/WhatsApp due-date reminders and CIP-30 mobile wallet deep links (Vespr / Eternl mobile).
