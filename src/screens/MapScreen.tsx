import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { storagePlaces, useStock, variantText } from '../lib/stock';
import { itemCounts, spotPath, spotsIn } from '../lib/places';
import { preparePicture, savePicture, usePicture, type PictureTarget } from '../lib/pictures';
import { MapView } from '../components/MapView';
import { useToast } from '../components/ui';
import { ItemDrawer } from './Inventory';

// A place (a room) holds spots (a shelf, a table), and a spot can hold spots of its own (a bin on the shelf). You open
// one level at a time. Any level can have a picture, for example a photo of its label, and each level lists what is kept in it.

const MAX_DEPTH = 5;

const Chevron = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);
const PictureGlyph = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <circle cx="9" cy="10.5" r="1.6" />
    <path d="M21 16l-5-5-8 8" />
  </svg>
);

export function MapScreen() {
  const { org, data, refresh, canEditCatalog } = useStock();
  const toast = useToast();
  const places = storagePlaces(data.locations);
  // Where you are: no place is the list of places; a place with no spot is the place itself
  const [placeId, setPlaceId] = useState<string | null>(places.length === 1 ? places[0].id : null);
  const [spotId, setSpotId] = useState<string | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [rename, setRename] = useState('');
  const [sure, setSure] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const place = places.find((p) => p.id === placeId) ?? null;
  const path = place ? spotPath(data.areas, spotId) : [];
  const spot = path.length > 0 ? path[path.length - 1] : null;
  // A spot that was removed, or belongs to another place, is left behind
  useEffect(() => {
    if (placeId && !place) {
      setPlaceId(places.length === 1 ? places[0].id : null);
      setSpotId(null);
    } else if (spotId && !spot) setSpotId(null);
  }, [placeId, place, spotId, spot, places]);
  useEffect(() => {
    setNewName('');
    setRename(spot?.name ?? place?.name ?? '');
    setSure(false);
    setEditing(false);
    setShowAll(false);
  }, [placeId, spotId, place?.name, spot?.name]);

  const target: PictureTarget | null = place ? (spot ? { kind: 'spot', id: spot.id } : { kind: 'place', id: place.id }) : null;
  const hasPicture = spot ? spot.has_image : Boolean(place?.has_map);
  const { image, loading } = usePicture(hasPicture ? target : null);

  const inside = place ? spotsIn(data.areas, place.id, spot?.id ?? null) : [];
  const itemById = (id: string) => data.items.find((i) => i.id === id);
  // What is kept at this level itself: in this spot, or (at the place) not placed in any spot yet
  const hereIds = place
    ? [
        ...new Set(
          data.notes
            .filter((n) => n.location_id === place.id && (spot ? n.area_id === spot.id : !n.area_id || !data.areas.some((a) => a.id === n.area_id)))
            .map((n) => n.item_id),
        ),
      ]
    : [];
  const here = hereIds.map(itemById).filter((i): i is NonNullable<typeof i> => Boolean(i));
  const shown = showAll ? here : here.slice(0, 8);
  // Old maps mark spots as boxes on the place's picture: those can still be tapped there
  const pinned = !spot ? inside.filter((a) => a.x !== null) : [];

  const nameOfPlaceItems = (id: string) => new Set(data.notes.filter((n) => n.location_id === id).map((n) => n.item_id)).size;

  async function run(what: () => Promise<void>, ok?: string) {
    setBusy(true);
    try {
      await what();
      await refresh();
      if (ok) toast(ok);
    } catch (e) {
      toast('That did not save. ' + (e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }

  const onFile = (file: File | undefined) => {
    if (!file || !target) return;
    void run(async () => savePicture(org.organizationId, target, await preparePicture(file)), 'Picture saved');
  };
  const removePicture = () => {
    if (target) void run(() => savePicture(org.organizationId, target, null), 'Picture removed');
  };

  function addInside(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !place) return;
    void run(async () => {
      const { error } = await supabase.from('location_areas').insert({ organization_id: org.organizationId, location_id: place.id, parent_id: spot?.id ?? null, name });
      if (error) throw error;
      setNewName('');
    });
  }

  function addPlace(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    void run(async () => {
      const { error } = await supabase.from('locations').insert({ organization_id: org.organizationId, name, holds_stock: true, distributable: true });
      if (error) throw error;
      setNewName('');
    }, 'Place added');
  }

  function saveName(e: FormEvent) {
    e.preventDefault();
    const name = rename.trim();
    if (!name || !place) return;
    void run(async () => {
      const q = spot ? supabase.from('location_areas').update({ name }).eq('id', spot.id) : supabase.from('locations').update({ name }).eq('id', place.id);
      const { error } = await q;
      if (error) throw error;
    }, 'Name saved');
  }

  function removeSpot() {
    if (!spot) return;
    if (!sure) return setSure(true);
    // The spot goes, and so does everything inside it
    const ids: string[] = [];
    const walk = (id: string) => {
      ids.push(id);
      data.areas.filter((a) => a.parent_id === id).forEach((c) => walk(c.id));
    };
    walk(spot.id);
    const up = spot.parent_id;
    void run(async () => {
      const { error } = await supabase.from('location_areas').update({ archived_at: new Date().toISOString() }).in('id', ids);
      if (error) throw error;
      setSpotId(up);
    }, 'Removed');
  }

  const goPlace = (id: string | null) => {
    setPlaceId(id);
    setSpotId(null);
  };

  // ---- The list of places
  if (!place) {
    return (
      <>
        <div className="head">
          <div>
            <h1>Map</h1>
          </div>
        </div>
        {places.length === 0 && <p className="notice">No places yet.{canEditCatalog ? ' Add your first one below.' : ' A staff member can add one.'}</p>}
        {places.length > 0 && (
          <ul className="spotlist" aria-label="Places">
            {places.map((p) => (
              <li key={p.id}>
                <button type="button" className="spotrow" onClick={() => goPlace(p.id)}>
                  <span className="grow">
                    <b>{p.name}</b>
                    <small>
                      {spotsIn(data.areas, p.id, null).length > 0 && `${data.areas.filter((a) => a.location_id === p.id).length} spots · `}
                      {nameOfPlaceItems(p.id)} items
                    </small>
                  </span>
                  {p.has_map && (
                    <span className="spotpic" title="Has a picture">
                      <PictureGlyph />
                    </span>
                  )}
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
        )}
        {canEditCatalog && (
          <form className="addspot" onSubmit={addPlace}>
            <label className="sr-only" htmlFor="map-new-place">
              New place
            </label>
            <input id="map-new-place" value={newName} placeholder="Add a room or place" onChange={(e) => setNewName(e.target.value)} />
            <button className="btn alt sm" disabled={busy || !newName.trim()}>
              Add
            </button>
          </form>
        )}
      </>
    );
  }

  const where = spot ?? place;
  const placeNoun = spot ? 'spot' : 'place';
  return (
    <>
      <div className="head">
        <div>
          <h1>Map</h1>
        </div>
      </div>

      <nav className="crumbs" aria-label="Where you are">
        {places.length > 1 && (
          <>
            <button type="button" onClick={() => goPlace(null)}>
              All places
            </button>
            <Chevron />
          </>
        )}
        {path.length === 0 ? (
          <b aria-current="page">{place.name}</b>
        ) : (
          <>
            <button type="button" onClick={() => setSpotId(null)}>
              {place.name}
            </button>
            {path.map((a, i) => (
              <span key={a.id} className="crumb">
                <Chevron />
                {i === path.length - 1 ? (
                  <b aria-current="page">{a.name}</b>
                ) : (
                  <button type="button" onClick={() => setSpotId(a.id)}>
                    {a.name}
                  </button>
                )}
              </span>
            ))}
          </>
        )}
      </nav>

      {editing ? (
        <form className="titleedit" onSubmit={saveName} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}>
          <label className="sr-only" htmlFor="map-rename">
            Name
          </label>
          <input id="map-rename" autoFocus value={rename} onChange={(e) => setRename(e.target.value)} />
          <button className="iconbtn" title="Save" aria-label="Save name" disabled={busy || !rename.trim() || rename.trim() === where.name}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </button>
          {spot && (
            <button
              type="button"
              className={`iconbtn danger${sure ? ' armed' : ''}`}
              title={sure ? 'Tap again to remove' : 'Remove'}
              aria-label={sure ? (inside.length > 0 ? 'Tap again to remove it and what is inside' : 'Tap again to remove it') : 'Remove this spot'}
              disabled={busy}
              onClick={removeSpot}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
              </svg>
              {sure && <span>Sure?</span>}
            </button>
          )}
          <button type="button" className="iconbtn" title="Cancel" aria-label="Cancel" onClick={() => setEditing(false)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </form>
      ) : (
        <div className="titlerow">
          <h2 className="spottitle">{where.name}</h2>
          {canEditCatalog && (
            <button type="button" className="iconbtn" title={`Edit this ${placeNoun}`} aria-label={`Edit this ${placeNoun}`} onClick={() => setEditing(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
              </svg>
            </button>
          )}
        </div>
      )}

      {hasPicture && loading && <div className="picbox skeleton" aria-busy="true" />}
      {hasPicture && !loading && image && (
        <div className="picbox">
          {pinned.length > 0 ? (
            <MapView image={image} areas={pinned} onPick={(id) => setSpotId(id)} label={`Picture of ${where.name}`} />
          ) : (
            <div className="mapview">
              <img src={image} alt={`Picture of ${where.name}`} draggable={false} />
            </div>
          )}
          {canEditCatalog && (
            <p className="picedit">
              <label className="subtle" style={{ cursor: 'pointer', display: 'inline-block', margin: 0 }}>
                Replace
                <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <button type="button" className="subtle" disabled={busy} onClick={removePicture}>
                Remove
              </button>
            </p>
          )}
        </div>
      )}
      {!hasPicture && canEditCatalog && (
        <label className="pictile">
          <PictureGlyph />
          <span>Add a picture</span>
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      )}

      {(inside.length > 0 || canEditCatalog) && (
        <section className="mapsec" aria-label={spot ? `Inside ${spot.name}` : `Inside ${place.name}`}>
          <h3>Inside</h3>
          {inside.length > 0 && (
            <ul className="spotlist">
              {inside.map((a) => {
                const c = itemCounts(data.areas, data.notes, a.id);
                return (
                  <li key={a.id}>
                    <button type="button" className="spotrow" onClick={() => setSpotId(a.id)}>
                      <span className="grow">
                        <b>{a.name}</b>
                        <small>{c.total === 1 ? '1 item' : `${c.total} items`}</small>
                      </span>
                      {a.has_image && (
                        <span className="spotpic" title="Has a picture">
                          <PictureGlyph />
                        </span>
                      )}
                      <Chevron />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {canEditCatalog && path.length < MAX_DEPTH && (
            <form className="addspot" onSubmit={addInside}>
              <label className="sr-only" htmlFor="map-new-spot">
                Add inside {where.name}
              </label>
              <input id="map-new-spot" value={newName} placeholder={spot ? `Add inside ${spot.name}` : 'Add a shelf, table or area'} onChange={(e) => setNewName(e.target.value)} />
              <button className="btn alt sm" disabled={busy || !newName.trim()}>
                Add
              </button>
            </form>
          )}
        </section>
      )}

      <section className="mapsec" aria-label="Kept here">
        <h3>{spot ? 'Kept here' : 'Not in a spot yet'}</h3>
        {here.length === 0 ? (
          <p className="sub">Nothing here yet</p>
        ) : (
          <>
            <ul>
              {shown.map((i) => (
                <li key={i.id}>
                  <button className="row click" onClick={() => setPeek(i.id)}>
                    <span className="grow">
                      <b>{i.name}</b>
                      {variantText(i) && <small>{variantText(i)}</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {here.length > shown.length && (
              <button type="button" className="linkbtn" onClick={() => setShowAll(true)}>
                Show all {here.length}
              </button>
            )}
          </>
        )}
      </section>

      {peek && <ItemDrawer itemId={peek} onClose={() => setPeek(null)} />}
    </>
  );
}
