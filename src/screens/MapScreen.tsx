import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { storagePlaces, useStock, variantText } from '../lib/stock';
import type { LocationArea } from '../lib/types';
import { MapView, clearMapCache, prepareMapImage, useMapImage } from '../components/MapView';
import { Modal, useToast } from '../components/ui';
import { ItemDrawer } from './Inventory';

// Where things are: a picture of the place (a floor plan or just a photo) with named areas. Anyone
// can tap an area to see what is kept there. Staff set the picture and draw the areas.
export function MapScreen() {
  const { org, data, refresh, canEditCatalog } = useStock();
  const toast = useToast();
  const places = storagePlaces(data.locations);
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '');
  const { image, loading } = useMapImage(placeId || undefined);
  const [selected, setSelected] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [name, setName] = useState('');
  const [peek, setPeek] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const areas = data.areas.filter((a) => a.location_id === placeId);
  const itemsIn = (areaId: string) =>
    data.notes
      .filter((n) => n.area_id === areaId)
      .map((n) => data.items.find((i) => i.id === n.item_id))
      .filter((i): i is NonNullable<typeof i> => Boolean(i));
  const chosen = areas.find((a) => a.id === selected) ?? null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await prepareMapImage(file);
      const { error } = await supabase.from('locations').update({ map_image: dataUrl }).eq('id', placeId);
      if (error) throw error;
      clearMapCache(placeId);
      await refresh();
      toast('Picture saved');
    } catch (e) {
      toast('Could not save the picture. ' + (e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }

  async function removePicture() {
    const { error } = await supabase.from('locations').update({ map_image: null }).eq('id', placeId);
    if (error) return toast('Could not remove it. ' + error.message);
    clearMapCache(placeId);
    await refresh();
    toast('Picture removed');
  }

  async function saveArea(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { error } = await supabase.from('location_areas').insert({
      organization_id: org.organizationId,
      location_id: placeId,
      name: name.trim(),
      x: Math.round(draft.x * 10) / 10,
      y: Math.round(draft.y * 10) / 10,
      w: Math.round(draft.w * 10) / 10,
      h: Math.round(draft.h * 10) / 10,
    });
    if (error) return toast('Could not add the area. ' + error.message);
    setDraft(null);
    setName('');
    await refresh();
  }

  async function removeArea(a: LocationArea) {
    const { error } = await supabase.from('location_areas').update({ archived_at: new Date().toISOString() }).eq('id', a.id);
    if (error) return toast('Could not remove it. ' + error.message);
    setSelected(null);
    await refresh();
    toast(`${a.name} was removed from the map`);
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Map</h1>
          <p className="sub">Where things are kept</p>
        </div>
        {canEditCatalog && image && (
          <button className="btn alt" aria-pressed={drawing} onClick={() => setDrawing((d) => !d)}>
            {drawing ? 'Done editing' : 'Edit areas'}
          </button>
        )}
      </div>

      {places.length === 0 && <p className="notice">Add a place on the Inventory screen first</p>}

      {places.length > 1 && (
        <div style={{ maxWidth: 360, marginBottom: 16 }}>
          <label className="sr-only" htmlFor="map-place">
            Place
          </label>
          <select id="map-place" value={placeId} onChange={(e) => { setPlaceId(e.target.value); setSelected(null); setDrawing(false); }}>
            {places.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {placeId && loading && <p className="sub">Loading</p>}

      {placeId && !loading && !image && (
        <div className="card">
          <h2>No picture yet</h2>
          {canEditCatalog ? (
            <>
              <p className="sub">
                Add a floor plan, a drawing, or just a photo of the room or shelves. Then mark areas on it, like “Back closet” or “Shelf 2”.
                New volunteers can use it to find things fast.
              </p>
              <label htmlFor="map-file">Choose a picture</label>
              <input id="map-file" type="file" accept="image/*" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
              <p className="sub" style={{ fontSize: 13 }}>
                On a phone this can open the camera. Stand where the whole space shows, and hold the phone sideways.
              </p>
              <p className="sub" style={{ fontSize: 13 }}>
                Prefer to have it done for you? We offer a personalized map service: we turn photos or a sketch of your space into a clean plan with every area labeled. Ask us.
              </p>
            </>
          ) : (
            <p className="sub">A staff member can add one</p>
          )}
        </div>
      )}

      {placeId && image && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
          <div className="card" style={{ padding: 12, gridColumn: 'span 2' }}>
            {drawing && <p className="notice" style={{ marginTop: 0 }}>Drag across the picture to mark an area</p>}
            <MapView
              image={image}
              areas={areas}
              highlightId={selected}
              onPick={(id) => setSelected((cur) => (cur === id ? null : id))}
              drawing={drawing}
              onDraw={setDraft}
              label="Map of the place"
            />
            {canEditCatalog && (
              <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                <label className="btn alt sm" style={{ cursor: 'pointer' }}>
                  Replace picture
                  <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
                </label>
                <button className="btn alt sm" onClick={() => void removePicture()}>
                  Remove picture
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <h2>Areas</h2>
            {areas.length === 0 && (
              <p className="sub">{canEditCatalog ? 'Press Edit areas, then drag across the picture to mark the first one' : 'No areas marked yet'}</p>
            )}
            <ul>
              {areas.map((a) => (
                <li key={a.id} className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="row click grow" aria-pressed={selected === a.id} onClick={() => setSelected((cur) => (cur === a.id ? null : a.id))}>
                    <span className="grow">
                      <b>{a.name}</b>
                      <small>{itemsIn(a.id).length} {itemsIn(a.id).length === 1 ? 'item' : 'items'}</small>
                    </span>
                  </button>
                  {drawing && (
                    <button className="linkbtn danger" onClick={() => void removeArea(a)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {chosen && (
              <div style={{ marginTop: 14 }}>
                <h3>Kept in {chosen.name}</h3>
                {itemsIn(chosen.id).length === 0 ? (
                  <p className="sub">Nothing is marked as being here yet. On an item, set Where to find it.</p>
                ) : (
                  <ul>
                    {itemsIn(chosen.id).map((i) => (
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
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {draft && (
        <Modal title="Name this area" onClose={() => setDraft(null)}>
          <form onSubmit={saveArea}>
            <label htmlFor="area-name">What is it called?</label>
            <input id="area-name" required autoFocus value={name} placeholder="Back closet, Shelf 2, Diaper wall" onChange={(e) => setName(e.target.value)} />
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button className="btn" disabled={!name.trim()}>
                Add area
              </button>
              <button type="button" className="btn alt" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      {peek && <ItemDrawer itemId={peek} onClose={() => setPeek(null)} />}
    </>
  );
}
