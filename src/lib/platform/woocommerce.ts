import { createHash } from "node:crypto";

const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9:_-]{1,128}$/.test(value);
const externalId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function wooConnection(raw: string | undefined, shopId: string) {
  if (!raw) return null;
  const config = JSON.parse(raw) as Record<string, unknown>;
  if (config.shopId !== shopId) return null;
  const { url, key, secret, products } = config;
  if (typeof url !== "string" || typeof key !== "string" || typeof secret !== "string" ||
      !/^ck_[a-f0-9]{40}$/.test(key) || !/^cs_[a-f0-9]{40}$/.test(secret) ||
      !products || typeof products !== "object" || Array.isArray(products)) {
    throw new Error("Invalid WooCommerce connection settings.");
  }
  const base = new URL(url);
  const local = base.protocol === "http:" && base.hostname === "127.0.0.1" &&
    process.env.KAN_WOO_LOCAL_TEST === "1" && !process.env.VERCEL;
  if ((!local && base.protocol !== "https:") || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid WooCommerce store URL.");
  }
  base.pathname = base.pathname.replace(/\/+$/, "") + "/";
  const mappings = Object.entries(products);
  if (mappings.length === 0 || mappings.length > 100 ||
      !mappings.every(([id, remote]) => validId(id) && externalId(remote)) ||
      new Set(mappings.map(([, remote]) => remote)).size !== mappings.length) {
    throw new Error("Invalid WooCommerce product mapping.");
  }
  return {
    base, key, secret, productIds: new Map(mappings as [string, number][]),
    storeKey: createHash("sha256").update(base.href).digest("hex"),
  };
}

type WooConnection = NonNullable<ReturnType<typeof wooConnection>>;

export async function wooRequest(connection: WooConnection, path: string, body?: object) {
  const response = await fetch(new URL("wp-json/wc/v3/" + path, connection.base), {
    method: body ? "PUT" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(connection.key + ":" + connection.secret).toString("base64"),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  }).catch(() => { throw new Error("WooCommerce could not be reached. Retry sync."); });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`WooCommerce returned HTTP ${response.status}. Check the connection and retry.`);
  }
  return { data: await response.json(), pages: response.headers.get("x-wp-totalpages") };
}

export function wooOrder(input: unknown) {
  const row = (input ?? {}) as Record<string, unknown>;
  const whole = typeof row.total === "string" && /^\d{1,10}(?:\.0+)?$/.test(row.total) ? Number(row.total) : NaN;
  const utc = (value: unknown) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(value)
    ? new Date(value + "Z") : new Date(NaN);
  const orderedAt = utc(row.date_created_gmt);
  const modifiedAt = utc(row.date_modified_gmt);
  if (row.currency !== "UGX" || !Number.isInteger(whole) || whole > 2147483647 ||
      !externalId(row.id) || typeof row.number !== "string" || !row.number || row.number.length > 80 ||
      typeof row.status !== "string" || !/^[a-z0-9-]{1,40}$/.test(row.status) ||
      !Number.isFinite(orderedAt.getTime()) || !Number.isFinite(modifiedAt.getTime()) ||
      !Array.isArray(row.line_items) || row.line_items.length > 200) return null;
  const lines = row.line_items.map((value: unknown) => {
    const line = (value ?? {}) as Record<string, unknown>;
    return typeof line.name === "string" && externalId(line.quantity)
      ? { name: line.name.slice(0, 180), quantity: line.quantity } : null;
  });
  if (lines.some(line => line === null)) return null;
  return {
    external_id: String(row.id), order_number: row.number, status: row.status, total: whole,
    ordered_at: orderedAt, modified_at: modifiedAt, lines: lines.filter(line => line !== null),
  };
}
