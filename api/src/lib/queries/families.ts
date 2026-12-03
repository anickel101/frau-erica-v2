import type { Database } from 'sql.js'
import { toPersonSummary } from '../personHelpers'
import { getFamilyIdAsChild, getFamilyIdsAsPartner } from './persons'
import { PARENT_RELATIONSHIP_TYPES } from '../relationshipTypes'
import { inClause, queryAll, queryOne } from '../sqlHelpers'
import type { FamilyDetail, GallerySummary, LinkedPersonSummary } from '../types'

interface FamilyRow {
  family_id: number
  person_id_1: number | null
  person_id_2: number | null
  description: string | null
}

interface PersonSummaryRow {
  person_id: number
  first_name: string
  middle_name: string
  last_name: string
  date_of_birth: string | null
  date_of_death: string | null
}

// Same as PersonSummaryRow plus the preferred name, which only the
// featured couple's own lookup selects -- see getPersonSummary below.
interface CouplePersonRow extends PersonSummaryRow {
  preferred_first_name: string | null
}

// Same resolution PersonDetail's familyIdsAsPartner/familyIdAsChild
// expose for a single person (see queries/persons.ts) -- reused here to
// embed each displayed person's own "family page" link directly in this
// response, so the frontend's PersonCard can link straight to
// /family/:id without a separate GET /persons/:id round trip per click.
// Exported -- queries/germline.ts's getFurthestAncestor is a second
// caller, resolving the furthest-back ancestor's own family link.
export function resolveLinkedFamilyId(db: Database, personId: number): number | null {
  return getFamilyIdsAsPartner(db, personId)[0] ?? getFamilyIdAsChild(db, personId)
}

// Bulk version of resolveLinkedFamilyId, for callers that need this for
// most/all of Persons at once (e.g. queries/anniversaries.ts) rather than
// a handful of people on one Family page -- calling resolveLinkedFamilyId
// once per person there would be 1,300+ individual queries. Two queries
// total instead, regardless of dataset size: one pass over Families for
// the partner case, one pass over Relationships+Families for the child
// fallback, same "partner wins over child" precedence as
// resolveLinkedFamilyId itself.
export function resolveLinkedFamilyIdsBulk(db: Database): Map<number, number> {
  // MIN() + GROUP BY, not a plain UNION ALL -- someone widowed/remarried
  // (schema.sql's own documented case) is a partner in more than one
  // Families row, and UNION ALL's result order across the two branches
  // isn't guaranteed, so picking "the last row processed" would be
  // nondeterministic. MIN(family_id) matches resolveLinkedFamilyId's own
  // effective behavior (its single, ORDER-BY-free query happens to
  // return family_id ascending on a plain table scan).
  const partnerRows = queryAll<{ person_id: number; family_id: number }>(
    db,
    `SELECT person_id, MIN(family_id) AS family_id FROM (
       SELECT person_id_1 AS person_id, family_id FROM Families WHERE person_id_1 IS NOT NULL
       UNION ALL
       SELECT person_id_2 AS person_id, family_id FROM Families WHERE person_id_2 IS NOT NULL
     ) GROUP BY person_id`,
  )

  const types = inClause('type', PARENT_RELATIONSHIP_TYPES)
  const childRows = queryAll<{ person_id: number; family_id: number }>(
    db,
    `SELECT r.person_id_2 AS person_id, MIN(f.family_id) AS family_id
     FROM Relationships r
     JOIN Families f ON f.person_id_1 = r.person_id_1 OR f.person_id_2 = r.person_id_1
     WHERE r.relationship_type IN (${types.sql})
     GROUP BY r.person_id_2`,
    types.params,
  )

  const map = new Map<number, number>()
  for (const row of childRows) map.set(row.person_id, row.family_id)
  for (const row of partnerRows) map.set(row.person_id, row.family_id)
  return map
}

function toLinkedPersonSummary(db: Database, row: PersonSummaryRow): LinkedPersonSummary {
  return {
    ...toPersonSummary(row),
    linkedFamilyId: resolveLinkedFamilyId(db, row.person_id),
  }
}

