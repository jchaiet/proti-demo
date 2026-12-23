"use client";

import { RichTextBlock } from "mino-ui/blocks/RichTextBlock";

import styles from "./styles.module.css";

/** Retain the legacy string/Markdown rendering path until Mino is audited. */
export function AuthorLegacyBio({ content }: { content: string }) {
  return (
    <RichTextBlock
      className={styles.bio}
      content={content}
      alignment="left"
      maxWidth="full"
    />
  );
}
