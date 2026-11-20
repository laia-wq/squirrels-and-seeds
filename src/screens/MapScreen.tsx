import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { storagePlaces, useStock, variantText } from '../lib/stock';
import type { LocationArea } from '../lib/types';
import { MapView, clearMapCache, prepareMapImage, useMapImage } from '../components/MapView';
import { useToast } from '../components/ui';
import { ItemDrawer } from './Inventory';

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;

// Where things are: a picture of the place (a floor plan or just a photo) with named areas. Anyone
// can tap an area to see what is kept there. Staff set the picture and name the areas: type a name, then tap
// the picture where it goes (or drag to make it bigger). Areas never sit on top of each other.
export function MapScreen() {
  const { org, data, refresh, canEditCatalog } = useStock();
  const toast = useToast();
  const places = storagePlaces(data.locations);
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '');
  const { image, loading } = useMapImage(placeId || undefined);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // The name typed for a new area; while it is set, the next tap or drag on the picture places it
  const [name, setName] = useState('');
  const [placing, setPlacing] = useState<string | null>(null);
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
    setEditing(false);
    setPlacing(null);
    await refresh();
    toast('Picture removed');
  }

  function startPlacing(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (areas.some((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase())) return toast('There is already an area with that name.');
    setPlacing(name.trim());
  }

  async function place(box: Box) {
    if (!placing) return;
    const hit = areas.find((a) => overlaps(box, a));
    if (hit) return toast(`That spot is taken by ${hit.name}. Tap an empty spot.`);
    const { error } = await supabase.from('location_areas').insert({
      organization_id: org.organizationId,
      location_id: placeId,
      name: placing,
      x: Math.round(box.x * 10) / 10,
      y: Math.round(box.y * 10) / 10,
      w: Math.round(box.w * 10) / 10,
      h: Math.round(box.h * 10) / 10,
    });
    if (error) return toast('Could not add the area. ' + error.message);
    setPlacing(null);
    setName('');
    await refresh();
    toast(`${placing} added.`);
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
        </div>
        {canEditCatalog && image && (
          <button className="btn alt" aria-pressed={editing} onClick={() => { setEditing((d) => !d); setPlacing(null); setName(''); }}>
            {editing ? 'Done' : 'Edit map'}
          </button>
        )}
      </div>

      {places.length === 0 && <p className="notice">Add a place on the Inventory screen first</p>}

      {places.length > 1 && (
        <div style={{ maxWidth: 360, marginBottom: 16 }}>
          <label className="sr-only" htmlFor="map-place">
            Place
          </label>
          <select
            id="map-place"
            value={placeId}
            onChange={(e) => {
              setPlaceId(e.target.value);
              setSelected(null);
              setEditing(false);
              setPlacing(null);
            }}
          >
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
              <p style={{ fontSize: 16, margin: '6px 0 16px' }}>
                Add a floor plan or a photo of the room. Then name the areas on it, like “Back closet” or “Shelf 2”.
              </p>
              <label htmlFor="map-file">Choose a picture</label>
              <input id="map-file" type="file" accept="image/*" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
              <p className="sub" style={{ marginTop: 18 }}>
                Would you rather have one made for you? Ask about our personalized map service.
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
            {placing && (
              <p className="notice" style={{ marginTop: 0 }}>
                Tap the picture where <b>{placing}</b> goes, or drag to make it bigger.{' '}
                <button type="button" className="linkbtn" onClick={() => setPlacing(null)}>
                  Cancel
                </button>
              </p>
            )}
            <MapView
              image={image}
              areas={areas}
              highlightId={selected}
              onPick={(id) => setSelected((cur) => (cur === id ? null : id))}
              drawing={placing !== null}
              onDraw={(box) => void place(box)}
              label="Map of the place"
            />
            {canEditCatalog && editing && (
              <p className="sub" style={{ margin: '10px 0 0', fontSize: 13, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                Picture:
                <label className="subtle" style={{ cursor: 'pointer', display: 'inline-block', margin: 0 }}>
                  Replace
                  <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
                </label>
                <button type="button" className="subtle" onClick={() => void removePicture()}>
                  Remove
                </button>
              </p>
            )}
          </div>

          <div className="card">
            <h2>Areas</h2>
            {canEditCatalog && editing && !placing && (
              <form onSubmit={startPlacing} style={{ display: 'flex', gap: 8, alignItems: 'end', margin: '8px 0 12px' }}>
                <div style={{ flex: 1 }}>
                  <label htmlFor="area-name" style={{ marginTop: 0 }}>
                    Add an area
                  </label>
                  <input id="area-name" value={name} placeholder="Back closet, Shelf 2, Diaper wall" onChange={(e) => setName(e.target.value)} />
                </div>
                <button className="btn sm" disabled={!name.trim()}>
                  Place it
                </button>
              </form>
            )}
            {areas.length === 0 && (
              <p className="sub">{canEditCatalog ? 'Press Edit map, type a name, then tap the picture where it goes' : 'No areas marked yet'}</p>
            )}
            <ul>
              {areas.map((a) => (
                <li key={a.id} className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="row click grow" aria-pressed={selected === a.id} onClick={() => setSelected((cur) => (cur === a.id ? null : a.id))}>
                    <span className="grow">
                      <b>{a.name}</b>
                      <small>
                        {itemsIn(a.id).length} {itemsIn(a.id).length === 1 ? 'item' : 'items'}
                      </small>
                    </span>
                  </button>
                  {editing && (
                    <button className="xbtn" title="Remove this area" aria-label={`Remove ${a.name}`} onClick={() => void removeArea(a)}>
                      ×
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

      {peek && <ItemDrawer itemId={peek} onClose={() => setPeek(null)} />}
    </>
  );
}
