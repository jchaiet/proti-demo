"use client";

import { Divider } from "mino-ui/core/Divider";
import {
  DocumentListBlock,
  type DocumentItem,
} from "mino-ui/blocks/DocumentListBlock";

import styles from "./styles.module.css";

/** Preserve the existing Mino list and divider without hydrating the profile. */
export function AuthorArticles({
  title,
  documents,
  emptyStateText,
}: {
  title: string;
  documents: DocumentItem[];
  emptyStateText: string;
}) {
  return (
    <>
      <div className={styles.dividerWrap} aria-hidden="true">
        <Divider className={styles.divider} />
      </div>
      <DocumentListBlock
        className={styles.articles}
        title={title}
        headingProps={{ level: 2, size: "2xl" }}
        documents={documents}
        defaultCardType="article"
        alignment="left"
        gridCols={3}
        totalResults={documents.length}
        emptyStateText={emptyStateText}
      />
    </>
  );
}
