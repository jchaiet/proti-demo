import "server-only";

type Guard =
  | { status: "acquired"; release: () => void }
  | { status: "duplicate" | "busy" };

/** Bounds overlapping POST work per process, not per visitor or deployment. */
export function createPollVoteGuard(capacity = 256) {
  const active = new Set<string | symbol>();
  return (receipt?: string): Guard => {
    const key = receipt ?? Symbol();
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

export const acquirePollVote = createPollVoteGuard();
