import "server-only";

export interface FormSubmissionScope {
  formKey: string;
  blockKey: string;
  siteId: string;
  locale: string;
}

type Guard =
  | { status: "acquired"; release: () => void }
  | { status: "duplicate" | "busy" };

/** Process-local overlap protection only; not a distributed rate limit or
 * a completed-submission cache. No answers, IPs or secrets are retained. */
export function createFormSubmissionGuard(capacity = 256) {
  const active = new Set<string | symbol>();
  return (scope: FormSubmissionScope, id?: string): Guard => {
    // Legacy requests count toward capacity without claiming a deduplication key.
    const key =
      id === undefined
        ? Symbol()
        : JSON.stringify([
            scope.siteId,
            scope.locale,
            scope.formKey,
            scope.blockKey,
            id,
          ]);
    if (active.has(key)) return { status: "duplicate" };
    if (active.size >= capacity) return { status: "busy" };
    active.add(key);
    let released = false;
    return {
      status: "acquired",
      release() {
        if (released) return;
        released = true;
        active.delete(key);
      },
    };
  };
}

export const acquireFormSubmission = createFormSubmissionGuard();
