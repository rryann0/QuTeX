// The circuit editor, docked along the window's foot across its whole width,
// like a timeline (round 1's look C, Ryan's pick of 2026-12-05). The document
// stays above it, with the block's picture compiled again after each change.
import { DragFloat, EditorBar, GateList, GateSettings, Grid, useEditorKeys } from './parts.tsx';

export function DockedEditor({ figureNumber }: { figureNumber: string }) {
  const keys = useEditorKeys();
  return (
    <section className="ce ce-dock" aria-label="Circuit editor" onKeyDown={keys}>
      <EditorBar figureNumber={figureNumber} />
      <div className="ce-body">
        <GateList />
        <Grid />
        <GateSettings />
      </div>
      <DragFloat />
    </section>
  );
}
