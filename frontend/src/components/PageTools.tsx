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
 * What acts on the page you are looking at: its color (labelled), then icon buttons grouped by what they do (edges,
 * turn, place in the document) with delete set apart at the end. Every icon has a tooltip and an aria-label.
 */
export default function PageTools({ filter, index, count, busy, onFilter, onDetect, onFull, onRotate, onMove, onDelete }: Props) {
  const tool = (label: string, node: React.ReactNode, onClick: () => void, disabled = false) => (
    <button className="btn btn-icon btn-sm btn-gray" disabled={busy || disabled} onClick={onClick} aria-label={label} title={label}>
      {node}
    </button>
  );
  return (
    <div className="page-tools">
      <Seg label="Color" className="seg-fill" value={filter} onChange={onFilter}
        options={FILTERS.map((f) => ({ id: f.id, title: f.label, disabled: busy, label: <><f.icon /><span className="tl">{f.label}</span></> }))} />
      <div className="tool-row" role="toolbar" aria-label="Page tools">
        <AsyncButton className="btn btn-icon btn-sm btn-gray" disabled={busy} icon={<ScanSearch />} title="Detect the page edges again"
          ariaLabel="Detect the page edges again" onClick={onDetect} />
        {tool("Use the whole photo", <Maximize />, onFull)}
        <span className="tool-sep" aria-hidden="true" />
        {tool("Rotate left", <RotateCcw />, () => onRotate(-1))}
        {tool("Rotate right", <RotateCw />, () => onRotate(1))}
        <span className="tool-sep" aria-hidden="true" />
        {tool("Move this page earlier", <ArrowLeft />, () => onMove(index - 1), index === 0)}
        {tool("Move this page later", <ArrowRight />, () => onMove(index + 1), index === count - 1)}
        <span className="tool-sep" aria-hidden="true" />
        <AsyncButton className="btn btn-icon btn-sm btn-danger-tinted" disabled={busy} icon={<Trash2 />} title="Move this page to the trash"
          ariaLabel="Move this page to the trash" onClick={onDelete} />
      </div>
    </div>
  );
}
