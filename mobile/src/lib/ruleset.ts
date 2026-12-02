import { validateRuleset } from '@gpay-analyser/engine';
import rawRuleset from '../../../shared/categories.json';

/** Same taxonomy file as the desktop app and the Python backend. */
export const ruleset = validateRuleset(rawRuleset);

export function categoryName(id: string): string {
  return ruleset.categories.find((c) => c.id === id)?.name ?? id;
}

export function categoryColor(id: string): string {
  return ruleset.categories.find((c) => c.id === id)?.color ?? '#6B7280';
}

export function subcategoriesOf(id: string): string[] {
  return ruleset.categories.find((c) => c.id === id)?.subcategories ?? [];
}
