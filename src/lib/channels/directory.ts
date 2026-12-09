export type MerchantCategory =
  | "groceries"
  | "pharmacy"
  | "restaurants"
  | "fashion"
  | "agro"
  | "salons"
  | "other";

export const MERCHANT_CATEGORIES: Record<MerchantCategory, string> = {
  groceries: "Groceries",
  pharmacy: "Pharmacy",
  restaurants: "Restaurants",
  fashion: "Fashion",
  agro: "Agriculture",
  salons: "Salons",
  other: "Other",
};

export function isMerchantCategory(value: unknown): value is MerchantCategory {
  return typeof value === "string" && Object.hasOwn(MERCHANT_CATEGORIES, value);
}

type SearchParams = Record<string, string | string[] | undefined>;
const invisibleCharacters = new RegExp("[\\p{Cc}\\p{Cf}]", "gu");
const townCharacters = new RegExp("^[\\p{L}\\p{M}\\p{N} .,'’()-]+$", "u");
const letter = new RegExp("\\p{L}", "u");

export function directoryFilters(params: SearchParams) {
  const text = (value: SearchParams[string], max: number) =>
    typeof value === "string" ? value.replace(invisibleCharacters, "").trim().slice(0, max) : "";
  const page = typeof params.page === "string" && /^\d{1,4}$/.test(params.page) ? Number(params.page) : 1;
  return {
    q: text(params.q, 80),
    town: text(params.town, 60),
    category: isMerchantCategory(params.category) ? params.category : undefined,
    page: Math.min(1000, Math.max(1, page)),
  };
}

export function directoryTown(value: unknown) {
  if (typeof value !== "string") return null;
  const town = value.trim().replace(/ +/g, " ").normalize("NFC");
  return town.length <= 60 && townCharacters.test(town) && letter.test(town) ? town : null;
}

export type DirectoryMerchant = {
  id: string;
  name: string;
  slug: string;
  category: MerchantCategory;
  town: string;
  active: boolean;
};

export function searchMerchants(
  merchants: DirectoryMerchant[],
  query: { q?: string; category?: MerchantCategory; town?: string }
) {
  const q = (query.q ?? "").trim().toLowerCase();
  return merchants.filter((merchant) => {
    if (!merchant.active) return false;
    if (query.category && merchant.category !== query.category) return false;
    if (query.town && merchant.town.toLowerCase() !== query.town.toLowerCase()) return false;
    if (!q) return true;
    return (
      merchant.name.toLowerCase().includes(q) ||
      merchant.town.toLowerCase().includes(q) ||
      merchant.category.includes(q)
    );
  });
}

export function merchantHref(merchant: Pick<DirectoryMerchant, "slug">) {
  return `/shop/${merchant.slug}`;
}
