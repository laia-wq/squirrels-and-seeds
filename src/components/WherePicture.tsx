import { useStock } from '../lib/stock';
import { pictureSpot } from '../lib/places';
import { preparePicture, usePicture, type PictureTarget } from '../lib/pictures';
import type { Location, LocationArea, LocationNote } from '../lib/types';

// The picture shown with an item's "where to find it": the picture that is already on the map for its spot (or its
// place), or a picture of the item's own. Adding an item or a note only offers this where the map has a picture.

export interface MapPicture {
  target: PictureTarget;
  // The spot (or place) the picture belongs to
  name: string;
}

/** The picture on the map that applies to a spot: the nearest one at or above it, else the place's own. */
export function mapPictureFor(locations: Location[], areas: LocationArea[], placeId: string, spotId: string | null): MapPicture | null {
  const up = pictureSpot(areas, spotId || null);
  if (up) return { target: { kind: 'spot', id: up.id }, name: up.name };
  const place = locations.find((l) => l.id === placeId);
  if (place?.has_map) return { target: { kind: 'place', id: place.id }, name: place.name };
  return null;
}

/** Shows an item's picture at a place: its own if it has one, else the map's picture when its note asked for it. */
export function ItemPicture(props: { itemId: string; placeId: string; note?: LocationNote }) {
  const { data } = useStock();
  const own = data.photos.some((p) => p.item_id === props.itemId && p.location_id === props.placeId);
  const map = !own && props.note?.show_picture ? mapPictureFor(data.locations, data.areas, props.placeId, props.note.area_id) : null;
  const target: PictureTarget | null = own ? { kind: 'item', itemId: props.itemId, placeId: props.placeId } : (map?.target ?? null);
  const { image, loading } = usePicture(target);
  if (!target) return null;
  if (loading) return <div className="itempic skeleton" aria-busy="true" />;
  if (!image) return null;
  return (
    <figure className="itempic">
      <img src={image} alt={own ? 'Picture of where it is kept' : `Picture of ${map?.name ?? 'where it is kept'}`} draggable={false} />
      <figcaption>{own ? 'Where it is kept' : map?.name}</figcaption>
    </figure>
  );
}

/**
 * The choice when saving where an item is kept: show the map's picture of that spot, or use a picture of its own.
 * Nothing is shown when the map has no picture for the spot and the item has no picture of its own.
 */
export function PictureChoice(props: {
  mapPic: MapPicture | null;
  show: boolean;
  onShow: (show: boolean) => void;
  // The item already has a picture of its own here
  ownSaved: boolean;
  itemId?: string;
  placeId: string;
  // A picture just chosen, not saved yet
  ownNew: string | null;
  onOwn: (dataUrl: string | null) => void;
  onRemoveSaved?: () => void;
  onError: (message: string) => void;
}) {
  const { mapPic, ownSaved, ownNew } = props;
  const savedTarget: PictureTarget | null = ownSaved && props.itemId ? { kind: 'item', itemId: props.itemId, placeId: props.placeId } : null;
  const { image: saved } = usePicture(ownNew ? null : (savedTarget ?? mapPic?.target ?? null));
  if (!mapPic && !ownSaved && !ownNew) return null;
  const usingOwn = Boolean(ownNew) || ownSaved;
  const thumb = ownNew ?? saved;

  async function choose(file: File | undefined) {
    if (!file) return;
    try {
      props.onOwn(await preparePicture(file));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : 'Could not read that picture');
    }
  }

  return (
    <div className="pickpic">
      {thumb ? <img src={thumb} alt="" draggable={false} /> : <div className="pickpic-blank" aria-hidden="true" />}
      <div className="pickpic-body">
        {usingOwn ? (
          <b>Your picture</b>
        ) : (
          <label className="sw" style={{ margin: 0 }}>
            <input type="checkbox" checked={props.show} onChange={(e) => props.onShow(e.target.checked)} />
            Show the picture of {mapPic?.name}
          </label>
        )}
        <span className="pickpic-links">
          <label className="linkbtn" style={{ cursor: 'pointer', margin: 0 }}>
            {usingOwn ? 'Change' : 'Use my own instead'}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
          </label>
          {usingOwn && (
            <button type="button" className="linkbtn" onClick={() => (ownNew ? props.onOwn(null) : props.onRemoveSaved?.())}>
              {mapPic ? 'Use the map picture' : 'Remove'}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
