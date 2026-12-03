import type { Database } from 'sql.js'
import { queryAll } from '../sqlHelpers'

// What the archive currently says about the photographs, galleries and
// collections an admin can edit, read from the snapshot: the "before"
// the editing pages show and each save records.

// A photograph. The list for the Tag-photos-style pages holds published
// ones; a hidden one can be opened too, which is how it is brought back.
export interface EditableImage {
  image_id: number
  url: string
  title: string | null
  caption: string | null
  credit: string | null
  year_taken: number | null
  location: string | null
  is_published: boolean
}

const IMAGE_COLUMNS =
  'image_id, url, title, caption, credit, year_taken, location, is_published'

type ImageRow = Omit<EditableImage, 'is_published'> & { is_published: number }
const toImage = (row: ImageRow): EditableImage => ({
  ...row,
  is_published: row.is_published === 1,
})

export function listEditableImages(db: Database): EditableImage[] {
  return queryAll<ImageRow>(
    db,
    `SELECT ${IMAGE_COLUMNS} FROM Images WHERE is_published = 1 ORDER BY image_id`,
  ).map(toImage)
}

// Every hidden photograph, for the admin list that brings one back.
export function listHiddenImages(db: Database): EditableImage[] {
  return queryAll<ImageRow>(
    db,
    `SELECT ${IMAGE_COLUMNS} FROM Images WHERE is_published = 0 ORDER BY image_id`,
  ).map(toImage)
}

export function getEditableImage(db: Database, imageId: number): EditableImage | null {
  const rows = queryAll<ImageRow>(
    db,
    `SELECT ${IMAGE_COLUMNS} FROM Images WHERE image_id = :id`,
    { ':id': imageId },
  )
  return rows[0] ? toImage(rows[0]) : null
}

export interface EditableGallery {
  gallery_id: number
  name: string
  summary: string | null
}

export function listEditableGalleries(db: Database): EditableGallery[] {
  return queryAll<EditableGallery>(
    db,
    'SELECT gallery_id, name, summary FROM Galleries ORDER BY gallery_id',
  )
}

export function getEditableGallery(
  db: Database,
  galleryId: number,
): EditableGallery | null {
  const rows = queryAll<EditableGallery>(
    db,
    'SELECT gallery_id, name, summary FROM Galleries WHERE gallery_id = :id',
    { ':id': galleryId },
  )
  return rows[0] ?? null
}

// A collection: a row of Series, keyed by its series_key ("FredKnief"),
// not a number.
export interface EditableSeries {
  series_key: string
  slug: string
  name: string
  blurb: string | null
}

export function listEditableSeries(db: Database): EditableSeries[] {
  return queryAll<EditableSeries>(
    db,
    'SELECT series_key, slug, name, blurb FROM Series ORDER BY name',
  )
}

export function getEditableSeries(
  db: Database,
  seriesKey: string,
): EditableSeries | null {
  const rows = queryAll<EditableSeries>(
    db,
    'SELECT series_key, slug, name, blurb FROM Series WHERE series_key = :key',
    { ':key': seriesKey },
  )
  return rows[0] ?? null
}

// A family: its Family page's blurb (Families.description). The archive
// gives a family no name of its own, so it is named for its couple, as
// the Family page heading is: by the first name each went by.
export interface EditableFamily {
  family_id: number
  name: string
  description: string | null
}

const FAMILY_COLUMNS = `family_id,
  TRIM(COALESCE((SELECT COALESCE(NULLIF(preferred_first_name, ''), first_name) || ' ' || last_name FROM Persons
                  WHERE person_id = Families.person_id_1), '')
       || CASE WHEN person_id_1 IS NOT NULL AND person_id_2 IS NOT NULL
               THEN ' and ' ELSE '' END
       || COALESCE((SELECT COALESCE(NULLIF(preferred_first_name, ''), first_name) || ' ' || last_name FROM Persons
                     WHERE person_id = Families.person_id_2), '')) AS name,
  description`

export function listEditableFamilies(db: Database): EditableFamily[] {
  return queryAll<EditableFamily>(
    db,
    `SELECT ${FAMILY_COLUMNS} FROM Families ORDER BY family_id`,
  )
}

export function getEditableFamily(db: Database, familyId: number): EditableFamily | null {
  const rows = queryAll<EditableFamily>(
    db,
    `SELECT ${FAMILY_COLUMNS} FROM Families WHERE family_id = :id`,
    { ':id': familyId },
  )
  return rows[0] ?? null
}
