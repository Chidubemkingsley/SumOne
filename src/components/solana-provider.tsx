"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  WalletReadyState,
  type WalletError,
  type WalletName,
} from "@solana/wallet-adapter-base";
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { AlertTriangle, ExternalLink, Loader2, LogOut, Wallet, X } from "lucide-react";
import { compactAddress } from "@/lib/format";

const FALLBACK_DEVNET_RPC = "https://api.devnet.solana.com";

interface WalletPickerContextValue {
  adapterError: string | null;
  clearAdapterError: () => void;
  pickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
}

const WalletPickerContext = createContext<WalletPickerContextValue>({
  adapterError: null,
  clearAdapterError: () => {},
  pickerOpen: false,
  openPicker: () => {},
  closePicker: () => {},
});

export function useWalletAdapterError() {
  const { adapterError, clearAdapterError } = useContext(WalletPickerContext);
  return { adapterError, clearAdapterError };
}

export function useWalletPicker() {
  const { pickerOpen, openPicker, closePicker } =
    useContext(WalletPickerContext);
  return { pickerOpen, openPicker, closePicker };
}

function safeRpcEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : FALLBACK_DEVNET_RPC;
}

function WalletPickerModal({
  open,
  onClose,
  adapterError,
  clearAdapterError,
}: {
  open: boolean;
  onClose: () => void;
  adapterError: string | null;
  clearAdapterError: () => void;
}) {
  const {
    wallets,
    wallet: activeWallet,
    publicKey,
    connected,
    connecting,
    select,
    connect,
    disconnect,
  } = useWallet();
  const [pendingWallet, setPendingWallet] = useState<WalletName | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Trigger connect() after WalletProvider registers the newly selected adapter.
  useEffect(() => {
    if (!pendingWallet || !activeWallet) return;
    if (activeWallet.adapter.name !== pendingWallet) return;
    if (connected) {
      setPendingWallet(null);
      onClose();
      return;
    }
    if (adapterError) {
      setPendingWallet(null);
      return;
    }
    if (connecting || inFlightRef.current) return;

    inFlightRef.current = true;
    void connect()
      .then(() => {
        onClose();
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error && error.message
            ? error.message
            : "Could not connect to the selected wallet.";
        setLocalError(message);
      })
      .finally(() => {
        inFlightRef.current = false;
        setPendingWallet(null);
      });
  }, [
    activeWallet,
    adapterError,
    connect,
    connected,
    connecting,
    onClose,
    pendingWallet,
  ]);

  useEffect(() => {
    if (!open) {
      inFlightRef.current = false;
      setPendingWallet(null);
      setLocalError(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const detectedWallets = wallets.filter(
    (item) =>
      item.readyState === WalletReadyState.Installed ||
      item.readyState === WalletReadyState.Loadable,
  );
  const otherWallets = wallets.filter(
    (item) =>
      item.readyState !== WalletReadyState.Installed &&
      item.readyState !== WalletReadyState.Loadable,
  );
  const displayedError = localError || adapterError;
  const activeAddress = publicKey?.toBase58() ?? null;

  function handleSelect(name: WalletName, readyState: WalletReadyState, url: string) {
    setLocalError(null);
    clearAdapterError();

    if (
      readyState !== WalletReadyState.Installed &&
      readyState !== WalletReadyState.Loadable
    ) {
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      setLocalError(
        `${name} is not detected in this browser. Install or unlock it, then refresh.`,
      );
      return;
    }

    if (connected && activeWallet?.adapter.name === name) {
      onClose();
      return;
    }

    setPendingWallet(name);
    select(name);
  }

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#030608]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sumone-wallet-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-line2 bg-[#080d10] shadow-[0_28px_80px_rgba(0,0,0,0.75)]">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2
              id="sumone-wallet-modal-title"
              className="text-[16px] font-semibold tracking-[-0.02em] text-fg"
            >
              Connect a Solana wallet
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Select Phantom, Solflare, or another Wallet Standard extension on
              Solana devnet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-panel2 text-muted transition hover:border-line2 hover:text-fg"
            aria-label="Close wallet dialog"
          >
            <X size={14} />
          </button>
        </div>

        <div className="space-y-3 p-5">
          {connected && activeAddress && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent/[0.05] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-fg">
                  Connected: {activeWallet?.adapter.name ?? "Wallet"}
                </p>
                <p className="font-mono text-[10px] text-accent">
                  {compactAddress(activeAddress, 6, 6)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void disconnect()}
                className="btn btn-sm"
              >
                <LogOut size={11} />
                Disconnect
              </button>
            </div>
          )}

          {displayedError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose/30 bg-rose/[0.06] px-3 py-2.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-rose" />
              <p className="text-[11px] leading-relaxed text-rose/95">
                {displayedError}
              </p>
            </div>
          )}

          {detectedWallets.length > 0 ? (
            <div className="space-y-2">
              {detectedWallets.map((item) => {
                const isSelected = activeWallet?.adapter.name === item.adapter.name;
                const isBusy =
                  (connecting || pendingWallet === item.adapter.name) &&
                  isSelected;
                return (
                  <button
                    key={item.adapter.name}
                    type="button"
                    disabled={connecting}
                    onClick={() =>
                      handleSelect(
                        item.adapter.name,
                        item.readyState,
                        item.adapter.url,
                      )
                    }
                    className="flex h-12 w-full items-center justify-between gap-3 rounded-xl border border-line2 bg-[#0f171b] px-3.5 text-left transition hover:border-accent/45 hover:bg-[#131e23] disabled:opacity-60"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      {item.adapter.icon ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.adapter.icon}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded-md"
                        />
                      ) : (
                        <Wallet size={18} className="shrink-0 text-muted" />
                      )}
                      <span className="truncate text-[13px] font-medium text-fg">
                        {item.adapter.name}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent">
                      {isBusy ? (
                        <>
                          <Loader2 size={11} className="spin" />
                          connecting
                        </>
                      ) : connected && isSelected ? (
                        "connected"
                      ) : (
                        "detected"
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-line bg-panel2/60 p-4">
              <p className="text-[12px] font-medium text-fg">
                No Solana wallet extension detected
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Install or unlock Phantom or Solflare in this browser profile (and
                make sure you are not in a restricted incognito window), or use the
                built-in devnet Burner wallet.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href="https://phantom.app/"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm flex-1"
                >
                  Phantom <ExternalLink size={11} />
                </a>
                <a
                  href="https://solflare.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm flex-1"
                >
                  Solflare <ExternalLink size={11} />
                </a>
              </div>
            </div>
          )}

          {otherWallets.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
                More wallets
              </p>
              {otherWallets.map((item) => (
                <button
                  key={item.adapter.name}
                  type="button"
                  onClick={() =>
                    handleSelect(
                      item.adapter.name,
                      item.readyState,
                      item.adapter.url,
                    )
                  }
                  className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-line bg-panel2/40 px-3 text-left text-[12px] text-muted transition hover:border-line2 hover:text-fg"
                >
                  <span>{item.adapter.name}</span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
                    not detected
                  </span>
                </button>
              ))}
            </div>
          )}

          <p className="border-t border-line pt-3 text-[10px] leading-relaxed text-faint">
            Having multiple Ethereum/Solana extensions enabled can throw
            page-load warnings from MetaMask/evmAsk; if a wallet popup is blocked,
            click the extension icon in your browser toolbar or switch to the
            Burner tab.
          </p>
        </div>
      </div>
    </div>
  );
}

function WalletPickerHost({
  children,
  adapterError,
  clearAdapterError,
}: {
  children: ReactNode;
  adapterError: string | null;
  clearAdapterError: () => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const openPicker = useCallback(() => {
    clearAdapterError();
    setPickerOpen(true);
  }, [clearAdapterError]);

  const closePicker = useCallback(() => setPickerOpen(false), []);

  const value = useMemo(
    () => ({
      adapterError,
      clearAdapterError,
      pickerOpen,
      openPicker,
      closePicker,
    }),
    [adapterError, clearAdapterError, closePicker, openPicker, pickerOpen],
  );

  return (
    <WalletPickerContext.Provider value={value}>
      {children}
      <WalletPickerModal
        open={pickerOpen}
        onClose={closePicker}
        adapterError={adapterError}
        clearAdapterError={clearAdapterError}
      />
    </WalletPickerContext.Provider>
  );
}

/**
 * Wallet Standard discovery is built into WalletProvider, so an empty list is
 * enough to find Phantom, Solflare, Backpack, and other installed wallets.
 * `autoConnect` stays false: a judge should never get an unexpected popup on
 * page load, and the burner mode must remain the zero-friction default.
 */
export function SolanaProvider({
  endpoint,
  children,
}: {
  endpoint: string;
  children: ReactNode;
}) {
  const wallets = useMemo(() => [], []);
  const resolvedEndpoint = useMemo(() => safeRpcEndpoint(endpoint), [endpoint]);
  const [adapterError, setAdapterError] = useState<string | null>(null);

  const onError = useCallback((error: WalletError) => {
    const message =
      error.message?.trim() || error.name || "Wallet connection failed.";
    setAdapterError(message);
  }, []);

  const clearAdapterError = useCallback(() => setAdapterError(null), []);

  return (
    <ConnectionProvider
      endpoint={resolvedEndpoint}
      config={{ commitment: "confirmed" }}
    >
      <WalletProvider wallets={wallets} autoConnect={false} onError={onError}>
        <WalletModalProvider>
          <WalletPickerHost
            adapterError={adapterError}
            clearAdapterError={clearAdapterError}
          >
            {children}
          </WalletPickerHost>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
