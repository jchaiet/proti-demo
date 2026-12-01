// Project only the destination selected by the author. Hidden Sanity fields
// can retain old values; they must never become active destinations.
export const LINK_FRAGMENT = `
  type,
  type == "internal" => {
    internalPage { _ref }
  },
  type == "external" => {
    externalUrl,
    openInNewTab
  },
  type == "email" => { email },
  type == "phone" => { phone },
  type == "anchor" => { anchor }
`;