// Only ever called for the featured couple (person_1/person_2), which is
// why this is the one person lookup that selects preferred_first_name:
// it drives the Family page headline, and nothing else on the site uses
// it. The colored name blocks keep the full legal name, per the
// Archivist's own note.
function getPersonSummary(db: Database, personId: number): LinkedPersonSummary | null {
  const row = queryOne<CouplePersonRow>(
    db,
    `SELECT person_id, first_name, COALESCE(middle_name, '') AS middle_name,
            preferred_first_name, last_name, date_of_birth, date_of_death
     FROM Persons WHERE person_id = :id`,
    { ':id': personId },
  )
  return row ? toLinkedPersonSummary(db, row) : null
}

// A person's own parents -- "grandparents" from the featured couple's
// perspective.
//
// BIOLOGICAL ONLY, unlike every other parent lookup here. Per the
// Archivist: "there can be only two sets of two grandparents (lilac
// boxes, all biological) per Family page". The lilac row is the
// bloodline; where a step- or adoptive parent belongs is the *other*
// family page, reached by the sideways triangle on the couple's box.
//
// This reverses an earlier decision, and the comment that stood here
// said the opposite -- that a step parent "belongs on the page" beside a
// biological one. Both readings are defensible; this one is the
// Archivist's, made with his own family in view (the only two
// non-biological parent rows in the entire database put Mark Nickel on
// two of these pages as an adoptive grandparent).
//
// Deliberately NOT applied to getChildren, getFamilyIdAsChild or
// resolveLinkedFamilyIdsBulk, all of which still accept every parent
// type: an adopted child does belong in their adoptive family's green
// row, and their box must still link to that family page. The asymmetry
// is the point -- adoption shows in the descent, not in the bloodline.
//
// DISTINCT is now largely belt-and-braces (one relationship type can
// only produce one row per parent), but kept: Relationships has no
// UNIQUE constraint, so a duplicated row in a hand-edited database would
// otherwise render two identical boxes.
function getParents(db: Database, personId: number): LinkedPersonSummary[] {
  const rows = queryAll<PersonSummaryRow>(
    db,
    `SELECT DISTINCT p.person_id, p.first_name, COALESCE(p.middle_name, '') AS middle_name,
            p.last_name, p.date_of_birth, p.date_of_death
     FROM Relationships r
     JOIN Persons p ON p.person_id = r.person_id_1
     WHERE r.person_id_2 = :childId
       AND r.relationship_type = 'biological_parent'`,
    { ':childId': personId },
  )
  return rows.map((row) => toLinkedPersonSummary(db, row))
}

interface ChildRow extends PersonSummaryRow {
  birth_year: number | null
}

