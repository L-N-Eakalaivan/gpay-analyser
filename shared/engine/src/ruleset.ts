import { CategoryRuleset } from './types.js';

const REQUIRED_CATEGORY_FIELDS = ['id', 'name', 'group', 'color'] as const;

/**
 * Validate a ruleset loaded from `shared/categories.json`.
 *
 * Keeping the taxonomy in data (not code) is what lets the desktop app, the
 * Android app and the Python backend categorise transactions identically: all
 * three interpret the same file.
 */
export function validateRuleset(input: unknown): CategoryRuleset {
  if (!input || typeof input !== 'object') {
    throw new Error('Category ruleset is not an object.');
  }
  const data = input as Record<string, unknown>;
  const categories = data.categories;
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new Error('Category ruleset has no categories.');
  }
  for (const category of categories as Array<Record<string, unknown>>) {
    for (const field of REQUIRED_CATEGORY_FIELDS) {
      if (typeof category[field] !== 'string') {
        throw new Error(`Category is missing "${field}".`);
      }
    }
    if (!Array.isArray(category.subcategories)) {
      throw new Error(`Category ${String(category.id)} has no subcategories.`);
    }
  }
  if (!Array.isArray(data.rules)) throw new Error('Category ruleset has no rules.');
  if (typeof data.defaultCategory !== 'string') throw new Error('Category ruleset has no default category.');
  if (!(data.defaultCategory as string)) throw new Error('Default category is empty.');

  return {
    version: Number(data.version ?? 1),
    defaultCategory: data.defaultCategory as string,
    categories: categories as CategoryRuleset['categories'],
    noiseTokens: (data.noiseTokens as string[]) ?? [],
    merchantAliases: (data.merchantAliases as Record<string, string>) ?? {},
    rules: (data.rules as CategoryRuleset['rules']) ?? [],
    incomeRules: (data.incomeRules as CategoryRuleset['incomeRules']) ?? [],
    transferRules: (data.transferRules as CategoryRuleset['transferRules']) ?? [],
  };
}

export function categoryName(ruleset: CategoryRuleset, id: string): string {
  return ruleset.categories.find((c) => c.id === id)?.name ?? id;
}

export function categoryColor(ruleset: CategoryRuleset, id: string): string {
  return ruleset.categories.find((c) => c.id === id)?.color ?? '#6B7280';
}

/** Subcategories of a category, for the correction picker. */
export function subcategoriesOf(ruleset: CategoryRuleset, id: string): string[] {
  return ruleset.categories.find((c) => c.id === id)?.subcategories ?? [];
}
