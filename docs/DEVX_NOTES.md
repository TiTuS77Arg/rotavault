# DevX Notes — Building RotaVault with `cardano-init` & `ContractsLibrary`

Concrete developer-experience observations collected while building, testing, and deploying RotaVault during the Cardano DevX Hackathon (10–13 December 2026) using `cardano-init@0.6.1`, `input-output-hk/contracts-library-aiken v0.2.0`, Aiken `v1.1.24`, MeshJS `2.0.1`, and Yaci DevKit `0.12`.

## What Worked Very Well

1. **Zero-to-scaffold speed (`cardano-init`):** Generating an aligned Aiken + MeshJS + Yaci DevKit + `Justfile` + `spec/` workspace in one prompt eliminated hours of boilerplate wiring and immediately enforced a consistent `just build` / `just test` lifecycle.
2. **Composable `ContractsLibrary` predicates:** Importing `settings/{reference, types, utils}`, `vesting/linear`, `authorization.is_authorized`, and `withdraw_zero.accept_registration` directly let us focus on ROSCA-specific accounting instead of re-writing delayed governance or vesting math.
3. **Ephemeral Yaci DevKit integration (`devnet/`):** Running real Plutus V3 transactions (including CIP-33 reference scripts and Conway `withdraw-0` stake registrations) against an ephemeral local chain caught ledger-level issues (validity intervals, min-UTxO thresholds, and stake-credential handling) long before touching Preprod.

## Friction Points & Suggested Improvements

1. **Unparameterized `linear_vesting` script address collisions on shared testnets:**
   - *Observed:* Deploying ContractsLibrary's unparameterized `linear_vesting` validator directly places every protocol's vesting UTxOs on the exact same Preprod enterprise script address. In our first Preprod deployment, querying the vesting address returned 20 unrelated UTxOs from other hackathon teams' tokens (`JUJUR`, `TAIL`, `STEADY`, `VDROP`, etc.).
   - *Fix applied:* Added a `settings_policy: PolicyId` parameter to `on-chain/validators/linear_vesting.ak` so each deployment derives an isolated script address.
   - *Suggestion:* Document namespace parameterization (e.g. binding to `settings_policy`) directly in ContractsLibrary's `vesting/linear` usage guide.

2. **Staked vs. enterprise script addresses when indexing `linear_vesting` UTxOs:**
   - *Observed:* Preserving a winner's stake credential on a vesting output creates a base script address (`addr_test1z...`) rather than the bare enterprise script address (`addr_test1w...`). Read-only UTxO queries against only the enterprise address miss staked vesting streams unless indexed by payment script credential (`addr_vkh` / payment cred) or queried per member stake key.
   - *Fix applied:* `RotaVaultReader.fetchVestings` derives staked vesting addresses from live circle member addresses alongside the enterprise address.

3. **Browser CORS on Koios public `POST /api/v1/address_info` vs. Demeter:**
   - *Observed:* From a static browser origin (GitHub Pages), `preprod.koios.rest` allows `GET /tip` but omits CORS headers on `POST /api/v1/address_info`, causing Mesh's `KoiosProvider.fetchAddressUTxOs` to fail silently and return `[]`. By contrast, Demeter's Blockfrost-m1 endpoint (`*.blockfrost-m1.dmtr.host`) sets `Access-Control-Allow-Origin: *` for both `GET` and `POST`.
   - *Fix applied:* Defaulted the preprod browser app to Demeter Blockfrost-m1 (with runtime switcher + explicit diagnostic banner when the `Settings` UTxO cannot be reached).

4. **Vite 5 + `@meshsdk/core@2.0.1` production bundle (`@harmoniclabs/cbor`):**
   - *Observed:* `vite dev` worked cleanly, while `vite build` failed at runtime in Chrome with `Uncaught TypeError: Class extends value undefined` because Rollup's default `commonjsOptions.strictRequires: "auto"` initialized `CborString` before `@harmoniclabs/bytestring`.
   - *Fix applied:* Set `build.commonjsOptions = { transformMixedEsModules: true, strictRequires: true }` in `frontend/vite.config.ts`.

5. **Aiken `stdlib v4.0.0` + `contracts-library-aiken v0.2.0` module naming:**
   - Importing `Value` from `cardano/assets` (pre-v4 habits) and importing both `contracts_library/settings/types` and a local `types` module in the same file required explicit module aliasing (`as rotavault_types`) and updated stdlib v4 imports.

6. **Windows / WSL2 & Git SHA-256 CI notes:**
   - On Windows, running `aiken`, `just`, and `yaci-devkit` inside WSL2 Ubuntu 24.04 was significantly smoother than Git Bash.
   - For Git SHA-256 repositories on GitHub, `actions/checkout@v4` currently fails to check out SHA-256 commits; using native `git clone --depth 1` inside GitHub Actions worked reliably.
