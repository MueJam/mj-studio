import { useEffect, useState } from "react";
import { ModalShell } from "./modal-shell";

export interface CreditsModalProps {
  readonly onNavigateBilling?: () => void;
  readonly onClose: () => void;
}

interface WalletState {
  readonly availableCredits: number;
  readonly reservedCredits: number;
  readonly planTier: string;
}

interface PaymentEntry {
  readonly id: string;
  readonly status: string;
  readonly amountLabel: string;
}

function parseWallet(payload: unknown): WalletState | null {
  if (typeof payload !== "object" || payload === null) return null;
  const availableCredits =
    "availableCredits" in payload && typeof payload.availableCredits === "number"
      ? payload.availableCredits
      : 0;
  const reservedCredits =
    "reservedCredits" in payload && typeof payload.reservedCredits === "number"
      ? payload.reservedCredits
      : 0;
  const planTier =
    "planTier" in payload && typeof payload.planTier === "string" ? payload.planTier : "free";
  return { availableCredits, reservedCredits, planTier };
}

function parsePaymentEntry(entry: unknown): PaymentEntry | null {
  if (typeof entry !== "object" || entry === null) return null;
  const row = entry as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  if (id.length === 0) return null;
  const status = typeof row.status === "string" ? row.status : "pending";
  const amountCents = typeof row.amountCents === "number" ? row.amountCents : 0;
  return { id, status, amountLabel: `${(amountCents / 100).toFixed(2)}` };
}

function parsePayments(payload: unknown): readonly PaymentEntry[] {
  if (typeof payload !== "object" || payload === null) return [];
  const raw = (payload as Record<string, unknown>).payments;
  if (!Array.isArray(raw)) return [];
  return raw.map(parsePaymentEntry).filter((item): item is PaymentEntry => item !== null);
}

export default function CreditsModal(p: CreditsModalProps) {
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [payments, setPayments] = useState<readonly PaymentEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/user/shared-wallet", { credentials: "same-origin" }).then((r) =>
        r.ok ? r.json() : null,
      ),
      fetch("/api/user/payments", { credentials: "same-origin" }).then((r) =>
        r.ok ? r.json() : null,
      ),
    ])
      .then(([walletPayload, paymentsPayload]) => {
        if (!active) return;
        setWallet(parseWallet(walletPayload));
        setPayments(parsePayments(paymentsPayload));
      })
      .catch(() => {
        if (active) setError("Could not load wallet summary right now.");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <ModalShell
      title="Credits & Usage Limits"
      description="Live balance from your shared workspace wallet."
      testId="credits-modal"
      onClose={p.onClose}
    >
      <div className="studio-panel-card">
        <div className="studio-panel-metrics">
          <div className="studio-panel-metric">
            <span>Available</span>
            <strong>{wallet?.availableCredits ?? 0}</strong>
          </div>
          <div className="studio-panel-metric">
            <span>Reserved</span>
            <strong>{wallet?.reservedCredits ?? 0}</strong>
          </div>
          <div className="studio-panel-metric">
            <span>Plan</span>
            <strong>{wallet?.planTier ?? "free"}</strong>
          </div>
        </div>
        {error !== null ? <p className="studio-panel-note">{error}</p> : null}
        {payments.length > 0 ? (
          <ul className="studio-panel-list">
            {payments.slice(0, 5).map((item) => (
              <li key={item.id} className="studio-panel-list__item">
                <span>{item.amountLabel}</span>
                <span className="studio-panel-badge">{item.status}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="studio-panel-note">No recent payments recorded.</p>
        )}
        {p.onNavigateBilling !== undefined ? (
          <div className="studio-panel-row">
            <button
              type="button"
              className="studio-panel-btn studio-panel-btn--primary"
              onClick={p.onNavigateBilling}
            >
              Manage Billing
            </button>
          </div>
        ) : null}
      </div>
    </ModalShell>
  );
}
