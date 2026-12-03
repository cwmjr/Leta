/** The API returns at most this many rows per request (max_rows in supabase/config.jsonc). */
const PAGE_SIZE = 1000;

/**
 * Reads every row of a query that can have more than 1,000. `page` runs the query with
 * `.range(from, to)` added; give it a stable order, or rows can repeat or go missing.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Couldn't load rows: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}
