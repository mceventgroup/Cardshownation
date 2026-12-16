export function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function withShowCategories<T extends { categories: unknown }>(row: T): Omit<T, "categories"> & { categories: string[] } {
  return { ...row, categories: readStringArray(row.categories) };
}