// Children of this Families pairing -- people linked as a child to
// EVERY partner in the couple, per schema.sql's own documented
// convention of deriving children rather than storing them redundantly
// on Families.
//
// "Every partner", not "either partner". Matching on either meant a
// child of just one of the two appeared on the couple's page as though
// they were the couple's child, which for a genealogy archive is about
// the worst thing a page can get wrong. The reported case: Anson Nickel
// showed as a child of Peter Crawley and Mary McMillan, though he is
// Mary's son by Mark Nickel and was born four years after Peter died.
// Across the real data this removed 113 such rows from 34 families --
// each one verified as a child with a different parent explicitly on
// record, not merely a missing link.
//
// The rule is about *linkage*, not relationship type: biological to
// both, adoptive to both, or adoptive to one and biological to the
// other all count, which is what makes blended families render
// correctly. Daniel and Susan Crawley are biological to Peter and Mary
// and adoptive to Mark, so they correctly appear on both couples' pages.
//
// COUNT(DISTINCT r.person_id_1) rather than COUNT(*): a child can hold
// two rows to the same parent (biological and adoptive both recorded),
// which would otherwise satisfy a two-partner requirement on its own.
//
// Sorted firstborn-to-last, matching the old site's behavior -- date_of_birth
// falls back to birth_year (as Jan 1 of that year) when only the year is
// known, same fallback queries/germline.ts's getFurthestAncestor already
// uses; a child with neither sorts last, then ties break by person_id for
// determinism.
function getChildren(db: Database, parentIds: number[]): LinkedPersonSummary[] {
  if (parentIds.length === 0) return []
  const parents = inClause('parent', parentIds)
  const types = inClause('type', PARENT_RELATIONSHIP_TYPES)
  const rows = queryAll<ChildRow>(
    db,
    `SELECT p.person_id, p.first_name, COALESCE(p.middle_name, '') AS middle_name,
            p.last_name, p.date_of_birth, p.date_of_death, p.birth_year
     FROM Relationships r
     JOIN Persons p ON p.person_id = r.person_id_2
     WHERE r.person_id_1 IN (${parents.sql})
       AND r.relationship_type IN (${types.sql})
     GROUP BY p.person_id
     HAVING COUNT(DISTINCT r.person_id_1) = :requiredParents`,
    { ...parents.params, ...types.params, ':requiredParents': parentIds.length },
  )
  rows.sort((a, b) => {
    const dateA = a.date_of_birth ?? (a.birth_year ? `${a.birth_year}-01-01` : null)
    const dateB = b.date_of_birth ?? (b.birth_year ? `${b.birth_year}-01-01` : null)
    if (dateA !== dateB) {
      if (dateA === null) return 1
      if (dateB === null) return -1
      return dateA < dateB ? -1 : 1
    }
    return a.person_id - b.person_id
  })
  return rows.map((row) => toLinkedPersonSummary(db, row))
}

// Galleries linked to either half of the featured couple. schema.sql's
// GalleryLinks.family_id column exists but is never populated in
// practice (confirmed against the real DB -- same situation as
// ImageLinks.family_id vs. Families.image_id, fixed earlier for the
// header image), so this resolves through person_id instead. Filtered
// to galleries with at least one published photo, matching the same
// rule app/scripts/export-data.ts already applies when building the
// public galleries.json -- otherwise this could link to a gallery page
// that doesn't actually exist in the public dataset.
function getLinkedGalleries(db: Database, personIds: number[]): GallerySummary[] {
  if (personIds.length === 0) return []
  const people = inClause('person', personIds)
  return queryAll<GallerySummary>(
    db,
    `SELECT DISTINCT g.gallery_id, g.name
     FROM GalleryLinks gl
     JOIN Galleries g ON g.gallery_id = gl.gallery_id
     WHERE gl.person_id IN (${people.sql})
       AND EXISTS (
         SELECT 1 FROM GalleryImages gi
         JOIN Images i ON i.image_id = gi.image_id
         WHERE gi.gallery_id = g.gallery_id AND i.is_published = 1
       )`,
    people.params,
  )
}

// The featured couple's own marriage status, if their spouse
// Relationships row exists. No existing query looks up "given this
// known pair, find their Relationships row" -- queries/anniversaries.ts's
// getMarriages runs the opposite direction (Relationships -> Families)
// and doesn't select status.
function getCoupleStatus(
  db: Database,
  personId1: number,
  personId2: number,
): string | null {
  // ORDER BY so a pair with more than one spouse row (remarried to the
  // same person, or a correction entered as a second row rather than an
  // edit) resolves the same way every time instead of leaving SQLite to
  // pick. Lowest relationship_id -- the earliest recorded -- purely
  // because it's stable; no such pair exists in the data today.
  const row = queryOne<{ status: string | null }>(
    db,
    `SELECT status FROM Relationships
     WHERE relationship_type = 'spouse'
       AND ((person_id_1 = :p1 AND person_id_2 = :p2) OR (person_id_1 = :p2 AND person_id_2 = :p1))
     ORDER BY relationship_id`,
    { ':p1': personId1, ':p2': personId2 },
  )
  return row?.status ?? null
}

