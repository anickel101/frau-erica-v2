// The wire shape this API returns, mirrored on the frontend by
// app/src/types/person.ts and app/src/types/family.ts -- whose own
// headers say they mirror this file. api/ and app/ are deliberately
// separate dependency trees with no shared package, so the two ends are
// redeclared rather than imported, and kept in step by hand.
//
// This header used to point at app/src/data/mockFamily.ts and describe
// the frontend's "eventual swap from mock data to this API". That file
// was deleted when the swap happened, and the API has been live since
// 2026-09-06 -- so the only statement of which file is authoritative
// for a shared wire shape named a file that does not exist, and read as
// an outstanding blocker on work that had shipped.
//
// The nullability note it carried is also settled:
// Families.person_id_1/person_id_2 are nullable because single-parent
// families are real data, this API reports that honestly, and
// FamilyPage.tsx handles an absent partner with a documented empty-cell
// branch.

export interface Person {
  person_id: number
  first_name: string
  middle_name: string
  last_name: string
  suffix: string
  date_of_birth: string | null
  birth_year: number | null
  date_of_death: string | null
  death_year: number | null
}

export interface PersonSummary {
  person_id: number
  first_name: string
  middle_name?: string
  // The name this person actually went by, where it differs from their
  // legal first name (see schema.sql's own comment on the column).
  // Deliberately selected only for the featured couple on a Family page
  // -- it drives that page's headline and nothing else, so it is absent
  // on grandparents, children and search results by design rather than
  // by omission.
  preferred_first_name?: string
  last_name: string
  // Search results only: the name that matched, when it wasn't the
  // record's own -- a preferred first name or a married surname, so
  // "Molly McMillan" can say why Mary Allison Bigelow came up. See
  // queries/search.ts.
  also_known_as?: string
  date_of_birth?: string
  date_of_death?: string
}

// PersonSummary plus the family page this person's own card should link
// to (same "partner family, else child family" resolution PersonDetail's
// familyIdsAsPartner/familyIdAsChild expose for a single person) --
// precomputed here so a Family page's PersonCard boxes can link straight
// to /family/:id without a separate GET /persons/:id round trip (and its
// own possible Lambda cold start) per click.
export interface LinkedPersonSummary extends PersonSummary {
  linkedFamilyId: number | null
  // The OTHER family_id this person partners in, besides the one this
  // LinkedPersonSummary is already embedded in (widowed/remarried,
  // etc.) -- only ever populated for FamilyDetail's person_1/person_2
  // (the featured couple), never grandparents_1/grandparents_2/children,
  // since only the couple's box shows the alternate-family triangle.
  // undefined (not null) for every other LinkedPersonSummary use --
  // distinguishes "not computed here" from "computed, and there isn't
  // one" (null).
  otherFamilyId?: number | null
}

export interface GallerySummary {
  gallery_id: number
  name: string
}

export interface FamilyDetail {
  family_id: number
  person_1: LinkedPersonSummary | null
  person_2: LinkedPersonSummary | null
  description: string | null
  // The header photograph's own id, so an admin can open it in the
  // photo editor. null when the page falls back to the default header.
  header_image_id: number | null
  header_image_url: string | null
  // Markdown (the source data itself uses **bold** for a date/event
  // lead-in, same convention as Documents/Galleries captions elsewhere
  // on the site) -- null whenever header_image_url is, or when that
  // image simply has no caption on record.
  header_image_caption: string | null
  grandparents_1: LinkedPersonSummary[]
  grandparents_2: LinkedPersonSummary[]
  children: LinkedPersonSummary[]
  // Galleries linked to either half of the featured couple (not
  // grandparents/children) -- empty when there are none, meaning the
  // frontend should just not render a galleries section at all.
  galleries: GallerySummary[]
  // The featured couple's own spouse Relationships row status, if one
  // exists -- the raw schema value ('married'/'divorced'/'widowed'/
  // 'separated'), not narrowed to a boolean, so a future non-divorce
  // treatment doesn't need another backend round trip. null when either
  // half of the couple is missing, or no Relationships row is on record
  // for them. The only UI behavior built on this today is the divorce
  // dashes.
  coupleStatus: string | null
}

export interface PersonDetail extends Person {
  // family_id of every Families row where this person is a partner
  // (person_id_1 or person_id_2) -- a person can have more than one,
  // per schema.sql's comment on widowed-then-remarried cases.
  familyIdsAsPartner: number[]
  // family_id of the Families row representing this person's own
  // parents, if one exists (their parents may not be paired in a
  // Families row at all, or may have more than one -- this picks the
  // first match, since resolving that ambiguity is a frontend/UX
  // decision, not a data one).
  familyIdAsChild: number | null
}

export type AnniversaryEventType = 'birth' | 'death' | 'marriage'

// One birth/death/marriage anniversary, flattened into a single shape
// so the frontend can group/filter/sort a single array client-side
// rather than requesting one month at a time. date is the full
// original ISO date (year/month/day of week are all derivable from it
// client-side -- no need to precompute and ship them separately).
export interface AnniversaryEvent {
  type: AnniversaryEventType
  date: string
  personId: number
  personName: string
  linkedFamilyId: number | null
  // marriage only
  spouseId?: number
  spouseName?: string
}

// ---------------------------------------------------------------------
// Keepers -- the family cookbook. Unlike Documents/Galleries/Lexicon,
// this is gated content served from here rather than exported to static
// JSON; see schema.sql's Recipes comment for why.
// ---------------------------------------------------------------------

export interface RecipeListItem {
  recipe_id: number
  slug: string
  title: string
  genre: string | null
  summary: string | null
  // Bare Images.url filename, same convention as FamilyDetail's --
  // app/src/utils/imageUrl.ts adds the CDN prefix.
  header_image_url: string | null
}

// One line of an ingredient list.
export interface RecipeIngredient {
  text: string
  // Which of the source's two ingredient columns this belongs to. This
  // is content, not layout: the split is frequently semantic (wet in 1,
  // dry in 2). Render it as recorded rather than reflowing.
  column_no: number
  // null for the monolingual majority. For the three bilingual recipes
  // from Frau Erica's 1903 cookbook, the 'de' and 'en' halves of one
  // line share a sort_order.
  lang: string | null
  sort_order: number
}

export interface RecipeStep {
  body: string
  lang: string | null
  sort_order: number
}

// A recipe is a sequence of these, not a single ingredients/steps pair
// -- the source interleaves them, and sections also carry batch scales
// and original-vs-modern groupings. See schema.sql.
export interface RecipeSection {
  label: string | null
  sort_order: number
  ingredients: RecipeIngredient[]
  steps: RecipeStep[]
}

export interface RecipeDetail extends RecipeListItem {
  source_note: string | null
  // Derived, not stored: true when any ingredient or step carries a
  // lang. Saves every caller re-deriving it to decide whether to render
  // one column or two paired ones.
  bilingual: boolean
  sections: RecipeSection[]
}
