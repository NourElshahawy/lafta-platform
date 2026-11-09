// Calls to outside services. Each takes the fetch to use, so tests can stand
// in for the service. Errors come back as short codes, never as the service's
// full answer (which may echo secrets).
export type Http = typeof fetch;

const GRAPH = "https://graph.facebook.com/v21.0";
const PAYMOB = "https://accept.paymob.com/api";

export class ProviderError extends Error {
  constructor(public readonly code: string) { super(code); }
}

async function call(http: Http, url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await http(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProviderError("unreachable");
  }
  const body = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw new ProviderError("bad_credentials");
  if (!res.ok) {
    const code = (body as { error?: { code?: number } } | null)?.error?.code;
    throw new ProviderError(code ? `rejected_${code}` : `http_${res.status}`);
  }
  return body;
}

/** Checks a WhatsApp Business phone number id and token; returns the number as WhatsApp shows it. */
export async function whatsappCheck(http: Http, phoneNumberId: string, token: string): Promise<string> {
  const b = (await call(http, `${GRAPH}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`, {
    headers: { authorization: `Bearer ${token}` },
  })) as { display_phone_number?: string };
  return String(b?.display_phone_number ?? "");
}

/**
 * Sends an approved WhatsApp template. Messages a business starts must use a
 * template approved by Meta; free text works only inside a customer's 24-hour window.
 */
export async function whatsappSendTemplate(
  http: Http, a: { phoneNumberId: string; token: string; to: string; template: string; language: string; params: string[] },
): Promise<string> {
  const b = (await call(http, `${GRAPH}/${encodeURIComponent(a.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${a.token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: a.to.replace(/^\+/, ""),
      type: "template",
      template: {
        name: a.template,
        language: { code: a.language },
        components: a.params.length ? [{ type: "body", parameters: a.params.map((t) => ({ type: "text", text: t.slice(0, 200) })) }] : [],
      },
    }),
  })) as { messages?: { id?: string }[] };
  return String(b?.messages?.[0]?.id ?? "");
}

/** Checks a Paymob API key by asking for an auth token. */
export async function paymobCheck(http: Http, apiKey: string): Promise<void> {
  const b = (await call(http, `${PAYMOB}/auth/tokens`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: apiKey }),
  })) as { token?: string };
  if (!b?.token) throw new ProviderError("bad_credentials");
}
