export type RecipeIngredient = { productId: string; name: string; unit: string; quantity: number; unitCost: number };

export const recipeQuantity = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 1_000_000;

export function estimateRecipe(yieldQty: number, ingredients: RecipeIngredient[], runs: number,
  stock: ReadonlyMap<string, { unit: string; available: number }>) {
  if (!recipeQuantity(yieldQty) || !recipeQuantity(runs)) throw new Error("Enter a positive whole batch count and yield.");
  const lines = ingredients.map(item => {
    const required = item.quantity * runs;
    const cost = required * item.unitCost;
    const product = stock.get(item.productId);
    const available = product?.unit === item.unit ? product.available : 0;
    if (!recipeQuantity(item.quantity) || !Number.isSafeInteger(cost) || cost < 0) {
      throw new Error("The ingredient quantity or cost is outside the supported range.");
    }
    return { ...item, required, available, shortage: Math.max(0, required - available), cost };
  });
  const total = lines.reduce((sum, line) => sum + line.cost, 0);
  if (!Number.isSafeInteger(total)) throw new Error("The estimated cost is outside the supported range.");
  return { yield: yieldQty * runs, total, lines };
}
