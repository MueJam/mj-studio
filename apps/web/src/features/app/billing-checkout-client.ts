export async function requestCheckout(
  productKey: string,
  method: "card" | "wallet",
  walletPhone: string,
): Promise<string | null> {
  const body =
    method === "wallet"
      ? { productKey, paymentMethod: "wallet", walletPhone: walletPhone.trim() }
      : { productKey, paymentMethod: "card" };
  const res = await fetch("/api/payments/paymob", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  if (res.status === 303) return res.headers.get("location");
  return null;
}

export function checkoutFailureMessage(): string {
  return "Checkout could not be started. Sign in and try again.";
}
