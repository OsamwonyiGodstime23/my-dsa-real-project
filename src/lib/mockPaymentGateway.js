export async function charge({ decline = false } = {}) {
  return { success: !decline };
}

export async function refund({ amountCents }) {
  return { success: true, amountCents };
}

export const mockPaymentGateway = Object.freeze({ charge, refund });
