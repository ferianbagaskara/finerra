import { Pencil, Plus } from 'lucide-react';

interface WorkspacePrimaryActionProps {
  label: string;
  onClick: () => void;
  kind?: 'add' | 'update';
  placement?: 'mobile' | 'desktop' | 'context';
  className?: string;
}

/** A labelled primary task. The desktop shell and mobile page use the same role. */
export function WorkspacePrimaryAction({ label, onClick, kind = 'add', placement = 'context', className = '' }: WorkspacePrimaryActionProps) {
  const Icon = kind === 'update' ? Pencil : Plus;
  return (
    <button type="button" onClick={onClick}
      className={`${placement === 'desktop' ? 'hidden min-[60rem]:inline-flex' : placement === 'mobile' ? 'inline-flex min-[60rem]:hidden' : 'inline-flex'} min-h-erra-control-touch min-[60rem]:min-h-erra-control-desktop max-w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-erra-pill bg-cta-marigold px-4 py-2 text-[14px] font-semibold leading-[1.2] text-ink-on-bright hover:bg-cta-marigold-hover ${className}`}>
      <Icon className="size-erra-icon shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </button>
  );
}
