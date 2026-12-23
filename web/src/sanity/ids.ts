// Normalize only the draft prefix, not release IDs or other document identity.
export function cleanId(id?: string): string {
  return id?.replace(/^drafts\./, "") ?? "";
}
