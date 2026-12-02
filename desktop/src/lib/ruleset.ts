import { validateRuleset } from '@gpay-analyser/engine';
import rawRuleset from '@shared/categories.json';

/**
 * The taxonomy and rules are data, shared verbatim with the Android app and the
 * Python backend. Loading the same file is what keeps categorisation identical.
 */
export const ruleset = validateRuleset(rawRuleset);

export const categoryById = new Map(ruleset.categories.map((c) => [c.id, c]));

export function categoryName(id: string): string {
  return categoryById.get(id)?.name ?? id;
}

export function categoryColor(id: string): string {
  return categoryById.get(id)?.color ?? '#6B7280';
}

export function subcategories(id: string): string[] {
  return categoryById.get(id)?.subcategories ?? [];
}

/**
 * Turns free text from a category field into a stored category value.
 *
 * A built-in category matches by id or display name and keeps its id, so rules,
 * budgets and colours keep working. Anything else is kept verbatim as a
 * user-defined category; `categoryName` then simply shows it unchanged.
 */
export function resolveCategory(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const direct = categoryById.get(trimmed);
  if (direct) return direct.id;
  const named = ruleset.categories.find(
    (category) => category.name.toLowerCase() === trimmed.toLowerCase(),
  );
  return named ? named.id : trimmed;
}
