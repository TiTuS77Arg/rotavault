import type { Copy } from "../lib/i18n";
import type { CardanoNet } from "../provider";

export function Footer({
  network,
  feePctLabel,
  onOpenContracts,
  copy,
}: {
  network: CardanoNet;
  feePctLabel: string | null;
  onOpenContracts: () => void;
  copy: Copy["footer"];
}) {
  return (
    <footer className="site-footer">
      <div className="footer-links">
        <button type="button" className="footer-link-btn" onClick={onOpenContracts}>
          {copy.verifiedContracts}
          {feePctLabel ? ` (${copy.feeTag(feePctLabel)})` : ""}
        </button>
        {network !== "mainnet" && (
          <a
            href="https://docs.cardano.org/cardano-testnets/tools/faucet"
            target="_blank"
            rel="noreferrer"
          >
            {copy.faucet} ↗
          </a>
        )}
        <a
          href="https://github.com/TiTuS77Arg/rotavault"
          target="_blank"
          rel="noreferrer"
        >
          {copy.github} ↗
        </a>
      </div>
      <div className="footer-meta">{copy.powered}</div>
    </footer>
  );
}
