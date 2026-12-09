import crypto from 'node:crypto';

export interface GatewayCheckoutRequest {
  invoiceId: string;
  clientId: string;
  clientName: string;
  billingEmail: string;
  planName: string;
  gateway: 'RAZORPAY' | 'STRIPE';
  amount: number;
  currency: 'INR' | 'USD';
  mode: 'TEST' | 'LIVE';
  successUrl?: string;
  cancelUrl?: string;
}

export interface GatewayCheckoutResult {
  orderId: string;
  checkoutUrl: string;
  providerMode: 'LIVE_API' | 'SANDBOX_SIMULATED';
}

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim());
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function getPublicGatewayKeys() {
  return {
    razorpayPublishableId: process.env.RAZORPAY_KEY_ID?.trim() || '',
    stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY?.trim() || '',
  };
}

export async function createGatewayCheckoutSession(
  input: GatewayCheckoutRequest
): Promise<GatewayCheckoutResult> {
  if (input.gateway === 'RAZORPAY' && isRazorpayConfigured()) {
    const keyId = process.env.RAZORPAY_KEY_ID!.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
    const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(input.amount * 100),
          currency: input.currency,
          receipt: input.invoiceId,
          notes: {
            clientId: input.clientId,
            clientName: input.clientName,
            planName: input.planName,
          },
        }),
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data.id) {
          return {
            orderId: data.id,
            checkoutUrl: '',
            providerMode: 'LIVE_API',
          };
        }
      }
    } catch {
      // Fall back to test-mode reference below only when TEST mode is selected
      if (input.mode === 'LIVE') {
        throw new Error('Unable to create Razorpay live order. Verify Razorpay credentials.');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (input.gateway === 'STRIPE' && isStripeConfigured()) {
    const stripeSecret = process.env.STRIPE_SECRET_KEY!.trim();
    const params = new URLSearchParams();
    params.append('mode', 'payment');
    params.append('success_url', input.successUrl || 'https://sunmedx.local/super-admin/gateways?paid=1');
    params.append('cancel_url', input.cancelUrl || 'https://sunmedx.local/super-admin/gateways?canceled=1');
    if (input.billingEmail) params.append('customer_email', input.billingEmail);
    params.append('client_reference_id', input.invoiceId);
    params.append('line_items[0][quantity]', '1');
    params.append('line_items[0][price_data][currency]', input.currency.toLowerCase());
    params.append('line_items[0][price_data][unit_amount]', String(Math.round(input.amount * 100)));
    params.append('line_items[0][price_data][product_data][name]', `${input.planName} — ${input.clientName}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string; url?: string };
        if (data.id) {
          return {
            orderId: data.id,
            checkoutUrl: data.url || '',
            providerMode: 'LIVE_API',
          };
        }
      }
    } catch {
      if (input.mode === 'LIVE') {
        throw new Error('Unable to create Stripe checkout session. Verify Stripe credentials.');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (input.mode === 'LIVE') {
    throw new Error(
      `Configure ${input.gateway} server environment secrets before creating live checkout sessions.`
    );
  }

  const prefix = input.gateway === 'RAZORPAY' ? 'order_rzp_test_' : 'cs_test_';
  return {
    orderId: `${prefix}${crypto.randomUUID().slice(0, 10)}`,
    checkoutUrl: '',
    providerMode: 'SANDBOX_SIMULATED',
  };
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyStripeWebhookSignature(rawBody: Buffer, sigHeader: string): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret || !sigHeader) return false;
  const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return false;
  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
