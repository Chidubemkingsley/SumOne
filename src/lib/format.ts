export function pct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${(value * 100).toFixed(digits)}%`;
}

export function pp(
  value: number | null | undefined,
  digits = 2,
  signed = true,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  const n = value * 100;
  const sign = signed && n > 0 ? "+" : "";
  return `${sign}${n.toFixed(digits)} pp`;
}

export function usdc(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function tokenAmount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

export function compactAddress(
  address: string | null | undefined,
  start = 4,
  end = 4,
): string {
  if (!address) return "—";
  if (address.length <= start + end + 1) return address;
  return `${address.slice(0, start)}…${address.slice(-end)}`;
}

export function clockTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function dateTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString("en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function relativeTime(epochMs: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - epochMs) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "—";
  }
  if (seconds <= 0) return "closed";
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days}d ${String(hours).padStart(2, "0")}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m ${String(Math.floor(seconds % 60)).padStart(2, "0")}s`;
}

export function solscanTx(signature: string, cluster = "devnet"): string {
  return `https://solscan.io/tx/${signature}?cluster=${cluster}`;
}

export function solscanAccount(address: string, cluster = "devnet"): string {
  return `https://solscan.io/account/${address}?cluster=${cluster}`;
}

export function statusLabel(status: string): string {
  switch (status) {
    case "incoherent":
      return "Incoherent";
    case "warning":
      return "Watch band";
    case "coherent":
      return "Coherent";
    case "resolved":
      return "Resolved";
    case "expired":
      return "Expired";
    case "insufficient":
      return "Insufficient data";
    default:
      return "Unknown";
  }
}

export function formatUsdLike(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
