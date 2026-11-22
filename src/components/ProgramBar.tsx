import { useStock } from '../lib/stock';

// Only there when there is something to choose: two or more programs. It changes everything beneath it (stock, drives, needs
// and history), so it sits alone at the top right, plain, apart from the tabs and chips of each screen.
export function ProgramBar() {
  const { data, allItems, programId, setProgramId } = useStock();
  if (data.programs.length < 2) return null;
  const hasGeneral = allItems.some((i) => !i.program_id);
  return (
    <div className="program-bar" role="group" aria-label="Program">
      <label htmlFor="program-pick" className="lbl">
        Program
      </label>
      <select id="program-pick" value={programId} onChange={(e) => setProgramId(e.target.value)}>
        <option value="all">All</option>
        {data.programs.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {hasGeneral && <option value="none">No program</option>}
      </select>
    </div>
  );
}
