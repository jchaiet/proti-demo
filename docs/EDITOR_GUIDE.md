# Sanity content editor guide

This guide covers the main tasks for non-developer editors using Proti Studio. The instructions reflect the v0.7.0 authoring features, including Notice, Metrics and conditional Forms. Field availability is controlled by the current Studio schemas. Field names and available sections are defined in `studio/schemaTypes/`.

## 1. Choose the correct Site and Locale

The Studio structure groups content by Site and Locale. Before creating content, confirm you're in the intended Site/Locale. The Site record controls its supported locales, default locale, navigation, canonical domain and SEO defaults. Don't manually add a locale prefix to a Page's URL Segment.

## 2. Create a Page

1. Under the appropriate Site/Locale Pages section, choose a root Page or a child Page.
2. Set **Page Title** (internal/editorial), **Homepage** when applicable, and the **Parent Page** if nested.
3. Set a descriptive **URL Segment**, not the entire public URL. A child `widget` under `products` produces `/products/widget` in the default locale.
4. Add **Page Content** sections. Select a Hero/Content section for narrative content or other blocks for interactive/curated experiences.
5. Fill out SEO metadata where the Site default is insufficient; check accessibility and heading semantics.
6. Publish, open the route and verify the content on desktop and mobile.

## 3. Create a Blog

Fill Title, Summary, optional **Show Summary in Article**, Featured Image/alt text, Published Date, author and content sections. For reviewed content, use the reviewer/review date and list actual Sources. Set the Site, Locale, Blog slug, taxonomy terms and SEO information. A source citation should refer to a real source; don't fabricate one for schema completeness.

## 4. Author profiles

Create one Author identity per Site and populate default-locale name, bio, title, image/alt, expertise and optional professional credentials/affiliation. Use **Translations** on that same Author to add locale-specific names, titles, expertise and biographies. Blog bylines link to the Author page; the author profile includes authored articles for the current locale.

## 5. Taxonomy and Document Lists

- Create **Group / Folder** entries for hierarchy only; use **Taxonomy Term** for assignable subjects.
- Control **Available for Blog Tagging** independently from **Include in Visitor Filters**.
- In a Document List, choose manual items or a dynamic query scope. Configure sorting, search, filters and pagination as needed.
- To offer grouped filters, add a **Filter Group**, give it a public title, select Term values, selection mode and Any/All match logic. Separate groups narrow results together (AND).
- Enable **Require Search or Filter** when the list should stay empty until meaningful visitor input is supplied.

## 6. Create a Notice / Callout

1. In **Page Content**, Blog sections, a reusable Singleton, or eligible Modal content, add **Notice / Callout**.
2. In **Content**, enter a meaningful title and/or description; at least one is required. Select an accurate heading level when using a title.
3. Select **Appearance**: Neutral for general context, Information for guidance, Success for positive status, Warning for cautions, or Promotion for a CTA-oriented message.
4. Optionally add an icon (decorative only), **Content Alignment**, **Calls to Action**, and shared **Block Styles**.
5. Preview mobile and desktop; make sure a warning is understandable from text alone. Publish and verify the section on the live page.

Notices are persistent content; they are not transient alerts. See [Component catalogue](COMPONENTS.md) for available variants and integration details.

## 7. Create Metrics / Statistics

1. Add **Metrics / Statistics** to a Page, Blog, or reusable Singleton.
2. Optionally add a **Section Heading** and choose **Appearance**: Default, Cards, or Divided.
3. Choose **Content Alignment** and **Desktop Columns** (2, 3, or 4); mobile adapts automatically.
4. Add 1–12 **Metrics**. Each item needs a **Value** and **Label**. Add **Prefix**, **Suffix**, and Supporting Text only when helpful.
5. Enter formatted values as text—e.g. Value `95` with Suffix `%`, or Value `24/7` without a suffix. Avoid duplicating symbols.
6. Preview for readability, especially on narrow screens, and publish.

Metrics do not animate. See [Component catalogue](COMPONENTS.md) for variants and implementation references.

## 8. Configure conditional Form fields

1. Add a **Form** and create the controlling field first: an enabled Select, Radio Group, or Checkbox. Give it a stable, unique **Field Name** and valid submitted option values (not only display labels).
2. Create the dependent field or Fieldset **after** its trigger, including on a later step for multistep forms.
3. On the dependent field or Fieldset, open **Show This Field When…**. Enter the trigger's exact **Field Name**, choose **Equals**, **Does Not Equal**, or **Contains Selection** (multiple Select), and enter the exact submitted option value.
4. Mark a dependent field required if needed. It is required **only when visible**. Conditions on a Fieldset apply to all nested fields, including their requiredness.
5. In preview, change the trigger selection and confirm the branch appears/disappears. Switching away clears hidden answers. Test keyboard navigation and ensure the visible branch can submit.
6. After publishing, submit a controlled test response and verify the webhook receives only currently visible answers. Server validation rejects invalid trigger selections and unknown field names; known hidden fields are discarded.

**Limitations:** one condition per field/Fieldset; triggers must be earlier, enabled, and unconditional. Don't reference a conditional trigger, future field, or disabled option. File Upload is still unavailable. See [Components](COMPONENTS.md) for operators and server behavior.

## 9. Navigation

Create or edit the locale's Header Navigation and Footer Navigation, compose a Navigation Set, then assign it as the Site default or a Page override. For translated navigation, use the translation action where available and review target-locale internal links before publishing. Missing translated Pages should not be silently replaced with source-locale links.

## 10. CTA Groups, reusable content and Modals

CTA Groups organize action items, their alignment and stacking. CTAs can link to pages/external destinations or open reusable Modals. When editing a Modal, verify the actual CTA opens it, and test Escape/close behavior and background scroll locking. Singleton blocks reuse centrally authored content; be aware that updates affect every place where it is referenced.

## 11. Translation workflow

For Page/Blog/Navigation/Singleton documents offering the **Translations** action, create the target locale translation and review all copied text/images/SEO data. Page translations follow the same relative path and may require translated parent Pages. Authors and Taxonomy use _fields on one document_ rather than separate translated documents. Only published, exact alternate routes appear in the public language selector.

## 12. Draft Presentation, publishing, and production verification

1. Open **Presentation** for the current Site/Page. Its destination depends on Studio mode: local development uses `http://localhost:3000`; deployed Studio uses the configured production Web HTTPS origin.
2. Edit the document but **do not publish**. Confirm that Presentation shows the draft while a private/incognito public browser still shows the last **published** content.
3. Publish the change. In production, Proti's signed Sanity webhook should revalidate the affected public routes; verify that the live page updates **without redeploying Web**.
4. If the public page remains stale, report the Site, URL, document type, and publish time to the developer. They should check webhook delivery, signature secret, hostname routing, and Vercel logs rather than asking editors to rebuild the website.
5. For navigation, shared components, translations, and taxonomy, inspect **all dependent pages** that could have changed.

## 13. SEO and accessibility checklist before publishing

- Correct visible H1 and subordinate H2–H6; avoid placeholder headings and unnecessary multiple H1s.
- Meaningful page title and concise description; indexing/following settings intentional.
- Accurate alt text for informative images; decorative images treated appropriately.
- Real author/editorial/reviewer details and citations where relevant.
- Canonical override only when deliberately choosing another canonical URL.
- Internal links point to appropriate published locale pages.
- Final preview tested before publication, then verify the **published** route.

See [Translations](TRANSLATIONS.md), [SEO/GEO](SEO_GEO.md), and [Components](COMPONENTS.md) for detailed behavior.
