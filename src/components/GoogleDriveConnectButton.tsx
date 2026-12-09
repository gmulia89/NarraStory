import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  connectGoogleDrive,
  hasDriveAccessToken,
  subscribeDriveTokenState,
} from '../firebase';

export function useDriveConnected(): boolean {
  const [connected, setConnected] = useState<boolean>(() => hasDriveAccessToken());

  useEffect(() => {
    return subscribeDriveTokenState(setConnected);
  }, []);

  return connected;
}

interface GoogleDriveConnectButtonProps {
  label?: string;
  compact?: boolean;
  onConnected?: () => void;
  onError?: (message: string) => void;
  className?: string;
}

export function GoogleDriveConnectButton({
  label = 'Hubungkan Google Drive',
  compact = false,
  onConnected,
  onError,
  className = '',
}: GoogleDriveConnectButtonProps) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await connectGoogleDrive();
      onConnected?.();
    } catch (err) {
      const message =
        err instanceof Error && err.message.includes('popup-closed')
          ? 'Jendela login Google ditutup sebelum selesai.'
          : err instanceof Error
            ? err.message
            : 'Gagal menghubungkan Google Drive. Pastikan popup tidak diblokir peramban.';
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleClick()}
      className={`inline-flex items-center justify-center gap-2.5 rounded-lg bg-white hover:bg-[#F7F8F9] active:bg-[#EDEFF2] disabled:opacity-65 text-[#1F1F1F] border border-[#747775]/40 font-medium shadow-sm transition-colors whitespace-nowrap ${
        compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'
      } ${className}`}
    >
      {busy ? (
        <Loader2 className="w-4 h-4 animate-spin text-[#4285F4] shrink-0" />
      ) : (
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          className="w-4 h-4 shrink-0"
          aria-hidden="true"
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
          <path fill="none" d="M0 0h48v48H0z" />
        </svg>
      )}
      <span>{busy ? 'Menghubungkan...' : label}</span>
    </button>
  );
}
