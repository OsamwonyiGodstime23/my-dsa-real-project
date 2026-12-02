export async function charge({ decline = false } = {}) {
  return { success: !decline };
}

export const mockPaymentGateway = Object.freeze({ charge });
