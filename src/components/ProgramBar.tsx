import { useStock } from '../lib/stock';

// A slim band flush with the top and right edge of the page, apart from everything else because it changes everything
// beneath it: stock, drives, needs and history all follow the choice. It is only there when there is something to choose:
// not when there is no program, and not when one program holds everything.
export function ProgramBar() {
  const { data, allItems, programId, setProgramId } = useStock();
  if (data.programs.length === 0) return null;
  const hasGeneral = allItems.some((i) => !i.program_id);
  if (data.programs.length + (hasGeneral ? 1 : 0) < 2) return null;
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
