import type { Lang } from "./i18n";

export type FriendlyError = {
  message: string;
  raw?: string;
  shouldRefresh?: boolean;
};

function extractRaw(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function formatTxError(label: string, err: unknown, lang: Lang): FriendlyError {
  const raw = extractRaw(err);
  const low = raw.toLowerCase();
  const es = lang === "es";

  if (
    low.includes("declined") ||
    low.includes("user reject") ||
    low.includes("canceled") ||
    low.includes("cancelled") ||
    low.includes("refused")
  ) {
    return {
      message: es
        ? `${label}: transacción cancelada desde tu wallet.`
        : `${label}: transaction cancelled in your wallet.`,
    };
  }
  if (low.includes("collateral")) {
    return {
      message: es
        ? `${label}: tu wallet no tiene un UTxO de collateral configurado. Activá collateral (5 ₳) en los ajustes de tu wallet y reintentá.`
        : `${label}: your wallet has no collateral UTxO set. Enable collateral (5 ₳) in wallet settings and try again.`,
      raw,
    };
  }
  if (
    low.includes("inputsexhausted") ||
    low.includes("insufficient") ||
    low.includes("not enough ada") ||
    low.includes("utxo balance")
  ) {
    return {
      message: es
        ? `${label}: saldo insuficiente para cubrir este monto más el mínimo de ADA y la comisión de red.`
        : `${label}: insufficient balance to cover this amount plus Cardano min-ADA and network fees.`,
      raw,
    };
  }
  if (low.includes("badinputsutxo") || low.includes("already spent") || low.includes("missing input")) {
    return {
      message: es
        ? `${label}: otro participante acaba de actualizar este círculo. Actualizando el estado más reciente…`
        : `${label}: another participant just updated this circle. Refreshing latest on-chain state…`,
      raw,
      shouldRefresh: true,
    };
  }
  if (low.includes("outsidevalidityinterval") || low.includes("validity") || low.includes("expired")) {
    return {
      message: es
        ? `${label}: la ventana de tiempo cambió mientras se armaba la transacción. Actualizá y revisá el estado del círculo.`
        : `${label}: the time window changed while building the transaction. Refresh and check the circle status.`,
      raw,
      shouldRefresh: true,
    };
  }
  if (low.includes("401") || low.includes("403") || low.includes("unauthorized") || low.includes("forbidden")) {
    return {
      message: es
        ? "El proveedor rechazó la API key. Actualizala desde el indicador de red en la esquina superior."
        : "Provider rejected the API key. Update it from the network chip in the top bar.",
      raw,
    };
  }
  if (low.includes("429") || low.includes("rate limit")) {
    return {
      message: es
        ? "El proveedor alcanzó su límite de consultas. Esperá unos segundos y reintentá."
        : "Provider rate limit reached. Wait a few seconds and try again.",
      raw,
    };
  }
  if (low.includes("network error") || low.includes("failed to fetch") || low.includes("timeout")) {
    return {
      message: es
        ? "No se pudo conectar con el proveedor de Cardano. Verificá tu conexión o el endpoint configurado."
        : "Could not reach the Cardano provider. Check your internet connection or endpoint settings.",
      raw,
    };
  }
  return {
    message: es
      ? `${label} no pudo completarse.`
      : `${label} could not be completed.`,
    raw,
  };
}
