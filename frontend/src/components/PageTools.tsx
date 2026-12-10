import { ArrowLeft, ArrowRight, Contrast, Image, Maximize, RotateCcw, RotateCw, ScanSearch, ScanText, Sparkles, Trash2, type LucideIcon } from "lucide-react";
import type { Filter } from "../api";
import { Seg } from "./kit";
import { AsyncButton } from "./common";

const FILTERS: { id: Filter; label: string; icon: LucideIcon }[] = [
  { id: "enhanced", label: "Auto", icon: Sparkles },
  { id: "original", label: "Original", icon: Image },
  { id: "grayscale", label: "Gray", icon: Contrast },
  { id: "bw", label: "B&W", icon: ScanText },
];

interface Props {
  filter: Filter;
  index: number;
  count: number;
  busy: boolean;
  onFilter: (filter: Filter) => void;
  onDetect: () => Promise<unknown>;
  onFull: () => void;
  onRotate: (quarterTurns: 1 | -1) => void;
  onMove: (to: number) => void;
  onDelete: () => Promise<unknown>;
}

/**
 * What acts on the page you are looking at: its colour, the two crop shortcuts (labelled), turn, delete set apart, and
 * a "Move page" row (earlier and later in the document). Dragging a thumbnail moves a page too.
 */
export default function PageTools({ filter, index, count, busy, onFilter, onDetect, onFull, onRotate, onMove, onDelete }: Props) {
  return (
    <div className="page-tools">
      <Seg label="Colour" className="seg-fill" value={filter} onChange={onFilter}
        options={FILTERS.map((f) => ({ id: f.id, title: f.label, disabled: busy, label: <><f.icon /><span className="tl">{f.label}</span></> }))} />
      <div className="tool-row" role="toolbar" aria-label="Page tools">
        <AsyncButton className="btn btn-sm btn-gray" disabled={busy} icon={<ScanSearch />} title="Find the page edges again"
          onClick={onDetect}><span className="tl-wide">Auto edges</span><span className="tl-narrow">Edges</span></AsyncButton>
        <button type="button" className="btn btn-sm btn-gray" disabled={busy} onClick={onFull} title="Use the whole photo as the page">
          <Maximize /> <span className="tl-wide">Whole photo</span><span className="tl-narrow">Whole</span>
        </button>
        <span className="tool-sep" aria-hidden="true" />
        <button type="button" className="btn btn-icon btn-sm btn-gray" disabled={busy} onClick={() => onRotate(-1)} aria-label="Rotate left" title="Rotate left"><RotateCcw /></button>
        <button type="button" className="btn btn-icon btn-sm btn-gray" disabled={busy} onClick={() => onRotate(1)} aria-label="Rotate right" title="Rotate right"><RotateCw /></button>
        <span className="tool-sep" aria-hidden="true" />
        <AsyncButton className="btn btn-icon btn-sm btn-danger-tinted" disabled={busy} icon={<Trash2 />} title="Move this page to the trash"
          ariaLabel="Move this page to the trash" onClick={onDelete} />
      </div>
      <div className="move-row" role="group" aria-label="Position in the document">
        <span className="move-label">Move page</span>
        <button type="button" className="btn btn-sm btn-gray" disabled={busy || index <= 0} onClick={() => onMove(index - 1)}
          aria-label="Move this page earlier" title="Move this page earlier"><ArrowLeft /> Earlier</button>
        <button type="button" className="btn btn-sm btn-gray" disabled={busy || index >= count - 1} onClick={() => onMove(index + 1)}
          aria-label="Move this page later" title="Move this page later">Later <ArrowRight /></button>
      </div>
    </div>
  );
}
