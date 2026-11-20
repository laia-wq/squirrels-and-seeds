import { useStock } from '../lib/stock';

// A thin band across the top of the page, apart from the tabs and chips below it, because it changes everything beneath it:
// stock, drives, needs and history all follow the choice. It is only there when there is a program to choose, and when
// choosing would show something different (with one program that holds everything, there is nothing to choose).
export function ProgramBar() {
  const { data, allItems, programId, setProgramId } = useStock();
  if (data.programs.length === 0) return null;
  const hasGeneral = allItems.some((i) => !i.program_id);
  // One choice is the same as showing everything
  if (data.programs.length + (hasGeneral ? 1 : 0) < 2) return null;
  return (
    <div className="program-bar" role="group" aria-label="Program">
      <label htmlFor="program-pick" className="lbl">
        Program
      </label>
      <select id="program-pick" value={programId} onChange={(e) => setProgramId(e.target.value)}>
        <option value="all">All programs together</option>
        {data.programs.map((p) => (
          <option key={p.id} value={p.id}>
            Only {p.name}
          </option>
        ))}
        {hasGeneral && <option value="none">Everything outside the programs</option>}
      </select>
      {programId !== 'all' && (
        <span className="hint">
          Showing {programId === 'none' ? 'what is not in a program' : (data.programs.find((p) => p.id === programId)?.name ?? '')}.{' '}
          <button type="button" className="linkbtn" onClick={() => setProgramId('all')}>
            Show all
          </button>
        </span>
      )}
    </div>
  );
}
