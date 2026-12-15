"use client";

import {
  FaBluesky,
  FaFacebookF,
  FaGithub,
  FaGlobe,
  FaInstagram,
  FaLinkedinIn,
  FaTwitter,
  FaXTwitter,
  FaYoutube,
} from "react-icons/fa6";

import { Button } from "mino-ui/core/Button";
import { ButtonGroup } from "mino-ui/core/ButtonGroup";
import type { ContentBlockProps } from "mino-ui/blocks/ContentBlock";

import styles from "./styles.module.css";

type SocialNetwork =
  | "bluesky"
  | "facebook"
  | "github"
  | "instagram"
  | "linkedin"
  | "twitter"
  | "x"
  | "youtube"
  | "website";

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function getSocialNetwork(url: string): SocialNetwork {
  const hostname = getHostname(url);

  if (hostname === "bsky.app" || hostname.endsWith(".bsky.app")) {
    return "bluesky";
  }

  if (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com")) {
    return "linkedin";
  }

  if (hostname === "github.com" || hostname.endsWith(".github.com")) {
    return "github";
  }

  if (hostname === "x.com" || hostname.endsWith(".x.com")) {
    return "x";
  }

  if (hostname === "twitter.com" || hostname.endsWith(".twitter.com")) {
    return "twitter";
  }

  if (hostname === "instagram.com" || hostname.endsWith(".instagram.com")) {
    return "instagram";
  }

  if (hostname === "facebook.com" || hostname.endsWith(".facebook.com")) {
    return "facebook";
  }

  if (hostname === "youtube.com" || hostname.endsWith(".youtube.com")) {
    return "youtube";
  }

  return "website";
}

function getSocialLabel(url: string, websiteLabel: string): string {
  const network = getSocialNetwork(url);

  switch (network) {
    case "bluesky":
      return "Bluesky";

    case "facebook":
      return "Facebook";

    case "github":
      return "GitHub";

    case "instagram":
      return "Instagram";

    case "linkedin":
      return "LinkedIn";

    case "twitter":
      return "Twitter";

    case "x":
      return "X";

    case "youtube":
      return "YouTube";

    default: {
      const hostname = getHostname(url);

      return hostname || websiteLabel;
    }
  }
}

function getSocialIcon(url: string) {
  const iconProps = {
    size: 18,
    "aria-hidden": true,
    focusable: false,
  } as const;

  switch (getSocialNetwork(url)) {
    case "bluesky":
      return <FaBluesky {...iconProps} />;

    case "facebook":
      return <FaFacebookF {...iconProps} />;

    case "github":
      return <FaGithub {...iconProps} />;

    case "instagram":
      return <FaInstagram {...iconProps} />;

    case "linkedin":
      return <FaLinkedinIn {...iconProps} />;

    case "twitter":
      return <FaTwitter {...iconProps} />;

    case "x":
      return <FaXTwitter {...iconProps} />;

    case "youtube":
      return <FaYoutube {...iconProps} />;

    default:
      return <FaGlobe {...iconProps} />;
  }
}

function buildSocialCtas(
  urls: string[],
  websiteLabel: string,
): NonNullable<ContentBlockProps["ctas"]> {
  return urls.map((url) => ({
    as: "a" as const,
    href: url,
    label: getSocialLabel(url, websiteLabel),
    variant: "link" as const,
    size: "sm" as const,
    icon: getSocialIcon(url),
    iconAlignment: "left" as const,
    target: "_blank",
    rel: "noopener noreferrer",
  }));
}

/** Only the social URLs and their fallback label cross the client boundary. */
export function AuthorSocialLinks({
  urls,
  websiteLabel,
}: {
  urls: string[];
  websiteLabel: string;
}) {
  if (!urls.length) return null;

  const socialCtas = buildSocialCtas(urls, websiteLabel);

  return (
    <ButtonGroup
      alignment="left"
      stackOnMobile={false}
      className={styles.socialLinks}
    >
      {socialCtas.map((ctaProps, index) => (
        <Button key={`author-social-${index}`} {...ctaProps} />
      ))}
    </ButtonGroup>
  );
}