// The other family_id this person partners in, besides currentFamilyId
// (widowed/remarried, etc.) -- getFamilyIdsAsPartner already returns
// every family a person partners in, so this just filters out the
// current one. MIN() as the tiebreak for 3+ total marriages matches the
// precedent already established elsewhere in this file
// (resolveLinkedFamilyIdsBulk's MIN(family_id)) -- only one "other"
// family ever surfaces, matching the original site's single-triangle
// design rather than a list of every alternate.
function getOtherFamilyId(
  db: Database,
  personId: number,
  currentFamilyId: number,
): number | null {
  const others = getFamilyIdsAsPartner(db, personId).filter(
    (id) => id !== currentFamilyId,
  )
  return others.length > 0 ? Math.min(...others) : null
}

export function getFamilyById(db: Database, familyId: number): FamilyDetail | undefined {
  const family = queryOne<FamilyRow>(
    db,
    'SELECT family_id, person_id_1, person_id_2, description FROM Families WHERE family_id = :id',
    { ':id': familyId },
  )
  if (!family) return undefined

  const person1 =
    family.person_id_1 !== null ? getPersonSummary(db, family.person_id_1) : null
  const person2 =
    family.person_id_2 !== null ? getPersonSummary(db, family.person_id_2) : null

  // otherFamilyId/coupleStatus are only meaningful for the featured
  // couple, not grandparents/children -- computed here rather than in
  // toLinkedPersonSummary, which has no notion of "the current family."
  if (person1 && family.person_id_1 !== null) {
    person1.otherFamilyId = getOtherFamilyId(db, family.person_id_1, family.family_id)
  }
  if (person2 && family.person_id_2 !== null) {
    person2.otherFamilyId = getOtherFamilyId(db, family.person_id_2, family.family_id)
  }
  const coupleStatus =
    family.person_id_1 !== null && family.person_id_2 !== null
      ? getCoupleStatus(db, family.person_id_1, family.person_id_2)
      : null

  // Header image is linked via ImageLinks.family_id, not Families.
  // image_id -- confirmed against the real DB: Families.image_id is
  // NULL on all 870 rows, while ImageLinks has a published image for
  // 857 of them. schema.sql documents ImageLinks as the many-to-many
  // connector between Images and Persons/Families/Documents; every
  // family with a link has exactly one (confirmed), so no ordering
  // beyond that is needed. Raw filename, not a resolved URL -- matches
  // schema.sql's Images.url comment ("the website builds the actual
  // link at display time"), same convention app/'s existing Documents/
  // Galleries data-access layer already follows via resolveImageUrl().
  const headerImage = queryOne<{ image_id: number; url: string; caption: string | null }>(
    db,
    `SELECT i.image_id, i.url, i.caption FROM ImageLinks il
     JOIN Images i ON i.image_id = il.image_id
     WHERE il.family_id = :familyId AND i.is_published = 1`,
    { ':familyId': familyId },
  )

  // Also just "the couple" -- reused for getLinkedGalleries below, since
  // it's the same set of people getChildren already needed as parents.
  //
  // Derived from the RESOLVED person1/person2, not the raw
  // family.person_id_1/2. A Families row can point at a person_id that
  // has no Persons row at all -- family 854 references id 1198 as John
  // Bigelow's spouse and no such person exists. Taking the raw ids would
  // make getChildren demand a link to a partner who cannot be linked to,
  // silently emptying that page of all six of its children.
  const parentIds = [
    person1 !== null ? family.person_id_1 : null,
    person2 !== null ? family.person_id_2 : null,
  ].filter((id): id is number => id !== null)

  return {
    family_id: family.family_id,
    person_1: person1,
    person_2: person2,
    description: family.description,
    header_image_id: headerImage?.image_id ?? null,
    header_image_url: headerImage?.url ?? null,
    header_image_caption: headerImage?.caption ?? null,
    grandparents_1: family.person_id_1 !== null ? getParents(db, family.person_id_1) : [],
    grandparents_2: family.person_id_2 !== null ? getParents(db, family.person_id_2) : [],
    children: getChildren(db, parentIds),
    galleries: getLinkedGalleries(db, parentIds),
    coupleStatus,
  }
}
