import { useStock } from '../lib/stock';

// Shown only when the organization has programs. Everything on the screens below follows the choice: stock, drives,
// needs and history. "All" adds everything up, a program shows only what belongs to it, and "General" is the rest:
// what belongs to no program. A choice that would show nothing new is left out, so with one program that holds
// everything there is no bar at all.
export function ProgramBar() {
  const { data, allItems, programId, setProgramId } = useStock();
  if (data.programs.length === 0) return null;
  const hasGeneral = allItems.some((i) => !i.program_id);
  const choices = [
    ...(hasGeneral ? [{ id: 'none', label: 'General', hint: 'Items and drives that are not part of any program' }] : []),
    ...data.programs.map((p) => ({ id: p.id, label: p.name, hint: p.note ?? `Only what belongs to ${p.name}` })),
  ];
  // One choice is the same as showing everything
  if (choices.length < 2) return null;
  return (
    <div className="program-bar" role="group" aria-label="Show">
      <span className="lbl">Show</span>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={programId === 'all'} title="Everything together" onClick={() => setProgramId('all')}>
          All
        </button>
        {choices.map((c) => (
          <button key={c.id} type="button" className="chip" aria-pressed={programId === c.id} title={c.hint} onClick={() => setProgramId(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
