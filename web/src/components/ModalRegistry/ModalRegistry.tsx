import { BlockRenderer } from "@/components/BlockRenderer";
import { getModals } from "@/sanity/queries/modal";
import { normalizeModalId, selectReachableModals } from "./modal-selection";

import {
  ModalRegistryClient,
  type ModalRegistryEntry,
} from "./ModalRegistryClient";

export interface ModalRegistryProps {
  siteId: string;
  locale: string;
  visualEditing?: boolean;
  /** Undefined retains the full registry; an empty list means no known CTAs. */
  requestedModalIds?: readonly string[];
}

export async function ModalRegistry({
  siteId,
  locale,
  visualEditing = false,
  requestedModalIds,
}: ModalRegistryProps) {
  // Preview must keep the full registry for live editing and newly authored CTAs.
  const scope = visualEditing ? undefined : requestedModalIds;
  if (scope?.length === 0) return null;

  const modals = await getModals({
    siteId,
    locale,
    visualEditing,
  });

  if (!modals.length) {
    return null;
  }

  const entries = selectReachableModals(modals, scope)
    .map<ModalRegistryEntry | null>((modal) => {
      const id = normalizeModalId(modal._id);

      if (!id) {
        return null;
      }

      return {
        id,
        title: modal.modalTitle,
        description: modal.description,
        ariaLabel: modal.title,
        size: modal.size ?? "md",
        content: (
          <BlockRenderer
            blocks={modal.content ?? []}
            context={{
              siteId,
              locale,
              visualEditing,
            }}
          />
        ),
      };
    })
    .filter((entry): entry is ModalRegistryEntry => entry !== null);

  if (!entries.length) {
    return null;
  }

  // A changed route scope must not resurrect a previously open modal when
  // navigating back. Keep the same key when the available IDs are unchanged.
  const registryKey =
    scope === undefined
      ? undefined
      : JSON.stringify([siteId, locale, entries.map((entry) => entry.id)]);

  return <ModalRegistryClient key={registryKey} modals={entries} />;
}
