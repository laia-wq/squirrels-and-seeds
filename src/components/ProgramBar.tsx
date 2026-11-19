import { useStock } from '../lib/stock';

// Shown only when the organization has programs. Everything on the screens below follows the choice: stock, drives,
// needs and history. "Everything" adds them all up; "Whole organization" is what belongs to no single program.
export function ProgramBar() {
  const { data, programId, setProgramId } = useStock();
  if (data.programs.length === 0) return null;
  return (
    <div className="program-bar" role="group" aria-label="Program">
      <span className="lbl">Program</span>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={programId === 'all'} onClick={() => setProgramId('all')}>
          Everything
        </button>
        <button type="button" className="chip" aria-pressed={programId === 'none'} onClick={() => setProgramId('none')}>
          Whole organization
        </button>
        {data.programs.map((p) => (
          <button key={p.id} type="button" className="chip" aria-pressed={programId === p.id} onClick={() => setProgramId(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}
